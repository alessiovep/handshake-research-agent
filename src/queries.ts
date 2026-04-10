import { ResearchQuery } from "./types"

export const RESEARCH_QUERIES: ResearchQuery[] = [
  {
    id: "fraud-prevention",
    title: "Deelvraag 1 — QR-code fraude preventie",
    question:
      "Welke digitale technieken kunnen worden ingezet om fraude met QR-codes (zoals kopiëren en ongeautoriseerd delen) te voorkomen?",
    searchTerms: [
      "dynamic QR code one-time token fraud prevention",
      "QR code anti-counterfeiting cryptographic signing",
      "secure QR code event ticketing system design",
    ],
  },
  {
    id: "offline-sync",
    title: "Deelvraag 2 — Robuustheid bij netwerkuitval",
    question:
      "Hoe kan het systeem betrouwbaar blijven functioneren en data synchroniseren bij wifi-netwerkuitval?",
    searchTerms: [
      "offline-first architecture mobile sync conflict resolution",
      "local-first software CRDT event-driven sync",
      "progressive web app offline queue sync strategy",
    ],
  },
  {
    id: "gdpr",
    title: "Deelvraag 3 — GDPR & persoonsgegevens",
    question:
      "Welke beveiligingsmaatregelen zijn nodig om persoonsgegevens conform de GDPR-wetgeving te verwerken en op te slaan?",
    searchTerms: [
      "GDPR compliance event registration data minimization",
      "AVG persoonsgegevens QR code verwerking beveiligingsmaatregelen",
      "privacy by design GDPR technical organizational measures",
    ],
  },
]
