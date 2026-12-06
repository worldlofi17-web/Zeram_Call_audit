import { and, desc, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { callReportingDate, callReportingDateRange } from "@/lib/analytics";
import { processingMessage } from "@/lib/http";
import { db } from "@/db";
import {
  auditParameterResults,
  audits,
  calls,
  campaigns,
  clients,
  transcriptions,
  violations,
} from "@/db/schema";

export type ReportType =
  | "CLIENT_PERFORMANCE"
  | "DAILY_AUDIT"
  | "WEEKLY_QUALITY"
  | "MONTHLY_QUALITY"
  | "AGENT_PERFORMANCE"
  | "CAMPAIGN_PERFORMANCE"
  | "CRITICAL_VIOLATIONS"
  | "PARAMETER_FAILURE"
  | "FAILED_PROCESSING"
  | "TRANSCRIPT"
  | "COACHING"
  | "COMPLIANCE";

export const REPORT_TYPES: { value: ReportType; label: string; description: string }[] = [
  { value: "CLIENT_PERFORMANCE", label: "Client Performance Report", description: "Cross-client quality, pass rate and volume for the selected period." },
  { value: "DAILY_AUDIT", label: "Daily Call Audit Report", description: "Day-by-day audit output with scores and defects." },
  { value: "WEEKLY_QUALITY", label: "Weekly Quality Report", description: "Week-over-week quality trend with coaching focus." },
  { value: "MONTHLY_QUALITY", label: "Monthly Quality Report", description: "Monthly executive quality and compliance summary." },
  { value: "AGENT_PERFORMANCE", label: "Agent Performance Report", description: "Per-agent scores, critical violations and audited volume." },
  { value: "CAMPAIGN_PERFORMANCE", label: "Campaign Performance Report", description: "Campaign scorecards with pass rates." },
  { value: "CRITICAL_VIOLATIONS", label: "Critical Violation Report", description: "Every critical finding with attribution confidence." },
  { value: "PARAMETER_FAILURE", label: "Parameter Failure Report", description: "Failure counts per audit parameter." },
  { value: "FAILED_PROCESSING", label: "Failed Processing Report", description: "Calls that failed pipeline processing, with reasons." },
  { value: "TRANSCRIPT", label: "Transcript Report", description: "Transcript metadata and quality gate status." },
  { value: "COACHING", label: "Coaching Report", description: "AI coaching suggestions grouped by agent and call." },
  { value: "COMPLIANCE", label: "Compliance Report", description: "Compliance risks and unresolved critical findings." },
];

export type ReportFilters = {
  clientId?: string | null;
  campaignId?: string | null;
  agentId?: string | null;
  from?: string | null;
  to?: string | null;
  severity?: string | null;
};

function callScope(clientId: string | null, filters: ReportFilters): SQL | undefined {
  const parts: (SQL | undefined)[] = [];
  const scope = clientId ?? filters.clientId ?? null;
  if (scope) parts.push(eq(calls.clientId, scope));
  if (filters.campaignId) parts.push(eq(calls.campaignId, filters.campaignId));
  if (filters.agentId) parts.push(eq(calls.agentId, filters.agentId));
  parts.push(callReportingDateRange(filters.from, filters.to));
  return parts.length ? and(...parts) : undefined;
}

type Sheet = {
  name: string;
  columns: { header: string; key: string; width: number; type?: "number" | "date" | "text" }[];
  rows: Record<string, unknown>[];
};

export type ReportDataset = {
  type: ReportType;
  title: string;
  clientName: string;
  period: string;
  kpis: { label: string; value: string }[];
  sheets: Sheet[];
  recommendations: string[];
  rowCount: number;
};

export async function buildReport(type: ReportType, filters: ReportFilters, scopedClientId: string | null, isSuperAdmin = false): Promise<ReportDataset> {
  const scope = scopedClientId ?? filters.clientId ?? null;
  const where = callScope(scopedClientId, filters);
  const clientRow = scope ? (await db.select().from(clients).where(eq(clients.id, scope)).limit(1))[0] : null;
  const period = `${filters.from || "beginning"} → ${filters.to || "today"}`;

  const totals = (
    await db
      .select({
        total: sql<number>`CAST(COUNT(*) AS integer)`,
        audited: sql<number>`CAST(COUNT(${calls.score}) AS integer)`,
        notAuditable: sql<number>`CAST(SUM(CASE WHEN ${calls.status} = 'NOT_AUDITABLE' THEN 1 ELSE 0 END) AS integer)`,
        avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
        passed: sql<number>`CAST(SUM(CASE WHEN ${calls.score} >= COALESCE(${calls.passingScore}, 80) THEN 1 ELSE 0 END) AS integer)`,
        critical: sql<number>`CAST(COALESCE(SUM(${calls.criticalViolations}), 0) AS integer)`,
        review: sql<number>`CAST(SUM(CASE WHEN ${calls.needsReview} THEN 1 ELSE 0 END) AS integer)`,
        audioSeconds: sql<number>`CAST(COALESCE(SUM(${calls.durationSeconds}), 0) AS integer)`,
      })
      .from(calls)
      .where(where)
  )[0];

  const kpis = [
    { label: "Calls in scope", value: String(totals?.total ?? 0) },
    { label: "Calls scored", value: String(totals?.audited ?? 0) },
    { label: "Not auditable", value: String(totals?.notAuditable ?? 0) },
    { label: "Average QA score", value: `${Math.round((totals?.avgScore ?? 0) * 10) / 10}` },
    { label: "Pass rate", value: `${totals?.audited ? Math.round(((totals.passed ?? 0) / totals.audited) * 1000) / 10 : 0}%` },
    { label: "Critical violations", value: String(totals?.critical ?? 0) },
    { label: "Calls requiring review", value: String(totals?.review ?? 0) },
    { label: "Audio hours", value: `${Math.round(((totals?.audioSeconds ?? 0) / 3600) * 10) / 10}h` },
  ];

  const recommendations = new Set<string>();
  let sheets: Sheet[] = [];

  if (["CLIENT_PERFORMANCE", "DAILY_AUDIT", "WEEKLY_QUALITY", "MONTHLY_QUALITY"].includes(type)) {
    const granularity = type === "DAILY_AUDIT" ? "day" : type === "WEEKLY_QUALITY" ? "week" : type === "MONTHLY_QUALITY" ? "month" : null;
    if (granularity) {
      const bucket =
        granularity === "day"
          ? sql<string>`to_char(${callReportingDate} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`
          : granularity === "week"
            ? sql<string>`to_char(${callReportingDate} AT TIME ZONE 'UTC', 'IYYY-"W"IW')`
            : sql<string>`to_char(${callReportingDate} AT TIME ZONE 'UTC', 'YYYY-MM')`;
      const rows = await db
        .select({
          bucket,
          calls: sql<number>`CAST(COUNT(*) AS integer)`,
          audited: sql<number>`CAST(COUNT(${calls.score}) AS integer)`,
          notAuditable: sql<number>`CAST(SUM(CASE WHEN ${calls.status} = 'NOT_AUDITABLE' THEN 1 ELSE 0 END) AS integer)`,
          avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
          passed: sql<number>`CAST(SUM(CASE WHEN ${calls.score} >= COALESCE(${calls.passingScore}, 80) THEN 1 ELSE 0 END) AS integer)`,
          failed: sql<number>`CAST(SUM(CASE WHEN ${calls.score} < COALESCE(${calls.passingScore}, 80) THEN 1 ELSE 0 END) AS integer)`,
          critical: sql<number>`CAST(COALESCE(SUM(${calls.criticalViolations}), 0) AS integer)`,
        })
        .from(calls)
        .where(where)
        .groupBy(sql`1`)
        .orderBy(bucket);
      sheets.push({
        name: "Audit trend",
        columns: [
          { header: "Period", key: "bucket", width: 16, type: "text" },
          { header: "Calls", key: "calls", width: 10, type: "number" },
          { header: "Scored", key: "audited", width: 10, type: "number" },
          { header: "Not auditable", key: "notAuditable", width: 14, type: "number" },
          { header: "Avg score", key: "avgScore", width: 12, type: "number" },
          { header: "Passed", key: "passed", width: 10, type: "number" },
          { header: "Failed", key: "failed", width: 10, type: "number" },
          { header: "Critical findings", key: "critical", width: 18, type: "number" },
        ],
        rows: rows.map((r) => ({ ...r, avgScore: Math.round(r.avgScore * 10) / 10 })),
      });
    }
  }

  if (type === "CLIENT_PERFORMANCE" || type === "CAMPAIGN_PERFORMANCE") {
    const rows = await db
      .select({
        client: clients.name,
        campaign: campaigns.name,
        calls: sql<number>`CAST(COUNT(${calls.id}) AS integer)`,
        audited: sql<number>`CAST(COUNT(${calls.score}) AS integer)`,
        notAuditable: sql<number>`CAST(SUM(CASE WHEN ${calls.status} = 'NOT_AUDITABLE' THEN 1 ELSE 0 END) AS integer)`,
        avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
        passed: sql<number>`CAST(SUM(CASE WHEN ${calls.score} >= COALESCE(${calls.passingScore}, 80) THEN 1 ELSE 0 END) AS integer)`,
        critical: sql<number>`CAST(COALESCE(SUM(${calls.criticalViolations}), 0) AS integer)`,
      })
      .from(calls)
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
      .where(where)
      .groupBy(clients.name, campaigns.name)
      .orderBy(sql`AVG(${calls.score}) DESC`);
    sheets.push({
      name: "Performance",
      columns: [
        { header: "Client", key: "client", width: 26, type: "text" },
        { header: "Campaign", key: "campaign", width: 26, type: "text" },
        { header: "Calls", key: "calls", width: 10, type: "number" },
        { header: "Scored", key: "audited", width: 10, type: "number" },
        { header: "Not auditable", key: "notAuditable", width: 14, type: "number" },
        { header: "Avg score", key: "avgScore", width: 12, type: "number" },
        { header: "Pass rate %", key: "passRate", width: 14, type: "number" },
        { header: "Critical", key: "critical", width: 10, type: "number" },
      ],
      rows: rows.map((r) => ({
        ...r,
        campaign: r.campaign || "—",
        avgScore: Math.round(r.avgScore * 10) / 10,
        passRate: r.audited ? Math.round((r.passed / r.audited) * 1000) / 10 : 0,
      })),
    });
    recommendations.add("Prioritise coaching for campaigns below the client passing threshold.");
  }

  if (type === "AGENT_PERFORMANCE") {
    const rows = await db
      .select({
        agentId: calls.agentId,
        agent: calls.agentName,
        team: calls.team,
        supervisor: calls.supervisor,
        calls: sql<number>`CAST(COUNT(*) AS integer)`,
        audited: sql<number>`CAST(COUNT(${calls.score}) AS integer)`,
        notAuditable: sql<number>`CAST(SUM(CASE WHEN ${calls.status} = 'NOT_AUDITABLE' THEN 1 ELSE 0 END) AS integer)`,
        avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
        passed: sql<number>`CAST(SUM(CASE WHEN ${calls.score} >= COALESCE(${calls.passingScore}, 80) THEN 1 ELSE 0 END) AS integer)`,
        critical: sql<number>`CAST(COALESCE(SUM(${calls.criticalViolations}), 0) AS integer)`,
        review: sql<number>`CAST(SUM(CASE WHEN ${calls.needsReview} THEN 1 ELSE 0 END) AS integer)`,
      })
      .from(calls)
      .where(where)
      .groupBy(calls.agentId, calls.agentName, calls.team, calls.supervisor)
      .orderBy(sql`AVG(${calls.score}) IS NULL, AVG(${calls.score}) ASC`);
    sheets.push({
      name: "Agent performance",
      columns: [
        { header: "Agent ID", key: "agentId", width: 14, type: "text" },
        { header: "Agent", key: "agent", width: 24, type: "text" },
        { header: "Team", key: "team", width: 14, type: "text" },
        { header: "Supervisor", key: "supervisor", width: 18, type: "text" },
        { header: "Calls", key: "calls", width: 10, type: "number" },
        { header: "Scored", key: "audited", width: 10, type: "number" },
        { header: "Not auditable", key: "notAuditable", width: 14, type: "number" },
        { header: "Avg score", key: "avgScore", width: 12, type: "number" },
        { header: "Pass rate %", key: "passRate", width: 14, type: "number" },
        { header: "Critical", key: "critical", width: 10, type: "number" },
        { header: "Review", key: "review", width: 10, type: "number" },
      ],
      rows: rows.map((r) => ({
        ...r,
        agent: r.agent || "Unknown",
        avgScore: Math.round(r.avgScore * 10) / 10,
        passRate: r.audited ? Math.round((r.passed / r.audited) * 1000) / 10 : 0,
      })),
    });
    recommendations.add("Agents in the bottom quartile should receive targeted coaching on their two weakest parameters.");
  }

  if (type === "CRITICAL_VIOLATIONS" || type === "COMPLIANCE") {
    const rows = await db
      .select({
        ref: calls.ref,
        client: clients.name,
        agent: calls.agentName,
        type: violations.type,
        severity: violations.severity,
        description: violations.description,
        evidence: violations.evidence,
        timestamp: violations.startSeconds,
        attribution: violations.attributionConfidence,
        review: violations.needsReview,
        status: violations.status,
        createdAt: violations.createdAt,
      })
      .from(violations)
      .innerJoin(calls, eq(violations.callId, calls.id))
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .where(
        and(
          where,
          type === "CRITICAL_VIOLATIONS" ? eq(violations.severity, "CRITICAL") : isNotNull(violations.description),
          filters.severity ? eq(violations.severity, filters.severity as never) : undefined,
        ),
      )
      .orderBy(desc(violations.createdAt))
      .limit(2000);
    sheets.push({
      name: "Violations",
      columns: [
        { header: "Call", key: "ref", width: 16, type: "text" },
        { header: "Client", key: "client", width: 22, type: "text" },
        { header: "Agent", key: "agent", width: 20, type: "text" },
        { header: "Type", key: "type", width: 24, type: "text" },
        { header: "Severity", key: "severity", width: 12, type: "text" },
        { header: "Description", key: "description", width: 60, type: "text" },
        { header: "Timestamp (s)", key: "timestamp", width: 14, type: "number" },
        { header: "Attribution", key: "attribution", width: 14, type: "text" },
        { header: "Needs review", key: "review", width: 14, type: "text" },
        { header: "Status", key: "status", width: 14, type: "text" },
        { header: "Detected", key: "createdAt", width: 20, type: "date" },
      ],
      rows: rows.map((r) => ({ ...r, review: r.review ? "YES" : "NO" })),
    });
    recommendations.add("Unverified findings must be reviewed by a human before any agent misconduct conclusion is issued.");
    recommendations.add("Keep an auditable record of acknowledgement and resolution for every critical finding.");
  }

  if (type === "PARAMETER_FAILURE" || type === "COACHING") {
    const rows = await db
      .select({
        parameter: auditParameterResults.parameterName,
        category: auditParameterResults.category,
        fails: sql<number>`CAST(SUM(CASE WHEN ${auditParameterResults.status} = 'FAIL' THEN 1 ELSE 0 END) AS integer)`,
        unable: sql<number>`CAST(SUM(CASE WHEN ${auditParameterResults.status} = 'UNABLE_TO_EVALUATE' THEN 1 ELSE 0 END) AS integer)`,
        na: sql<number>`CAST(SUM(CASE WHEN ${auditParameterResults.status} = 'NOT_APPLICABLE' THEN 1 ELSE 0 END) AS integer)`,
        evaluated: sql<number>`CAST(COUNT(*) AS integer)`,
        avgEarned: sql<number>`CAST(COALESCE(AVG(${auditParameterResults.earnedScore}), 0) AS double precision)`,
        avgMax: sql<number>`CAST(COALESCE(AVG(${auditParameterResults.maxScore}), 0) AS double precision)`,
        critical: sql<number>`CAST(SUM(CASE WHEN ${auditParameterResults.isCritical} AND ${auditParameterResults.status} = 'FAIL' THEN 1 ELSE 0 END) AS integer)`,
      })
      .from(auditParameterResults)
      .innerJoin(calls, eq(auditParameterResults.callId, calls.id))
      .where(where)
      .groupBy(auditParameterResults.parameterName, auditParameterResults.category)
      .orderBy(sql`SUM(CASE WHEN ${auditParameterResults.status} = 'FAIL' THEN 1 ELSE 0 END) DESC`);
    sheets.push({
      name: "Parameter results",
      columns: [
        { header: "Parameter", key: "parameter", width: 30, type: "text" },
        { header: "Category", key: "category", width: 20, type: "text" },
        { header: "Evaluated", key: "evaluated", width: 12, type: "number" },
        { header: "Failures", key: "fails", width: 12, type: "number" },
        { header: "Unable to evaluate", key: "unable", width: 18, type: "number" },
        { header: "Not applicable", key: "na", width: 16, type: "number" },
        { header: "Average earned", key: "avgEarned", width: 16, type: "number" },
        { header: "Critical failures", key: "critical", width: 18, type: "number" },
      ],
      rows: rows.map((r) => ({
        ...r,
        avgEarned: `${Math.round(r.avgEarned * 10) / 10} / ${Math.round(r.avgMax)}`,
      })),
    });
    recommendations.add("Build refresher training around the top failing parameters in this period.");
  }

  if (type === "COACHING") {
    const rows = await db
      .select({
        ref: calls.ref,
        agent: calls.agentName,
        agentId: calls.agentId,
        score: calls.score,
        coaching: audits.coaching,
        improvements: audits.improvements,
        createdAt: audits.createdAt,
      })
      .from(audits)
      .innerJoin(calls, eq(audits.callId, calls.id))
      .where(where)
      .orderBy(desc(audits.createdAt))
      .limit(1000);
    sheets.push({
      name: "Coaching plan",
      columns: [
        { header: "Call", key: "ref", width: 16, type: "text" },
        { header: "Agent", key: "agent", width: 24, type: "text" },
        { header: "Score", key: "score", width: 10, type: "number" },
        { header: "Coaching suggestion", key: "coaching", width: 70, type: "text" },
        { header: "Improvement area", key: "improvements", width: 50, type: "text" },
        { header: "Audited at", key: "createdAt", width: 20, type: "date" },
      ],
      rows: rows.map((r) => ({
        ...r,
        coaching: (r.coaching || []).join(" | "),
        improvements: (r.improvements || []).join(" | "),
      })),
    });
  }

  if (type === "FAILED_PROCESSING") {
    const rows = await db
      .select({
        ref: calls.ref,
        client: clients.name,
        campaign: campaigns.name,
        status: calls.status,
        reason: calls.failureReason,
        retries: calls.retryCount,
        updatedAt: calls.updatedAt,
      })
      .from(calls)
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
      .where(and(where, inArray(calls.status, ["FAILED", "TRANSCRIPTION_REVIEW_REQUIRED"])))
      .orderBy(desc(calls.updatedAt))
      .limit(2000);
    sheets.push({
      name: "Failed calls",
      columns: [
        { header: "Call", key: "ref", width: 16, type: "text" },
        { header: "Client", key: "client", width: 24, type: "text" },
        { header: "Campaign", key: "campaign", width: 24, type: "text" },
        { header: "Status", key: "status", width: 28, type: "text" },
        { header: "Reason", key: "reason", width: 60, type: "text" },
        { header: "Retries", key: "retries", width: 10, type: "number" },
        { header: "Last update", key: "updatedAt", width: 20, type: "date" },
      ],
      rows: rows.map((r) => ({ ...r, campaign: r.campaign || "—", reason: processingMessage(r.reason, isSuperAdmin) || "—" })),
    });
  }

  if (type === "TRANSCRIPT") {
    const rows = await db
      .select({
        ref: calls.ref,
        client: clients.name,
        language: transcriptions.language,
        words: transcriptions.wordCount,
        duration: transcriptions.durationSeconds,
        speechPct: transcriptions.speechPercentage,
        quality: transcriptions.qualityStatus,
        flags: transcriptions.qualityFlags,
        simulated: transcriptions.isSimulated,
        createdAt: transcriptions.createdAt,
      })
      .from(transcriptions)
      .innerJoin(calls, eq(transcriptions.callId, calls.id))
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .where(where)
      .orderBy(desc(transcriptions.createdAt))
      .limit(2000);
    sheets.push({
      name: "Transcripts",
      columns: [
        { header: "Call", key: "ref", width: 16, type: "text" },
        { header: "Client", key: "client", width: 24, type: "text" },
        { header: "Language", key: "language", width: 12, type: "text" },
        { header: "Words", key: "words", width: 10, type: "number" },
        { header: "Duration (s)", key: "duration", width: 14, type: "number" },
        { header: "Speech %", key: "speechPct", width: 12, type: "number" },
        { header: "Quality", key: "quality", width: 20, type: "text" },
        { header: "Flags", key: "flags", width: 46, type: "text" },
        { header: "Source", key: "simulated", width: 16, type: "text" },
        { header: "Created", key: "createdAt", width: 20, type: "date" },
      ],
      rows: rows.map((r) => ({
        ...r,
        flags: (r.flags || []).map((f) => f.code).join(", ") || "—",
        simulated: r.simulated ? "SIMULATION" : "EXTERNAL STT",
      })),
    });
  }

  // Always include a call-level data sheet
  const callRows = await db
    .select({
      ref: calls.ref,
      externalId: calls.externalCallId,
      client: clients.name,
      campaign: campaigns.name,
      agent: calls.agentName,
      callDate: calls.callDate,
      duration: calls.durationSeconds,
      status: calls.status,
      score: calls.score,
      band: calls.band,
      critical: calls.criticalViolations,
      review: calls.needsReview,
    })
    .from(calls)
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
    .where(where)
    .orderBy(desc(callReportingDate))
    .limit(5000);
  sheets.push({
    name: "Call level data",
    columns: [
      { header: "Call ID", key: "ref", width: 16, type: "text" },
      { header: "External ID", key: "externalId", width: 22, type: "text" },
      { header: "Client", key: "client", width: 24, type: "text" },
      { header: "Campaign", key: "campaign", width: 24, type: "text" },
      { header: "Agent", key: "agent", width: 20, type: "text" },
      { header: "Call date", key: "callDate", width: 20, type: "date" },
      { header: "Duration (s)", key: "duration", width: 14, type: "number" },
      { header: "Status", key: "status", width: 28, type: "text" },
      { header: "Score", key: "score", width: 10, type: "number" },
      { header: "Band", key: "band", width: 18, type: "text" },
      { header: "Critical", key: "critical", width: 10, type: "number" },
      { header: "Review", key: "review", width: 12, type: "text" },
    ],
    rows: callRows.map((r) => ({ ...r, review: r.review ? "YES" : "NO", campaign: r.campaign || "—" })),
  });

  sheets = sheets.map((s) => ({ ...s, rows: s.rows.map((r) => ({ ...r })) }));
  const title = REPORT_TYPES.find((r) => r.value === type)?.label || "Quality report";

  return {
    type,
    title,
    clientName: clientRow?.name || (scope ? "Client" : "All clients"),
    period,
    kpis,
    sheets,
    recommendations: [...recommendations],
    rowCount: sheets.reduce((acc, s) => acc + s.rows.length, 0),
  };
}

/* ------------------------------------------------------------------ */
/* Export helpers                                                      */
/* ------------------------------------------------------------------ */

export function safeCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = value instanceof Date ? value.toISOString().slice(0, 19).replace("T", " ") : String(value);
  // Formula injection protection
  if (/^[=+\-@\t\r]/.test(str)) return `'${str}`;
  return str;
}

function csvCell(value: unknown): string {
  const str = safeCell(value);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function toCsv(dataset: ReportDataset): string {
  const lines: string[] = [];
  lines.push(`"${dataset.title}"`);
  lines.push(`"Client","${dataset.clientName}","Period","${dataset.period}"`);
  dataset.kpis.forEach((k) => lines.push(`"${k.label}","${k.value}"`));
  for (const sheet of dataset.sheets) {
    lines.push("");
    lines.push(`"${sheet.name}"`);
    lines.push(sheet.columns.map((c) => csvCell(c.header)).join(","));
    for (const row of sheet.rows) lines.push(sheet.columns.map((c) => csvCell(row[c.key])).join(","));
  }
  return lines.join("\n");
}

export async function toExcel(dataset: ReportDataset): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "AuditPulse AI";
  workbook.created = new Date();

  const summary = workbook.addWorksheet("Summary", { views: [{ state: "frozen", ySplit: 1 }] });
  summary.columns = [
    { width: 34 },
    { width: 42 },
  ];
  summary.mergeCells("A1:B1");
  const titleCell = summary.getCell("A1");
  titleCell.value = "AuditPulse AI — Quality Report";
  titleCell.font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF312E81" } };
  titleCell.alignment = { vertical: "middle" };
  summary.getRow(1).height = 28;
  summary.addRow(["Report", dataset.title]);
  summary.addRow(["Client", dataset.clientName]);
  summary.addRow(["Period", dataset.period]);
  summary.addRow(["Generated", new Date().toISOString()]);
  summary.addRow([]);
  const kpiHeader = summary.addRow(["KPI", "Value"]);
  kpiHeader.font = { bold: true, color: { argb: "FFFFFFFF" } };
  kpiHeader.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4F46E5" } };
  dataset.kpis.forEach((k) => summary.addRow([k.label, k.value]));
  summary.addRow([]);
  const recHeader = summary.addRow(["Recommendations", ""]);
  recHeader.font = { bold: true, color: { argb: "FFFFFFFF" } };
  recHeader.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4F46E5" } };
  (dataset.recommendations.length ? dataset.recommendations : ["No specific recommendations for this period."]).forEach((r) =>
    summary.addRow([r, ""]),
  );
  summary.getColumn(1).width = 34;
  summary.getColumn(2).width = 64;

  for (const sheet of dataset.sheets) {
    const ws = workbook.addWorksheet(sheet.name.slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = sheet.columns.map((c) => ({ header: c.header, key: c.key, width: c.width }));
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4338CA" } };
    ws.getRow(1).height = 22;
    sheet.rows.forEach((row) => ws.addRow(row));
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columns.length } };
    for (const col of sheet.columns) {
      if (col.type === "number") {
        ws.getColumn(col.key).numFmt = "0.0";
        if (/score|rate/i.test(col.header)) {
          ws.getColumn(col.key).eachCell((cell, rowNumber) => {
            if (rowNumber === 1) return;
            const value = Number(cell.value);
            if (Number.isNaN(value)) return;
            if (/pass|rate/i.test(col.header)) {
              cell.font = { color: { argb: value >= 80 ? "FF047857" : "FFB91C1C" } };
            } else if (/score/i.test(col.header)) {
              cell.font = { bold: true, color: { argb: value >= 90 ? "FF047857" : value >= 70 ? "FFB45309" : "FFB91C1C" } };
            }
          });
        }
      }
      if (col.type === "date") ws.getColumn(col.key).numFmt = "yyyy-mm-dd hh:mm";
    }
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function buildPdf(dataset: ReportDataset): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(font.getCharacterSet().filter((code) => bold.getCharacterSet().includes(code)));
  const pdfText = (text: string) => Array.from(text.replaceAll("→", " to "), (char) =>
    supported.has(char.codePointAt(0)!) ? char : /\s/u.test(char) ? " " : "?",
  ).join("");
  const title = pdfText(dataset.title);
  const clientName = pdfText(dataset.clientName);
  const period = pdfText(dataset.period);
  const indigo = rgb(0.2, 0.19, 0.55);
  const ink = rgb(0.09, 0.11, 0.18);
  const muted = rgb(0.38, 0.42, 0.5);
  const line = rgb(0.87, 0.88, 0.92);

  let page = doc.addPage([842, 595]);
  const margin = 40;
  let y = 595 - margin;
  let pageNumber = 1;

  const footer = () => {
    page.drawText(`AuditPulse AI · ${title} · Page ${pageNumber}`, {
      x: margin,
      y: 24,
      size: 8,
      font,
      color: muted,
    });
    page.drawLine({ start: { x: margin, y: 36 }, end: { x: 842 - margin, y: 36 }, thickness: 0.5, color: line });
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < 50) {
      footer();
      page = doc.addPage([842, 595]);
      pageNumber += 1;
      y = 595 - margin;
    }
  };

  page.drawRectangle({ x: 0, y: 595 - 84, width: 842, height: 84, color: indigo });
  page.drawText("AuditPulse AI", { x: margin, y: 595 - 38, size: 20, font: bold, color: rgb(1, 1, 1) });
  page.drawText(title, { x: margin, y: 595 - 62, size: 12, font, color: rgb(0.88, 0.89, 1) });
  page.drawText(clientName, { x: 842 - margin - font.widthOfTextAtSize(clientName, 12), y: 595 - 38, size: 12, font: bold, color: rgb(1, 1, 1) });
  page.drawText(period, { x: 842 - margin - font.widthOfTextAtSize(period, 9), y: 595 - 60, size: 9, font, color: rgb(0.88, 0.89, 1) });
  y = 595 - 108;

  page.drawText("Executive KPI overview", { x: margin, y, size: 13, font: bold, color: ink });
  y -= 22;
  const kpiWidth = (842 - margin * 2 - 12 * 3) / 4;
  dataset.kpis.forEach((kpi, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x = margin + col * (kpiWidth + 12);
    const boxY = y - row * 58;
    page.drawRectangle({ x, y: boxY - 44, width: kpiWidth, height: 48, color: rgb(0.96, 0.97, 0.99), borderColor: line, borderWidth: 0.5 });
    page.drawText(pdfText(String(kpi.label)).slice(0, 30), { x: x + 10, y: boxY - 12, size: 8, font, color: muted });
    page.drawText(pdfText(String(kpi.value)).slice(0, 20), { x: x + 10, y: boxY - 34, size: 14, font: bold, color: indigo });
  });
  y -= Math.ceil(dataset.kpis.length / 4) * 58 + 14;

  for (const sheet of dataset.sheets.slice(0, 4)) {
    ensureSpace(70);
    page.drawText(pdfText(sheet.name), { x: margin, y, size: 12, font: bold, color: ink });
    y -= 16;
    const visible = sheet.columns.slice(0, 7);
    const widths = visible.map((c) => Math.min(140, Math.max(52, c.width * 4.6)));
    // header row
    page.drawRectangle({ x: margin, y: y - 16, width: widths.reduce((a, b) => a + b, 0), height: 18, color: rgb(0.93, 0.93, 0.98) });
    let x = margin;
    visible.forEach((col, i) => {
      page.drawText(pdfText(col.header).slice(0, 24), { x: x + 4, y: y - 11, size: 7.5, font: bold, color: indigo });
      x += widths[i];
    });
    y -= 20;
    for (const row of sheet.rows.slice(0, 22)) {
      ensureSpace(16);
      x = margin;
      visible.forEach((col, i) => {
        const raw = row[col.key];
        const text = raw === null || raw === undefined ? "" : raw instanceof Date ? raw.toISOString().slice(0, 16).replace("T", " ") : String(raw);
        const maxChars = Math.floor(widths[i] / 4.2);
        page.drawText(pdfText(text).slice(0, Math.max(6, maxChars)), { x: x + 4, y: y - 10, size: 7, font, color: ink });
        x += widths[i];
      });
      y -= 14;
    }
    if (sheet.rows.length > 22) {
      page.drawText(`+ ${sheet.rows.length - 22} more rows in the Excel/CSV export`, { x: margin, y: y - 8, size: 7, font, color: muted });
      y -= 16;
    }
    y -= 14;
  }

  ensureSpace(70);
  page.drawText("Findings and recommendations", { x: margin, y, size: 12, font: bold, color: ink });
  y -= 18;
  const recs = dataset.recommendations.length ? dataset.recommendations : ["No specific recommendations for the selected period."];
  for (const rec of recs) {
    ensureSpace(28);
    const words = rec.split(" ");
    let lineText = "";
    const lines: string[] = [];
    for (const word of words) {
      if ((lineText + word).length > 118) {
        lines.push(lineText);
        lineText = `${word} `;
      } else lineText += `${word} `;
    }
    if (lineText) lines.push(lineText);
    for (const line of lines) {
      page.drawText(`• ${pdfText(line)}`.slice(0, 128), { x: margin, y, size: 8.5, font, color: ink });
      y -= 12;
    }
    y -= 4;
  }
  footer();
  return doc.save();
}
