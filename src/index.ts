import * as fs from "fs"
import * as path from "path"
import { CLIOptions, QueryResult, VerificationReport, RemovedSource } from "./types"
import { RESEARCH_QUERIES } from "./queries"
import { runResearch } from "./agent"
import { runVerification } from "./verifier"
import { writeOutputs } from "./reporter"

function loadEnv(): void {
  try {
    const envPath = path.join(process.cwd(), ".env")
    const envFile = fs.readFileSync(envPath, "utf-8")
    for (const line of envFile.split("\n")) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith("#")) continue
      const eqIdx = trimmed.indexOf("=")
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim()
        const val = trimmed.slice(eqIdx + 1).trim()
        if (!process.env[key]) process.env[key] = val
      }
    }
  } catch {
    // .env bestand is optioneel
  }
}

function parseArgs(): CLIOptions {
  const args = process.argv.slice(2)
  let query: string | undefined

  const queryIdx = args.indexOf("--query")
  if (queryIdx !== -1 && args[queryIdx + 1]) {
    query = args[queryIdx + 1]
  }
  for (const arg of args) {
    if (arg.startsWith("--query=")) {
      query = arg.split("=")[1]
    }
  }

  return {
    query,
    verbose: args.includes("--verbose"),
    verifyOnly: args.includes("--verify-only"),
    reportOnly: args.includes("--report-only"),
    skipVerify: args.includes("--skip-verify"),
  }
}

function loadIntermediateResults(queryIds: string[]): QueryResult[] {
  const results: QueryResult[] = []
  for (const id of queryIds) {
    const filePath = path.join("outputs", `${id}.intermediate.json`)
    try {
      const data = fs.readFileSync(filePath, "utf-8")
      results.push(JSON.parse(data))
    } catch {
      console.error(`⚠ Kon tussenresultaat niet laden: ${filePath}`)
    }
  }
  return results
}

async function main(): Promise<void> {
  loadEnv()

  const opts = parseArgs()

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("❌ ANTHROPIC_API_KEY niet gevonden. Maak een .env bestand aan.")
    console.error("   Zie .env.example voor het verwachte formaat.")
    process.exit(1)
  }

  const startTime = Date.now()
  let results: QueryResult[]
  let report: VerificationReport | null = null
  let removed: RemovedSource[] = []

  const queryIds = RESEARCH_QUERIES.map((q) => q.id)
  const selectedIds = opts.query ? [opts.query] : queryIds

  if (opts.reportOnly) {
    console.log("📊 Report-only mode: laden van bestaande tussenresultaten...")
    results = loadIntermediateResults(selectedIds)
    if (results.length === 0) {
      console.error("❌ Geen tussenresultaten gevonden. Draai eerst een research pass.")
      process.exit(1)
    }

    // Probeer ook verificatierapport te laden
    try {
      const verifyPath = path.join("outputs", "verification-report.intermediate.json")
      const data = fs.readFileSync(verifyPath, "utf-8")
      const parsed = JSON.parse(data)
      report = parsed.report
      removed = parsed.removed || []
    } catch {
      // Geen verificatierapport beschikbaar
    }
  } else if (opts.verifyOnly) {
    console.log("🔎 Verify-only mode: laden van bestaande tussenresultaten...")
    results = loadIntermediateResults(selectedIds)
    if (results.length === 0) {
      console.error("❌ Geen tussenresultaten gevonden. Draai eerst een research pass.")
      process.exit(1)
    }

    const verification = await runVerification(results, opts.verbose)
    report = verification.report
    removed = verification.removed
    results = verification.updatedResults

    // Sla verificatieresultaat op als tussenresultaat
    fs.writeFileSync(
      path.join("outputs", "verification-report.intermediate.json"),
      JSON.stringify({ report, removed }, null, 2)
    )
  } else {
    // Volledige research pass
    const queries = opts.query
      ? RESEARCH_QUERIES.filter((q) => q.id === opts.query)
      : RESEARCH_QUERIES

    if (queries.length === 0) {
      console.error(`❌ Onbekende query ID: "${opts.query}"`)
      console.error(`   Beschikbare IDs: ${queryIds.join(", ")}`)
      process.exit(1)
    }

    results = await runResearch(queries, opts.verbose)

    if (!opts.skipVerify) {
      const verification = await runVerification(results, opts.verbose)
      report = verification.report
      removed = verification.removed
      results = verification.updatedResults

      fs.writeFileSync(
        path.join("outputs", "verification-report.intermediate.json"),
        JSON.stringify({ report, removed }, null, 2)
      )
    }
  }

  await writeOutputs(results, report, removed)

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(0)
  console.log(`\n✅ Klaar in ${elapsed}s`)
}

main().catch((e) => {
  console.error("❌ Fatale fout:", e.message || e)
  process.exit(1)
})
