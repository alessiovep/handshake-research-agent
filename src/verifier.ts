import Anthropic from "@anthropic-ai/sdk"
import {
  QueryResult,
  URLCheckResult,
  HallucinationCheckResult,
  CRAAPConsistencyIssue,
  CrossQueryOverlap,
  SynthesisGroundingIssue,
  VerificationReport,
  RemovedSource,
  Source,
} from "./types"

const MODEL = "claude-sonnet-4-6"

function extractText(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
}

function parseJSON<T>(text: string): T {
  let cleaned = text.trim()
  cleaned = cleaned.replace(/^```(?:json)?\s*\n?/i, "")
  cleaned = cleaned.replace(/\n?\s*```\s*$/i, "")
  cleaned = cleaned.trim()
  return JSON.parse(cleaned)
}

// --- 1. URL verificatie ---

async function checkURL(url: string): Promise<URLCheckResult> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)

  try {
    const resp = await fetch(url, {
      method: "HEAD",
      signal: controller.signal,
      redirect: "follow",
    })
    clearTimeout(timeout)

    if (resp.status >= 200 && resp.status < 300) {
      return { url, reachable: true, statusCode: resp.status }
    }
    if (resp.status === 301 || resp.status === 302) {
      return { url, reachable: true, statusCode: resp.status, note: "redirect" }
    }
    if (resp.status === 403) {
      return { url, reachable: true, statusCode: 403, note: "toegang vereist — bron bestaat wel" }
    }
    return { url, reachable: false, statusCode: resp.status, note: `HTTP ${resp.status}` }
  } catch (e) {
    clearTimeout(timeout)
    return { url, reachable: false, note: e instanceof Error ? e.message : "timeout/error" }
  }
}

async function checkURLs(results: QueryResult[]): Promise<URLCheckResult[]> {
  const uniqueUrls = new Set<string>()
  for (const r of results) {
    for (const s of r.sources) {
      uniqueUrls.add(s.url)
    }
  }

  console.log(`  → URL check: ${uniqueUrls.size} bronnen`)
  const checks: URLCheckResult[] = []

  for (const url of uniqueUrls) {
    checks.push(await checkURL(url))
  }

  const reachable = checks.filter((c) => c.reachable).length
  const unreachable = checks.filter((c) => !c.reachable).length
  console.log(`  ✓ ${reachable} bereikbaar, ${unreachable} niet bereikbaar`)

  return checks
}

// --- 2. Hallucination check ---

async function checkHallucinations(
  client: Anthropic,
  results: QueryResult[],
  verbose: boolean
): Promise<HallucinationCheckResult[]> {
  const allSources: Array<{ source: Source; queryId: string }> = []
  for (const r of results) {
    for (const s of r.sources) {
      allSources.push({ source: s, queryId: r.query.id })
    }
  }

  console.log(`  → Hallucination check: ${allSources.length} bronnen`)
  const checks: HallucinationCheckResult[] = []

  for (const { source } of allSources) {
    const prompt = `Je bent een fact-checker voor academische bronnen.
Controleer of de volgende bron werkelijk bestaat en de beschreven inhoud heeft.
Zoek actief naar de bron via web_search.

Bron om te verifiëren:
- Titel: "${source.title}"
- Auteur: "${source.author || "onbekend"}"
- Jaar: "${source.year || "onbekend"}"
- URL: "${source.url}"
- Beweerde inhoud: "${source.snippet}"

Geef een verdict:
- "ok": bron bestaat, inhoud klopt
- "warning": bron bestaat maar inhoud/auteur/jaar wijkt af
- "fail": bron niet gevonden of URL verwijst naar iets anders

Antwoord uitsluitend als JSON: { "verdict": "ok"|"warning"|"fail", "confidence": 0-100, "note": "uitleg" }
Geen extra tekst buiten het JSON object.`

    try {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 1024,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }],
        messages: [{ role: "user", content: prompt }],
      })

      const text = extractText(response.content)
      if (verbose) {
        console.log(`  [verbose] Hallucination check "${source.title}":`, text.substring(0, 200))
      }

      const parsed = parseJSON<{ verdict: string; confidence: number; note: string }>(text)
      checks.push({
        sourceTitle: source.title,
        url: source.url,
        verdict: (parsed.verdict as "ok" | "warning" | "fail") || "warning",
        confidence: parsed.confidence || 50,
        note: parsed.note || "",
      })
    } catch (e) {
      console.error(`  ⚠ Hallucination check fout voor "${source.title}":`, (e as Error).message)
      checks.push({
        sourceTitle: source.title,
        url: source.url,
        verdict: "warning",
        confidence: 0,
        note: `Check mislukt: ${(e as Error).message}`,
      })
    }
  }

  const ok = checks.filter((c) => c.verdict === "ok").length
  const warn = checks.filter((c) => c.verdict === "warning").length
  const fail = checks.filter((c) => c.verdict === "fail").length
  const failMsg = fail > 0 ? ` → verwijderd` : ""
  console.log(`  ✓ ${ok} ok, ${warn} warning, ${fail} fail${failMsg}`)

  return checks
}

// --- 3. CRAAP consistentie check ---

function getDomainType(url: string): string {
  try {
    const hostname = new URL(url).hostname
    if (hostname.endsWith(".edu") || hostname.endsWith(".ac.uk") || hostname.endsWith(".ac.be"))
      return "academic"
    if (hostname.endsWith(".org")) return "org"
    if (hostname.endsWith(".gov")) return "gov"
    return "other"
  } catch {
    return "other"
  }
}

function checkCRAAPConsistency(results: QueryResult[]): CRAAPConsistencyIssue[] {
  console.log("  → CRAAP consistentie check...")
  const issues: CRAAPConsistencyIssue[] = []

  for (const r of results) {
    const sources = r.sources
    for (let i = 0; i < sources.length; i++) {
      for (let j = i + 1; j < sources.length; j++) {
        const a = sources[i]
        const b = sources[j]
        const diff = Math.abs(a.craap.total - b.craap.total)
        if (diff > 8 && getDomainType(a.url) === getDomainType(b.url)) {
          issues.push({
            sourceA: a.title,
            sourceB: b.title,
            scoreDifference: diff,
            note: `Beide bronnen hebben vergelijkbaar domeintype (${getDomainType(a.url)}) maar scoren ${diff} punten anders`,
          })
        }
      }
    }
  }

  console.log(`  ✓ ${issues.length} inconsistentie${issues.length !== 1 ? "s" : ""} gevonden`)
  return issues
}

// --- 4. Cross-deelvraag overlap ---

async function findCrossQueryOverlaps(
  client: Anthropic,
  results: QueryResult[],
  verbose: boolean
): Promise<CrossQueryOverlap[]> {
  console.log("  → Cross-deelvraag overlap check...")

  const urlMap = new Map<string, { title: string; queryIds: Set<string> }>()
  for (const r of results) {
    for (const s of r.sources) {
      const existing = urlMap.get(s.url)
      if (existing) {
        existing.queryIds.add(r.query.id)
      } else {
        urlMap.set(s.url, { title: s.title, queryIds: new Set([r.query.id]) })
      }
    }
  }

  const overlaps: CrossQueryOverlap[] = []

  for (const [url, { title, queryIds }] of urlMap) {
    if (queryIds.size <= 1) continue

    const ids = Array.from(queryIds)
    let recommendation = `Bron is relevant voor meerdere deelvragen: ${ids.join(", ")}`

    try {
      const prompt = `Deze bron "${title}" is gevonden bij deelvraag "${ids[0]}" maar lijkt ook relevant voor "${ids.slice(1).join(", ")}".
Geef een aanbeveling in 1 zin of de bron expliciet aan alle deelvragen gelinkt moet worden.
Antwoord als JSON: { "recommendation": "..." }
Geen extra tekst buiten het JSON object.`

      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 512,
        messages: [{ role: "user", content: prompt }],
      })

      const text = extractText(response.content)
      const parsed = parseJSON<{ recommendation: string }>(text)
      recommendation = parsed.recommendation
    } catch (e) {
      if (verbose) {
        console.error(`  [verbose] Overlap aanbeveling fout:`, (e as Error).message)
      }
    }

    overlaps.push({
      sourceUrl: url,
      sourceTitle: title,
      appearsIn: ids,
      recommendation,
    })
  }

  console.log(`  ✓ ${overlaps.length} overlappende bron${overlaps.length !== 1 ? "nen" : ""} gevonden`)
  return overlaps
}

// --- 5. Synthese grounding check ---

async function checkSynthesisGrounding(
  client: Anthropic,
  results: QueryResult[],
  verbose: boolean
): Promise<SynthesisGroundingIssue[]> {
  console.log("  → Synthese grounding check...")
  const issues: SynthesisGroundingIssue[] = []

  for (const r of results) {
    const sourceSummaries = r.sources
      .map((s) => `- "${s.title}": ${s.snippet}`)
      .join("\n")

    const prompt = `Je bent een academische editor.
Gegeven deze synthese en de bijbehorende bronnen, identificeer claims in de synthese
die NIET aantoonbaar ondersteund worden door minstens één van de bronnen.

Synthese: "${r.summary}"
Bronnen (titels + snippets):
${sourceSummaries}

Geef per niet-ondersteunde claim:
- De exacte claim uit de synthese
- Verdict: "warning" (twijfelachtig) of "fail" (geen enkele bron dekt dit)
- Note: uitleg

Antwoord als JSON array van objecten met velden: claim, verdict, note.
Als alles gegrond is, geef een lege array [] terug.
Geen extra tekst buiten de JSON array.`

    try {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 2048,
        messages: [{ role: "user", content: prompt }],
      })

      const text = extractText(response.content)
      if (verbose) {
        console.log(`  [verbose] Grounding check ${r.query.id}:`, text.substring(0, 300))
      }

      const parsed = parseJSON<Array<{ claim: string; verdict: string; note: string }>>(text)
      for (const item of parsed) {
        issues.push({
          queryId: r.query.id,
          claim: item.claim,
          verdict: (item.verdict as "warning" | "fail") || "warning",
          note: item.note,
        })
      }
    } catch (e) {
      console.error(`  ⚠ Grounding check fout voor ${r.query.id}:`, (e as Error).message)
    }
  }

  const warnings = issues.filter((i) => i.verdict === "warning").length
  const fails = issues.filter((i) => i.verdict === "fail").length
  console.log(`  ✓ ${issues.length} niet-ondersteunde claim${issues.length !== 1 ? "s" : ""} gevonden`)
  if (issues.length > 0) {
    console.log(`    (${warnings} warning, ${fails} fail)`)
  }

  return issues
}

// --- Hoofdfunctie ---

export async function runVerification(
  results: QueryResult[],
  verbose: boolean
): Promise<{ report: VerificationReport; removed: RemovedSource[]; updatedResults: QueryResult[] }> {
  const client = new Anthropic()
  console.log("\n🔎 Verifier agent gestart...")

  // 1. URL checks
  const urlChecks = await checkURLs(results)

  // 2. Hallucination checks
  const hallucinationChecks = await checkHallucinations(client, results, verbose)

  // 3. CRAAP consistentie
  const craapConsistencyIssues = checkCRAAPConsistency(results)

  // 4. Cross-deelvraag overlaps
  const crossQueryOverlaps = await findCrossQueryOverlaps(client, results, verbose)

  // 5. Synthese grounding
  const synthesisGroundingIssues = await checkSynthesisGrounding(client, results, verbose)

  // Verwijder bronnen met fail verdict
  const failedUrls = new Set(
    hallucinationChecks.filter((c) => c.verdict === "fail").map((c) => c.url)
  )

  const removed: RemovedSource[] = []
  const updatedResults: QueryResult[] = results.map((r) => ({
    ...r,
    sources: r.sources.filter((s) => {
      if (failedUrls.has(s.url)) {
        removed.push({
          source: s,
          queryId: r.query.id,
          reason: hallucinationChecks.find((c) => c.url === s.url)?.note || "Verificatie mislukt",
        })
        return false
      }
      return true
    }),
  }))

  // Overall score berekening
  const unreachableCount = urlChecks.filter((c) => !c.reachable).length
  const hallucinationFailCount = hallucinationChecks.filter((c) => c.verdict === "fail").length
  const craapIssueCount = craapConsistencyIssues.length
  const groundingWarningCount = synthesisGroundingIssues.filter((i) => i.verdict === "warning").length
  const groundingFailCount = synthesisGroundingIssues.filter((i) => i.verdict === "fail").length

  // Normaliseer CRAAP-penalty: vergelijk ratio inconsistenties t.o.v. totaal mogelijke paren
  const totalSources = results.reduce((sum, r) => sum + r.sources.length, 0)
  const maxPairs = Math.max(1, (totalSources * (totalSources - 1)) / 2)
  const craapRatio = craapIssueCount / maxPairs // 0–1
  const craapPenalty = Math.round(craapRatio * 30) // max 30 punten aftrek

  const overallScore = Math.max(
    0,
    100 -
      10 * unreachableCount -
      15 * hallucinationFailCount -
      craapPenalty -
      3 * groundingWarningCount -
      8 * groundingFailCount
  )

  const report: VerificationReport = {
    generatedAt: new Date().toISOString(),
    urlChecks,
    hallucinationChecks,
    craapConsistencyIssues,
    crossQueryOverlaps,
    synthesisGroundingIssues,
    overallScore,
    summary: `Verificatie voltooid. ${unreachableCount} onbereikbare URL(s), ${hallucinationFailCount} gefaalde hallucinatie-check(s), ${craapIssueCount} CRAAP-inconsistentie(s), ${crossQueryOverlaps.length} cross-query overlap(s), ${synthesisGroundingIssues.length} grounding issue(s). Overall betrouwbaarheidsscore: ${overallScore}/100.`,
  }

  console.log(`\n📊 Overall betrouwbaarheidsscore: ${overallScore}/100`)

  return { report, removed, updatedResults }
}
