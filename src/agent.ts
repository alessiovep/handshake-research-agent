import Anthropic from "@anthropic-ai/sdk"
import * as fs from "fs/promises"
import * as path from "path"
import { ResearchQuery, Source, CRAAPScore, QueryResult } from "./types"
import { computeLabel } from "./craap"

const MODEL = "claude-sonnet-4-5-20250514"

function extractText(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
}

function parseJSON<T>(text: string): T {
  let cleaned = text.trim()
  // Strip markdown code fences
  cleaned = cleaned.replace(/^```(?:json)?\s*\n?/i, "")
  cleaned = cleaned.replace(/\n?\s*```\s*$/i, "")
  cleaned = cleaned.trim()
  return JSON.parse(cleaned)
}

async function searchForSources(
  client: Anthropic,
  query: ResearchQuery,
  searchTerm: string,
  verbose: boolean
): Promise<Source[]> {
  const prompt = `Je bent een academische research assistent voor een IT-project aan een Belgische hogeschool.
Zoek naar relevante bronnen voor de volgende onderzoeksvraag: "${query.question}"
Gebruik de web_search tool met zoekterm: "${searchTerm}"
Geef per gevonden bron: titel, URL, auteur (indien bekend), jaar (indien bekend),
en een snippet van 2-3 zinnen die de relevantie verklaart.
Antwoord uitsluitend als JSON array van objecten met velden: title, url, author (string of null), year (number of null), snippet, relevance.
Geen extra tekst buiten de JSON array.`

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 4096,
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }],
    messages: [{ role: "user", content: prompt }],
  })

  const text = extractText(response.content)
  if (verbose) {
    console.log("  [verbose] Raw search response:", text.substring(0, 500))
  }

  try {
    const parsed = parseJSON<Array<Partial<Source>>>(text)
    return parsed.map((s) => ({
      title: s.title || "Onbekende titel",
      url: s.url || "",
      author: s.author || undefined,
      year: s.year || undefined,
      snippet: s.snippet || "",
      relevance: s.relevance || "",
      craap: { currency: 0, relevance: 0, authority: 0, accuracy: 0, purpose: 0, total: 0, label: "Zwak" as const },
    }))
  } catch (e) {
    console.error(`  ⚠ JSON parse fout bij zoekterm "${searchTerm}":`, (e as Error).message)
    if (verbose) console.error("  [verbose] Raw text:", text)
    return []
  }
}

async function scoreSources(
  client: Anthropic,
  sources: Source[],
  question: string,
  verbose: boolean
): Promise<Source[]> {
  const scored: Source[] = []

  for (const source of sources) {
    const prompt = `Je bent een academische bronbeoordeling expert.
Beoordeel de volgende bron op de CRAAP-criteria (elk 1-5):
- Currency: hoe recent?
- Relevance: hoe relevant voor "${question}"?
- Authority: hoe betrouwbaar is de auteur/bron?
- Accuracy: hoe onderbouwd/verifieerbaar?
- Purpose: hoe objectief?
Bron:
- Titel: ${source.title}
- URL: ${source.url}
- Auteur: ${source.author || "onbekend"}
- Jaar: ${source.year || "onbekend"}
- Snippet: ${source.snippet}
Antwoord uitsluitend als JSON object met velden: currency, relevance, authority, accuracy, purpose (elk een nummer 1-5).
Geen extra tekst buiten het JSON object.`

    try {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 1024,
        messages: [{ role: "user", content: prompt }],
      })

      const text = extractText(response.content)
      if (verbose) {
        console.log(`  [verbose] CRAAP response for "${source.title}":`, text.substring(0, 200))
      }

      const craapRaw = parseJSON<Partial<CRAAPScore>>(text)
      const craap: CRAAPScore = {
        currency: craapRaw.currency || 1,
        relevance: craapRaw.relevance || 1,
        authority: craapRaw.authority || 1,
        accuracy: craapRaw.accuracy || 1,
        purpose: craapRaw.purpose || 1,
        total: 0,
        label: "Zwak",
      }
      computeLabel(craap)
      scored.push({ ...source, craap })
    } catch (e) {
      console.error(`  ⚠ CRAAP scoring fout voor "${source.title}":`, (e as Error).message)
      scored.push(source)
    }
  }

  return scored
}

async function synthesize(
  client: Anthropic,
  query: ResearchQuery,
  sources: Source[],
  verbose: boolean
): Promise<{ summary: string; keyFindings: string[] }> {
  const sourceSummaries = sources
    .map((s) => `- "${s.title}" (${s.url}): ${s.snippet}`)
    .join("\n")

  const prompt = `Je bent een technisch schrijver voor IT-onderzoeksrapporten.
Schrijf op basis van deze bronnen een synthese van 3-5 zinnen voor deelvraag: "${query.question}"
En geef 3-5 concrete key findings als bullet points.
Bronnen:
${sourceSummaries}
Antwoord als JSON: { "summary": "...", "keyFindings": ["...", "..."] }
Geen extra tekst buiten het JSON object.`

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 2048,
    messages: [{ role: "user", content: prompt }],
  })

  const text = extractText(response.content)
  if (verbose) {
    console.log("  [verbose] Synthese response:", text.substring(0, 300))
  }

  try {
    return parseJSON<{ summary: string; keyFindings: string[] }>(text)
  } catch (e) {
    console.error("  ⚠ Synthese parse fout:", (e as Error).message)
    return { summary: "Synthese kon niet worden gegenereerd.", keyFindings: [] }
  }
}

function deduplicateSources(sources: Source[]): Source[] {
  const seen = new Set<string>()
  return sources.filter((s) => {
    const key = s.url.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

async function processQuery(
  client: Anthropic,
  query: ResearchQuery,
  verbose: boolean
): Promise<QueryResult> {
  let allSources: Source[] = []

  for (let i = 0; i < query.searchTerms.length; i++) {
    const term = query.searchTerms[i]
    console.log(`  → Zoekterm ${i + 1}/${query.searchTerms.length}: "${term}"`)
    const sources = await searchForSources(client, query, term, verbose)
    console.log(`  ✓ ${sources.length} bronnen gevonden`)
    allSources.push(...sources)
  }

  allSources = deduplicateSources(allSources)
  console.log(`  → ${allSources.length} unieke bronnen na deduplicatie`)

  console.log("  → CRAAP scoring...")
  const scoredSources = await scoreSources(client, allSources, query.question, verbose)
  const sterk = scoredSources.filter((s) => s.craap.label === "Sterk").length
  const voldoende = scoredSources.filter((s) => s.craap.label === "Voldoende").length
  const zwak = scoredSources.filter((s) => s.craap.label === "Zwak").length
  console.log(`  ✓ Gescoord: Sterk(${sterk}) Voldoende(${voldoende}) Zwak(${zwak})`)

  console.log("  → Synthese schrijven...")
  const { summary, keyFindings } = await synthesize(client, query, scoredSources, verbose)
  console.log("  ✓ Klaar")

  const result: QueryResult = { query, sources: scoredSources, summary, keyFindings }

  // Sla tussenresultaat op
  await fs.mkdir("outputs", { recursive: true })
  await fs.writeFile(
    path.join("outputs", `${query.id}.intermediate.json`),
    JSON.stringify(result, null, 2)
  )

  return result
}

export async function runResearch(
  queries: ResearchQuery[],
  verbose: boolean
): Promise<QueryResult[]> {
  const client = new Anthropic()
  const results: QueryResult[] = []

  for (let i = 0; i < queries.length; i++) {
    const query = queries[i]
    console.log(`\n🔍 Deelvraag ${i + 1}: ${query.title}`)
    const result = await processQuery(client, query, verbose)
    results.push(result)
    console.log(`\n📄 Tussenresultaat opgeslagen: outputs/${query.id}.intermediate.json`)
  }

  return results
}
