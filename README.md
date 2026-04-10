# Handshake Research Agent

Een CLI-gebaseerde research agent die automatisch academische en technische bronnen verzamelt voor het Handshake QR Registration System. De agent onderzoekt drie deelvragen, beoordeelt elke bron via de CRAAP-methodologie, verifieert de resultaten met een onafhankelijke Verifier agent, en genereert een professioneel HTML-rapport.

## Architectuur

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
    ├── findCrossQueryOverlaps() (algoritmisch+AI)  │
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

## Installatie

```bash
npm install
```

Maak een `.env` bestand aan in de root van het project:

```bash
cp .env.example .env
# Vul je Anthropic API key in
```

## Gebruik

```bash
# Alle deelvragen onderzoeken + verificatie
npm run research

# Één specifieke deelvraag
npx ts-node src/index.ts --query fraud-prevention

# Verbose mode (toont prompts + raw responses)
npx ts-node src/index.ts --verbose

# Alleen verificatie op bestaande resultaten
npm run verify

# Alleen rapport genereren van bestaande resultaten
npm run report

# Verificatie overslaan (sneller, minder API calls)
npx ts-node src/index.ts --skip-verify
```

## CRAAP-methodologie

De CRAAP-test is een gevestigde methode voor het beoordelen van bronkwaliteit, ontwikkeld door de Meriam Library (California State University). Elke bron wordt beoordeeld op vijf criteria (elk 1-5 punten):

| Criterium | Beschrijving |
|-----------|-------------|
| **Currency** | Hoe recent is de informatie? |
| **Relevance** | Hoe relevant voor de onderzoeksvraag? |
| **Authority** | Hoe betrouwbaar is de auteur/uitgever? |
| **Accuracy** | Hoe onderbouwd en verifieerbaar? |
| **Purpose** | Hoe objectief (vs. commercieel/opinie)? |

**Labels:** ≥20 = Sterk | 13-19 = Voldoende | <13 = Zwak

## Verifier Agent

Na de research pass controleert een onafhankelijke Verifier agent alle resultaten via vijf checks:

1. **URL verificatie** — controleert of alle bron-URLs bereikbaar zijn via HTTP HEAD requests
2. **Hallucination check** — verifieert via web_search of elke bron daadwerkelijk bestaat en de beschreven inhoud heeft
3. **CRAAP consistentie** — detecteert onverklaarbare scoreverschillen tussen bronnen met vergelijkbaar domeintype
4. **Cross-deelvraag overlap** — identificeert bronnen die bij meerdere deelvragen relevant zijn
5. **Synthese grounding** — controleert of alle claims in de synthese gedekt worden door de bronnen

Bronnen die de hallucination check niet doorstaan worden automatisch verwijderd uit het eindrapport.

## Stack

- Node.js 20+, TypeScript
- Anthropic SDK met Claude Sonnet 4.5
- Anthropic web_search tool (ingebouwd)
- Geen externe dependencies buiten de Anthropic SDK
