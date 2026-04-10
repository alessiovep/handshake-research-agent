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
  relevance: string
  craap: CRAAPScore
}

export interface CRAAPScore {
  currency: number
  relevance: number
  authority: number
  accuracy: number
  purpose: number
  total: number
  label: "Sterk" | "Voldoende" | "Zwak"
}

export interface QueryResult {
  query: ResearchQuery
  sources: Source[]
  summary: string
  keyFindings: string[]
}

// --- Verifier types ---

export type VerificationStatus = "ok" | "warning" | "fail"

export interface URLCheckResult {
  url: string
  reachable: boolean
  statusCode?: number
  note?: string
}

export interface HallucinationCheckResult {
  sourceTitle: string
  url: string
  verdict: VerificationStatus
  confidence: number
  note: string
}

export interface CRAAPConsistencyIssue {
  sourceA: string
  sourceB: string
  scoreDifference: number
  note: string
}

export interface CrossQueryOverlap {
  sourceUrl: string
  sourceTitle: string
  appearsIn: string[]
  recommendation: string
}

export interface SynthesisGroundingIssue {
  queryId: string
  claim: string
  verdict: VerificationStatus
  note: string
}

export interface VerificationReport {
  generatedAt: string
  urlChecks: URLCheckResult[]
  hallucinationChecks: HallucinationCheckResult[]
  craapConsistencyIssues: CRAAPConsistencyIssue[]
  crossQueryOverlaps: CrossQueryOverlap[]
  synthesisGroundingIssues: SynthesisGroundingIssue[]
  overallScore: number
  summary: string
}

export interface RemovedSource {
  source: Source
  queryId: string
  reason: string
}

export interface CLIOptions {
  query?: string
  verbose: boolean
  verifyOnly: boolean
  reportOnly: boolean
  skipVerify: boolean
}
