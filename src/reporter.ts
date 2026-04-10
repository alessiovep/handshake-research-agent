import * as fs from "fs/promises"
import * as path from "path"
import { QueryResult, VerificationReport, RemovedSource } from "./types"
import { sortByScore } from "./craap"

function craapBadge(label: string): string {
  switch (label) {
    case "Sterk":
      return "🟢 Sterk"
    case "Voldoende":
      return "🟠 Voldoende"
    default:
      return "🔴 Zwak"
  }
}

export function generateMarkdownPerQuery(result: QueryResult): string {
  const sorted = sortByScore(result.sources)
  let md = `# ${result.query.title}\n\n`
  md += `## Onderzoeksvraag\n\n${result.query.question}\n\n`
  md += `## Synthese\n\n${result.summary}\n\n`
  md += `## Key Findings\n\n`
  for (const finding of result.keyFindings) {
    md += `- ${finding}\n`
  }
  md += `\n## Bronnen (gesorteerd op CRAAP-score)\n\n`

  for (const source of sorted) {
    md += `### ${source.title} — CRAAP: ${source.craap.total}/25 (${source.craap.label})\n\n`
    md += `- **URL:** ${source.url}\n`
    if (source.author) md += `- **Auteur:** ${source.author}\n`
    if (source.year) md += `- **Jaar:** ${source.year}\n`
    md += `- **Relevantie:** ${source.relevance}\n`
    md += `- **CRAAP breakdown:** Currency: ${source.craap.currency} | Relevance: ${source.craap.relevance} | Authority: ${source.craap.authority} | Accuracy: ${source.craap.accuracy} | Purpose: ${source.craap.purpose}\n\n`
  }

  return md
}

export function generateSummaryMarkdown(results: QueryResult[]): string {
  let md = `# Samenvatting Literatuuronderzoek\n\n`
  md += `*Gegenereerd op: ${new Date().toLocaleDateString("nl-BE")}*\n\n`
  md += `## Overzicht\n\n`
  md += `Dit rapport bevat de resultaten van een geautomatiseerd literatuuronderzoek voor het Handshake QR Registration System, uitgevoerd over ${results.length} deelvragen.\n\n`

  for (const r of results) {
    md += `### ${r.query.title}\n\n`
    md += `**Vraag:** ${r.query.question}\n\n`
    md += `**Synthese:** ${r.summary}\n\n`
    md += `**Key findings:**\n`
    for (const f of r.keyFindings) {
      md += `- ${f}\n`
    }
    md += `\n**Bronnen:** ${r.sources.length} (Sterk: ${r.sources.filter((s) => s.craap.label === "Sterk").length}, Voldoende: ${r.sources.filter((s) => s.craap.label === "Voldoende").length}, Zwak: ${r.sources.filter((s) => s.craap.label === "Zwak").length})\n\n`
  }

  return md
}

export function generateVerificationMarkdown(
  report: VerificationReport,
  removed: RemovedSource[]
): string {
  let md = `# Verificatierapport\n\n`
  md += `*Gegenereerd op: ${report.generatedAt}*\n\n`
  md += `## Overall Betrouwbaarheidsscore: ${report.overallScore}/100\n\n`
  md += `${report.summary}\n\n`

  // URL checks
  md += `## URL Bereikbaarheid\n\n`
  md += `| URL | Bereikbaar | Status | Opmerking |\n`
  md += `|-----|-----------|--------|----------|\n`
  for (const c of report.urlChecks) {
    md += `| ${c.url} | ${c.reachable ? "✅" : "❌"} | ${c.statusCode || "-"} | ${c.note || "-"} |\n`
  }

  // Hallucination checks
  md += `\n## Hallucination Checks\n\n`
  md += `| Bron | Verdict | Vertrouwen | Opmerking |\n`
  md += `|------|---------|-----------|----------|\n`
  for (const c of report.hallucinationChecks) {
    const icon = c.verdict === "ok" ? "✅" : c.verdict === "warning" ? "⚠️" : "❌"
    md += `| ${c.sourceTitle} | ${icon} ${c.verdict} | ${c.confidence}% | ${c.note} |\n`
  }

  // CRAAP consistentie
  if (report.craapConsistencyIssues.length > 0) {
    md += `\n## CRAAP Consistentie Issues\n\n`
    for (const issue of report.craapConsistencyIssues) {
      md += `- **${issue.sourceA}** vs **${issue.sourceB}**: verschil ${issue.scoreDifference} punten — ${issue.note}\n`
    }
  }

  // Cross-query overlaps
  if (report.crossQueryOverlaps.length > 0) {
    md += `\n## Cross-Deelvraag Overlaps\n\n`
    for (const o of report.crossQueryOverlaps) {
      md += `- **${o.sourceTitle}** (${o.sourceUrl})\n  Verschijnt in: ${o.appearsIn.join(", ")}\n  Aanbeveling: ${o.recommendation}\n`
    }
  }

  // Synthese grounding
  if (report.synthesisGroundingIssues.length > 0) {
    md += `\n## Synthese Grounding Issues\n\n`
    for (const issue of report.synthesisGroundingIssues) {
      const icon = issue.verdict === "warning" ? "⚠️" : "❌"
      md += `- ${icon} **[${issue.queryId}]** "${issue.claim}" — ${issue.note}\n`
    }
  }

  // Verwijderde bronnen
  if (removed.length > 0) {
    md += `\n## Verwijderde Bronnen\n\n`
    for (const r of removed) {
      md += `- **${r.source.title}** (${r.source.url}) — Deelvraag: ${r.queryId} — Reden: ${r.reason}\n`
    }
  }

  return md
}

export function generateHTMLReport(
  results: QueryResult[],
  report: VerificationReport | null,
  removed: RemovedSource[]
): string {
  const date = new Date().toLocaleDateString("nl-BE")

  const css = `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background: #f5f7fa; color: #1a1a2e; line-height: 1.6; }
    .header { background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%); color: white; padding: 2rem 2rem 1.5rem; }
    .header h1 { font-size: 1.8rem; margin-bottom: 0.3rem; }
    .header .subtitle { opacity: 0.85; font-size: 0.95rem; }
    .header .score-badge { display: inline-block; background: rgba(255,255,255,0.15); border-radius: 8px; padding: 0.5rem 1rem; margin-top: 1rem; font-size: 1.2rem; font-weight: 600; }
    .nav { display: flex; gap: 0; background: #16213e; padding: 0 1rem; overflow-x: auto; }
    .nav button { background: none; border: none; color: rgba(255,255,255,0.7); padding: 0.75rem 1.25rem; cursor: pointer; font-size: 0.9rem; border-bottom: 3px solid transparent; white-space: nowrap; transition: all 0.2s; }
    .nav button:hover { color: white; background: rgba(255,255,255,0.05); }
    .nav button.active { color: white; border-bottom-color: #e94560; font-weight: 600; }
    .content { max-width: 960px; margin: 2rem auto; padding: 0 1.5rem; }
    .tab { display: none; }
    .tab.active { display: block; }
    .card { background: white; border-radius: 10px; padding: 1.5rem; margin-bottom: 1.25rem; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
    .card h2 { color: #1a1a2e; font-size: 1.3rem; margin-bottom: 0.75rem; }
    .card h3 { color: #16213e; font-size: 1.1rem; margin-bottom: 0.5rem; }
    .badge { display: inline-block; padding: 0.2rem 0.6rem; border-radius: 12px; font-size: 0.8rem; font-weight: 600; }
    .badge-sterk { background: #d4edda; color: #155724; }
    .badge-voldoende { background: #fff3cd; color: #856404; }
    .badge-zwak { background: #f8d7da; color: #721c24; }
    .badge-warning { background: #fff3cd; color: #856404; }
    .badge-fail { background: #f8d7da; color: #721c24; }
    .badge-ok { background: #d4edda; color: #155724; }
    .source-item { border-left: 4px solid #e0e0e0; padding: 0.75rem 1rem; margin-bottom: 0.75rem; }
    .source-item.sterk { border-left-color: #28a745; }
    .source-item.voldoende { border-left-color: #ffc107; }
    .source-item.zwak { border-left-color: #dc3545; }
    .meta { color: #666; font-size: 0.85rem; }
    .craap-bar { display: flex; gap: 0.5rem; margin-top: 0.4rem; flex-wrap: wrap; }
    .craap-bar span { font-size: 0.8rem; background: #f0f0f0; padding: 0.15rem 0.5rem; border-radius: 4px; }
    .key-finding { padding: 0.4rem 0; padding-left: 1.2rem; position: relative; }
    .key-finding::before { content: "→"; position: absolute; left: 0; color: #e94560; font-weight: bold; }
    .synthese { background: #f8f9fa; border-radius: 6px; padding: 1rem; margin-bottom: 1rem; font-style: italic; }
    table { width: 100%; border-collapse: collapse; margin: 1rem 0; font-size: 0.9rem; }
    th { background: #f0f0f0; padding: 0.6rem; text-align: left; font-weight: 600; }
    td { padding: 0.6rem; border-bottom: 1px solid #eee; }
    .removed { opacity: 0.7; text-decoration: line-through; }
    @media print { .nav { display: none; } .tab { display: block !important; page-break-before: always; } .header { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
  `

  // Build tabs
  const tabIds = results.map((r) => r.query.id)
  tabIds.push("summary")
  if (report) tabIds.push("verification")

  const navButtons = results
    .map(
      (r, i) =>
        `<button onclick="showTab('${r.query.id}')" id="btn-${r.query.id}" class="${i === 0 ? "active" : ""}">Deelvraag ${i + 1}</button>`
    )
    .join("\n")

  const summaryBtn = `<button onclick="showTab('summary')" id="btn-summary">Samenvatting</button>`
  const verifyBtn = report
    ? `<button onclick="showTab('verification')" id="btn-verification">Verificatie</button>`
    : ""

  // Build query tabs
  const queryTabs = results
    .map((r, i) => {
      const sorted = sortByScore(r.sources)
      const sourcesHtml = sorted
        .map((s) => {
          const halCheck = report?.hallucinationChecks.find((h) => h.url === s.url)
          const warningBadge =
            halCheck?.verdict === "warning"
              ? ` <span class="badge badge-warning">⚠️ Verificatie warning</span>`
              : ""
          return `
        <div class="source-item ${s.craap.label.toLowerCase()}">
          <h3>${escapeHtml(s.title)} <span class="badge badge-${s.craap.label.toLowerCase()}">${s.craap.total}/25 ${s.craap.label}</span>${warningBadge}</h3>
          <div class="meta">
            <a href="${escapeHtml(s.url)}" target="_blank">${escapeHtml(s.url)}</a><br>
            ${s.author ? `Auteur: ${escapeHtml(s.author)} | ` : ""}${s.year ? `Jaar: ${s.year}` : ""}
          </div>
          <p style="margin-top:0.5rem">${escapeHtml(s.relevance)}</p>
          <div class="craap-bar">
            <span>Currency: ${s.craap.currency}</span>
            <span>Relevance: ${s.craap.relevance}</span>
            <span>Authority: ${s.craap.authority}</span>
            <span>Accuracy: ${s.craap.accuracy}</span>
            <span>Purpose: ${s.craap.purpose}</span>
          </div>
        </div>`
        })
        .join("\n")

      const findingsHtml = r.keyFindings
        .map((f) => `<div class="key-finding">${escapeHtml(f)}</div>`)
        .join("\n")

      return `
      <div class="tab${i === 0 ? " active" : ""}" id="tab-${r.query.id}">
        <div class="card">
          <h2>${escapeHtml(r.query.title)}</h2>
          <p class="meta">${escapeHtml(r.query.question)}</p>
        </div>
        <div class="card">
          <h2>Synthese</h2>
          <div class="synthese">${escapeHtml(r.summary)}</div>
          <h2>Key Findings</h2>
          ${findingsHtml}
        </div>
        <div class="card">
          <h2>Bronnen (${sorted.length})</h2>
          ${sourcesHtml}
        </div>
      </div>`
    })
    .join("\n")

  // Summary tab
  const summaryTab = `
    <div class="tab" id="tab-summary">
      <div class="card">
        <h2>Samenvatting Literatuuronderzoek</h2>
        <p class="meta">Gegenereerd op: ${date}</p>
        <p style="margin-top:1rem">Dit rapport bevat de resultaten van een geautomatiseerd literatuuronderzoek voor het Handshake QR Registration System, uitgevoerd over ${results.length} deelvragen.</p>
      </div>
      ${results
        .map(
          (r) => `
        <div class="card">
          <h3>${escapeHtml(r.query.title)}</h3>
          <div class="synthese">${escapeHtml(r.summary)}</div>
          <p class="meta">Bronnen: ${r.sources.length} (Sterk: ${r.sources.filter((s) => s.craap.label === "Sterk").length}, Voldoende: ${r.sources.filter((s) => s.craap.label === "Voldoende").length}, Zwak: ${r.sources.filter((s) => s.craap.label === "Zwak").length})</p>
        </div>`
        )
        .join("\n")}
    </div>`

  // Verification tab
  let verificationTab = ""
  if (report) {
    const urlRows = report.urlChecks
      .map(
        (c) =>
          `<tr><td><a href="${escapeHtml(c.url)}" target="_blank">${escapeHtml(c.url.substring(0, 60))}...</a></td><td>${c.reachable ? "✅" : "❌"}</td><td>${c.statusCode || "-"}</td><td>${c.note || "-"}</td></tr>`
      )
      .join("\n")

    const halRows = report.hallucinationChecks
      .map(
        (c) =>
          `<tr><td>${escapeHtml(c.sourceTitle)}</td><td><span class="badge badge-${c.verdict}">${c.verdict}</span></td><td>${c.confidence}%</td><td>${escapeHtml(c.note)}</td></tr>`
      )
      .join("\n")

    const removedHtml =
      removed.length > 0
        ? `<div class="card"><h2>Verwijderde Bronnen</h2><p>De volgende bronnen zijn verwijderd wegens verificatiefouten:</p>
        ${removed.map((r) => `<div class="source-item zwak removed"><strong>${escapeHtml(r.source.title)}</strong><br><span class="meta">${escapeHtml(r.source.url)} — ${escapeHtml(r.reason)}</span></div>`).join("\n")}</div>`
        : ""

    const craapIssuesHtml =
      report.craapConsistencyIssues.length > 0
        ? `<div class="card"><h2>CRAAP Consistentie</h2>
        ${report.craapConsistencyIssues.map((i) => `<p>• <strong>${escapeHtml(i.sourceA)}</strong> vs <strong>${escapeHtml(i.sourceB)}</strong>: verschil ${i.scoreDifference} punten — ${escapeHtml(i.note)}</p>`).join("\n")}</div>`
        : ""

    const overlapsHtml =
      report.crossQueryOverlaps.length > 0
        ? `<div class="card"><h2>Cross-Deelvraag Overlaps</h2>
        ${report.crossQueryOverlaps.map((o) => `<p>• <strong>${escapeHtml(o.sourceTitle)}</strong> — verschijnt in: ${o.appearsIn.join(", ")} — ${escapeHtml(o.recommendation)}</p>`).join("\n")}</div>`
        : ""

    const groundingHtml =
      report.synthesisGroundingIssues.length > 0
        ? `<div class="card"><h2>Synthese Grounding</h2>
        ${report.synthesisGroundingIssues.map((i) => `<p>• <span class="badge badge-${i.verdict}">${i.verdict}</span> [${i.queryId}] "${escapeHtml(i.claim)}" — ${escapeHtml(i.note)}</p>`).join("\n")}</div>`
        : ""

    verificationTab = `
    <div class="tab" id="tab-verification">
      <div class="card">
        <h2>Verificatierapport</h2>
        <p class="meta">Gegenereerd op: ${report.generatedAt}</p>
        <p style="margin-top:0.5rem">${escapeHtml(report.summary)}</p>
      </div>
      <div class="card">
        <h2>URL Bereikbaarheid</h2>
        <table><tr><th>URL</th><th>Status</th><th>Code</th><th>Opmerking</th></tr>${urlRows}</table>
      </div>
      <div class="card">
        <h2>Hallucination Checks</h2>
        <table><tr><th>Bron</th><th>Verdict</th><th>Vertrouwen</th><th>Opmerking</th></tr>${halRows}</table>
      </div>
      ${craapIssuesHtml}
      ${overlapsHtml}
      ${groundingHtml}
      ${removedHtml}
    </div>`
  }

  const js = `
    function showTab(id) {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.nav button').forEach(b => b.classList.remove('active'));
      document.getElementById('tab-' + id).classList.add('active');
      document.getElementById('btn-' + id).classList.add('active');
    }
  `

  return `<!DOCTYPE html>
<html lang="nl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Literatuuronderzoek — Handshake QR Registration System</title>
  <style>${css}</style>
</head>
<body>
  <div class="header">
    <h1>Literatuuronderzoek — Handshake QR Registration System</h1>
    <div class="subtitle">Gegenereerd op ${date} | Hoofdvraag: Hoe kan een betrouwbaar en veilig QR-registratiesysteem worden ontworpen?</div>
    ${report ? `<div class="score-badge">Betrouwbaarheidsscore: ${report.overallScore}/100</div>` : ""}
  </div>
  <div class="nav">
    ${navButtons}
    ${summaryBtn}
    ${verifyBtn}
  </div>
  <div class="content">
    ${queryTabs}
    ${summaryTab}
    ${verificationTab}
  </div>
  <script>${js}</script>
</body>
</html>`
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

export async function writeOutputs(
  results: QueryResult[],
  report: VerificationReport | null,
  removed: RemovedSource[]
): Promise<void> {
  await fs.mkdir("outputs", { recursive: true })

  // Markdown per deelvraag
  for (const r of results) {
    const md = generateMarkdownPerQuery(r)
    const filePath = path.join("outputs", `${r.query.id}.md`)
    await fs.writeFile(filePath, md, "utf-8")
    console.log(`📄 Markdown opgeslagen: ${filePath}`)
  }

  // Summary
  const summaryMd = generateSummaryMarkdown(results)
  await fs.writeFile(path.join("outputs", "summary.md"), summaryMd, "utf-8")
  console.log("📄 Markdown opgeslagen: outputs/summary.md")

  // Verification report
  if (report) {
    const verifyMd = generateVerificationMarkdown(report, removed)
    await fs.writeFile(path.join("outputs", "verification-report.md"), verifyMd, "utf-8")
    console.log("📄 Verificatierapport opgeslagen: outputs/verification-report.md")
  }

  // HTML rapport
  const html = generateHTMLReport(results, report, removed)
  await fs.writeFile(path.join("outputs", "report.html"), html, "utf-8")
  console.log("🌐 HTML rapport gegenereerd: outputs/report.html")
}
