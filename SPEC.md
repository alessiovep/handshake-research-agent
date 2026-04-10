# Research Agent — Technische Spec
## Handshake QR Registration System — Literature Research Tool

---

## Doel

Een CLI-gebaseerde research agent die automatisch academische en technische bronnen
verzamelt voor drie onderzoeksdeelvragen, elke bron beoordeelt via CRAAP-logica,
en de resultaten exporteert als zowel Markdown als een zelfstandig HTML-rapport.

Een tweede **Verifier agent** controleert na de research pass alle resultaten op:
URL bereikbaarheid, mogelijke hallucinaties, CRAAP-score consistentie,
cross-deelvraag overlaps, en synthese grounding.

---

## Projectstructuur

```
research-agent/
├── src/
│   ├── index.ts              # CLI entrypoint
│   ├── agent.ts              # hoofd orchestrator loop
│   ├── verifier.ts           # Verifier agent — controleert alle resultaten
│   ├── queries.ts            # deelvragen + zoektermen config
│   ├── craap.ts              # CRAAP scoring logica
│   ├── reporter.ts           # Markdown + HTML output generator
│   └── types.ts              # gedeelde TypeScript types
├── outputs/
│   ├── fraud-prevention.md
│   ├── offline-sync.md
│   ├── gdpr.md
│   ├── summary.md
│   ├── verification-report.md  # rapport van de Verifier agent
│   └── report.html             # volledig zelfstandig HTML rapport (incl. verificatie)
├── .env                      # ANTHROPIC_API_KEY
├── .env.example
├── package.json
├── tsconfig.json
└── README.md
```

---

## Stack

- **Runtime:** Node.js 20+, TypeScript
- **AI:** Anthropic SDK (`@anthropic-ai/sdk`) met `claude-sonnet-4-5` model
- **Tools:** Anthropic web_search tool (ingebouwd, geen externe search API nodig)
- **Output:** fs/promises voor Markdown, inline HTML generatie (geen externe deps)
- **CLI:** native `process.argv` parsing, geen zware framework

---

## Onderzoeksvragen (queries.ts)

```typescript
export const RESEARCH_QUERIES: ResearchQuery[] = [
  {
    id: "fraud-prevention",
    title: "Deelvraag 1 — QR-code fraude preventie",
    question: "Welke digitale technieken kunnen worden ingezet om fraude met QR-codes (zoals kopiëren en ongeautoriseerd delen) te voorkomen?",
    searchTerms: [
      "dynamic QR code one-time token fraud prevention",
      "QR code anti-counterfeiting cryptographic signing",
      "secure QR code event ticketing system design"
    ]
  },
  {
    id: "offline-sync",
    title: "Deelvraag 2 — Robuustheid bij netwerkuitval",
    question: "Hoe kan het systeem betrouwbaar blijven functioneren en data synchroniseren bij wifi-netwerkuitval?",
    searchTerms: [
      "offline-first architecture mobile sync conflict resolution",
      "local-first software CRDT event-driven sync",
      "progressive web app offline queue sync strategy"
    ]
  },
  {
    id: "gdpr",
    title: "Deelvraag 3 — GDPR & persoonsgegevens",
    question: "Welke beveiligingsmaatregelen zijn nodig om persoonsgegevens conform de GDPR-wetgeving te verwerken en op te slaan?",
    searchTerms: [
      "GDPR compliance event registration data minimization",
      "AVG persoonsgegevens QR code verwerking beveiligingsmaatregelen",
      "privacy by design GDPR technical organizational measures"
    ]
  }
]
```

---

## Types (types.ts)

```typescript
export interface ResearchQuery {
  id: string
  title: string
  question: string
  searchTerms: string[]
}

export interface Source {
  title: string
  url: string
  author?: string
  year?: number
  snippet: string
  relevance: string          // 1-2 zinnen waarom relevant voor de deelvraag
  craap: CRAAPScore
}

export interface CRAAPScore {
  currency: number           // 1-5: hoe recent (>2020 = 5, <2015 = 1)
  relevance: number          // 1-5: directe link naar deelvraag
  authority: number          // 1-5: auteur/domein betrouwbaarheid
  accuracy: number           // 1-5: onderbouwd, peer-reviewed of technisch solide
  purpose: number            // 1-5: objectief vs commercieel/opinie
  total: number              // som
  label: "Sterk" | "Voldoende" | "Zwak"
}

export interface QueryResult {
  query: ResearchQuery
  sources: Source[]
  summary: string            // synthese van bevindingen in 3-5 zinnen
  keyFindings: string[]      // bullet-ready key takeaways
}

// --- Verifier types ---

export type VerificationStatus = "ok" | "warning" | "fail"

export interface URLCheckResult {
  url: string
  reachable: boolean
  statusCode?: number
  note?: string              // bv. "redirect naar loginpagina" of "404"
}

export interface HallucinationCheckResult {
  sourceTitle: string
  url: string
  verdict: VerificationStatus
  confidence: number         // 0-100: hoe zeker is de verifier
  note: string               // uitleg van het verdict
}

export interface CRAAPConsistencyIssue {
  sourceA: string
  sourceB: string
  scoreDifference: number
  note: string               // bv. "Beide zijn IEEE papers maar scoren 8 punten anders"
}

export interface CrossQueryOverlap {
  sourceUrl: string
  sourceTitle: string
  appearsIn: string[]        // query ids waar de bron relevant is
  recommendation: string     // bv. "Voeg toe aan deelvraag 2 als aanvullende bron"
}

export interface SynthesisGroundingIssue {
  queryId: string
  claim: string              // de claim uit de synthese
  verdict: VerificationStatus
  note: string               // bv. "Geen van de bronnen ondersteunt deze bewering"
}

export interface VerificationReport {
  generatedAt: string
  urlChecks: URLCheckResult[]
  hallucinationChecks: HallucinationCheckResult[]
  craapConsistencyIssues: CRAAPConsistencyIssue[]
  crossQueryOverlaps: CrossQueryOverlap[]
  synthesisGroundingIssues: SynthesisGroundingIssue[]
  overallScore: number       // 0-100: algemene betrouwbaarheidsscore van de research pass
  summary: string            // 2-3 zinnen overall conclusie van de verificatie
}
```

---

## Agent logica (agent.ts)

### Agentic loop per deelvraag:

1. **Itereer** over elke `ResearchQuery`
2. **Per zoekterm**: stuur een prompt naar Claude met `web_search` tool enabled
3. **Extraheer** uit de response: bronnen (titel, URL, snippet, jaar, auteur)
4. **Stuur tweede prompt**: laat Claude de CRAAP score toekennen per bron als JSON
5. **Stuur derde prompt**: laat Claude een synthese + key findings schrijven
6. **Sla op** als `QueryResult`
7. **Geef alle `QueryResult[]` door aan de Verifier agent**
8. **Genereer** Markdown per deelvraag + overall summary + verification report
9. **Genereer** HTML rapport

### Prompt strategie:

**Prompt 1 — Search:**
```
System: Je bent een academische research assistent voor een IT-project aan een Belgische hogeschool.
Zoek naar relevante bronnen voor de volgende onderzoeksvraag: "{question}"
Gebruik de web_search tool met zoekterm: "{searchTerm}"
Geef per gevonden bron: titel, URL, auteur (indien bekend), jaar (indien bekend), 
en een snippet van 2-3 zinnen die de relevantie verklaart.
Antwoord uitsluitend als JSON array van Source objecten.
```

**Prompt 2 — CRAAP scoring:**
```
System: Je bent een academische bronbeoordeling expert.
Beoordeel de volgende bron op de CRAAP-criteria (elk 1-5):
- Currency: hoe recent?
- Relevance: hoe relevant voor "{question}"?
- Authority: hoe betrouwbaar is de auteur/bron?
- Accuracy: hoe onderbouwd/verifieerbaar?
- Purpose: hoe objectief?
Bron: {source}
Antwoord uitsluitend als JSON CRAAPScore object. Label: >=20 = Sterk, 13-19 = Voldoende, <13 = Zwak.
```

**Prompt 3 — Synthese:**
```
System: Je bent een technisch schrijver voor IT-onderzoeksrapporten.
Schrijf op basis van deze bronnen een synthese van 3-5 zinnen voor deelvraag: "{question}"
En geef 3-5 concrete key findings als bullet points.
Bronnen: {sources}
Antwoord als JSON: { summary: string, keyFindings: string[] }
```

---

## Verifier Agent (verifier.ts)

De Verifier ontvangt alle `QueryResult[]` na de volledige research pass en voert
vijf onafhankelijke controles uit. Elke controle is een aparte functie.

### 1. URL verificatie — `checkURLs(results: QueryResult[])`

Doet een `HEAD` request (met timeout 5s) op elke unieke URL in alle resultaten.
Geen Claude API call — pure Node.js `fetch`.

```typescript
// Logica:
// - statusCode 200-299 → reachable: true
// - statusCode 301/302 → reachable: true, note: "redirect"  
// - statusCode 403 → reachable: true, note: "toegang vereist — bron bestaat wel"
// - statusCode 404 / timeout / error → reachable: false
// Bronnen met reachable: false krijgen een "⚠️ Niet bereikbaar" badge in het rapport
```

### 2. Hallucination check — `checkHallucinations(results: QueryResult[])`

Per bron: stuur een Claude prompt mét web_search tool om de bron te verifiëren.

**Prompt — Hallucination check:**
```
System: Je bent een fact-checker voor academische bronnen.
Controleer of de volgende bron werkelijk bestaat en de beschreven inhoud heeft.
Zoek actief naar de bron via web_search.

Bron om te verifiëren:
- Titel: "{title}"
- Auteur: "{author}"
- Jaar: "{year}"
- URL: "{url}"
- Beweerde inhoud: "{snippet}"

Geef een verdict:
- "ok": bron bestaat, inhoud klopt
- "warning": bron bestaat maar inhoud/auteur/jaar wijkt af
- "fail": bron niet gevonden of URL verwijst naar iets anders

Antwoord als JSON: { verdict, confidence (0-100), note }
```

Bronnen met `verdict: "fail"` worden **verwijderd** uit de eindresultaten.
Bronnen met `verdict: "warning"` krijgen een waarschuwingsbadge in het rapport.

### 3. CRAAP consistentie check — `checkCRAAPConsistency(results: QueryResult[])`

Puur algoritmisch, geen API call. Vergelijkt CRAAP scores binnen elke deelvraag:

```typescript
// Logica:
// - Groepeer bronnen per deelvraag
// - Bereken gemiddelde score per deelvraag
// - Vlag paren waarbij |scoreA - scoreB| > 8 EN beide bronnen vergelijkbaar domein hebben
// - "Vergelijkbaar domein" = zelfde TLD-type (beide .edu/.org of beide nieuwssites)
// - Genereer CRAAPConsistencyIssue voor elk verdacht paar
```

### 4. Cross-deelvraag overlap — `findCrossQueryOverlaps(results: QueryResult[])`

Geen API call. Vergelijkt URLs en titels across alle drie deelvragen:

```typescript
// Logica:
// - Bouw een map: url → Set<queryId>
// - Elke URL die in >1 queryId voorkomt = overlap
// - Stuur één Claude prompt voor aanbeveling per overlappende bron
```

**Prompt — Overlap aanbeveling:**
```
Deze bron "{title}" is gevonden bij deelvraag "{queryA}" maar lijkt ook relevant voor "{queryB}".
Geef een aanbeveling in 1 zin of de bron expliciet aan beide deelvragen gelinkt moet worden.
Antwoord als JSON: { recommendation: string }
```

### 5. Synthese grounding check — `checkSynthesisGrounding(results: QueryResult[])`

Per deelvraag: controleert of de claims in de synthese gedekt worden door de bronnen.

**Prompt — Grounding check:**
```
System: Je bent een academische editor.
Gegeven deze synthese en de bijbehorende bronnen, identificeer claims in de synthese
die NIET aantoonbaar ondersteund worden door minstens één van de bronnen.

Synthese: "{summary}"
Bronnen (titels + snippets): {sources}

Geef per niet-ondersteunde claim:
- De exacte claim uit de synthese
- Verdict: "warning" (twijfelachtig) of "fail" (geen enkele bron dekt dit)
- Note: uitleg

Antwoord als JSON array van SynthesisGroundingIssue objecten.
Als alles gegrond is, geef een lege array terug.
```

### Verifier output

Na alle vijf checks wordt een `VerificationReport` samengesteld en:
- Opgeslagen als `outputs/verification-report.md`
- Verwerkt in het HTML rapport als aparte tab "Verificatie"
- Bronnen met `fail` verdict automatisch verwijderd uit de QueryResults vóór rapport generatie

**Overall score berekening:**
```
100
- 10 per onbereikbare URL
- 15 per gefaalde hallucination check  
- 5 per CRAAP consistentie issue
- 3 per synthese grounding warning
- 8 per synthese grounding fail
Min. 0
```

### Console output Verifier:
```
🔎 Verifier agent gestart...
  → URL check: 12 bronnen
  ✓ 11 bereikbaar, 1 niet bereikbaar (404)
  → Hallucination check: 12 bronnen
  ✓ 10 ok, 1 warning, 1 fail → verwijderd
  → CRAAP consistentie check...
  ✓ 1 inconsistentie gevonden
  → Cross-deelvraag overlap check...
  ✓ 2 overlappende bronnen gevonden
  → Synthese grounding check...
  ✓ 1 niet-ondersteunde claim gevonden

📊 Overall betrouwbaarheidsscore: 74/100
📄 Verificatierapport: outputs/verification-report.md
```

---

## CRAAP module (craap.ts)

- Bevat helperfuncties: `computeLabel(score: CRAAPScore)`, `sortByScore(sources: Source[])`
- Sorteert bronnen per deelvraag van sterk → zwak in de output

---

## Reporter (reporter.ts)

### Markdown output per deelvraag:
```markdown
# [Titel deelvraag]

## Onderzoeksvraag
...

## Synthese
...

## Key Findings
- ...

## Bronnen (gesorteerd op CRAAP-score)

### [Brontitel] — CRAAP: 22/25 (Sterk)
- **URL:** ...
- **Auteur:** ...
- **Jaar:** ...
- **Relevantie:** ...
- **CRAAP breakdown:** Currency: 4 | Relevance: 5 | Authority: 4 | Accuracy: 5 | Purpose: 4
```

### HTML rapport (report.html):
- Volledig zelfstandig (geen externe CSS/JS dependencies)
- Inline CSS met een professionele layout
- Navigatiebar met de drie deelvragen + summary + **"Verificatie" tab**
- CRAAP scores als visuele badge (groen/oranje/rood)
- Bronnen met hallucination warning krijgen een ⚠️ badge
- Verwijderde bronnen worden vermeld in de verificatietab als "Verwijderd wegens verificatiefout"
- Overall betrouwbaarheidsscore prominent bovenaan
- Printbaar (CSS print media query)
- Bovenaan: projecttitel, datum gegenereerd, hoofdvraag

---

## CLI interface (index.ts)

```bash
# Alle deelvragen onderzoeken + verificatie
npx ts-node src/index.ts

# Één specifieke deelvraag
npx ts-node src/index.ts --query fraud-prevention

# Verbose mode (toont prompts + raw responses)
npx ts-node src/index.ts --verbose

# Alleen verificatie uitvoeren op bestaande outputs (geen nieuwe research)
npx ts-node src/index.ts --verify-only

# Alleen HTML rapport genereren van bestaande outputs
npx ts-node src/index.ts --report-only

# Verificatie overslaan (sneller, minder API calls)
npx ts-node src/index.ts --skip-verify
```

Console output tijdens uitvoering:
```
🔍 Deelvraag 1: QR-code fraude preventie
  → Zoekterm 1/3: "dynamic QR code one-time token fraud prevention"
  ✓ 4 bronnen gevonden
  → CRAAP scoring...
  ✓ Gescoord: Sterk(2) Voldoende(1) Zwak(1)
  → Synthese schrijven...
  ✓ Klaar

📄 Markdown opgeslagen: outputs/fraud-prevention.md
...
🌐 HTML rapport gegenereerd: outputs/report.html
✅ Klaar in 47s
```

---

## Environment

```env
ANTHROPIC_API_KEY=sk-ant-...
```

---

## Package.json scripts

```json
{
  "scripts": {
    "start": "ts-node src/index.ts",
    "build": "tsc",
    "research": "ts-node src/index.ts",
    "verify": "ts-node src/index.ts --verify-only",
    "report": "ts-node src/index.ts --report-only"
  }
}
```

---

## README instructies (voor schoolpresentatie)

Bevat:
1. Wat de agent doet (1 paragraaf)
2. Architectuurdiagram (ASCII) — toont Research Agent → Verifier Agent → Reporter flow
3. Installatie: `npm install` + `.env` aanmaken
4. Gebruik: `npm run research`
5. Screenshot van HTML rapport (verificatietab zichtbaar)
6. Uitleg CRAAP-methodologie (1 paragraaf)
7. Uitleg Verifier agent checks (1 paragraaf per check)

---

## Architectuur overzicht

```
index.ts (CLI)
    │
    ▼
agent.ts ──────────────────────────────────────────┐
    │                                               │
    │  voor elke ResearchQuery:                     │
    │  1. web_search → bronnen verzamelen           │
    │  2. CRAAP scoring per bron                    │
    │  3. Synthese schrijven                        │
    │                                               │
    ▼                                               │
QueryResult[]  ──────────────────────────────────► │
    │                                               │
    ▼                                               │
verifier.ts                                        │
    │                                               │
    ├── checkURLs()           (fetch, geen AI)      │
    ├── checkHallucinations() (Claude + web_search) │
    ├── checkCRAAPConsistency() (algoritmisch)      │
    ├── findCrossQueryOverlaps() (algoritmisch)     │
    └── checkSynthesisGrounding() (Claude)          │
    │                                               │
    ▼                                               │
VerificationReport                                 │
    │                                               │
    ▼                                               │
reporter.ts ◄──────────────────────────────────────┘
    │
    ├── outputs/*.md (per deelvraag)
    ├── outputs/verification-report.md
    └── outputs/report.html
```

---

## Implementatienota's voor Claude Code

- Gebruik `for...of` loops (geen `Promise.all`) voor API calls — voorkomt rate limiting
- Parse JSON responses defensief: strip markdown code fences voor `JSON.parse()`
- Sla tussentijdse resultaten op na elke deelvraag zodat herstart mogelijk is
- Minimale dependencies: alleen `@anthropic-ai/sdk` en `typescript` + dev tools
- Geen zware frameworks (geen Express, geen React) — pure Node.js output
- URL checks: gebruik `AbortController` met 5s timeout voor `fetch` HEAD requests
- Verifier hallucination checks: ook `for...of` — zijn de duurste API calls
- Verwijderde bronnen (fail verdict): bewaar ze in een aparte `removed[]` array voor transparantie in het rapport, gooi ze niet weg
- `--skip-verify` flag is handig tijdens development om API kosten te besparen
