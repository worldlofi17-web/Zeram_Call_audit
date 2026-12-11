import { and, desc, eq, gte, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  agents,
  alerts,
  auditParameterResults,
  audits,
  calls,
  campaigns,
  clients,
  transcriptions,
  violations,
} from "@/db/schema";
import type { SessionUser } from "@/lib/auth";

export const callReportingDate = sql<Date>`COALESCE(${calls.callDate}, ${calls.createdAt})`;

export function callReportingDateRange(from?: string | null, to?: string | null) {
  const start = from ? sql.param(new Date(`${from}T00:00:00Z`), calls.callDate) : undefined;
  const end = to ? sql.param(new Date(`${to}T23:59:59.999Z`), calls.callDate) : undefined;
  return and(start && gte(callReportingDate, start), end && lte(callReportingDate, end));
}

export type DashboardFilters = {
  clientId: string | null;
  campaignId: string | null;
  agentId: string | null;
  supervisor: string | null;
  team: string | null;
  status: string | null;
  scoreMin: number | null;
  scoreMax: number | null;
  severity: string | null;
  from: string;
  to: string;
  preset: string;
  label: string;
};

const PRESETS: Record<string, string> = {
  today: "Today",
  yesterday: "Yesterday",
  last_7: "Last 7 days",
  last_30: "Last 30 days",
  this_month: "This month",
  last_month: "Last month",
  custom: "Custom range",
};

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function resolveFilters(searchParams: Record<string, string | string[] | undefined>): DashboardFilters {
  const get = (key: string) => {
    const v = searchParams[key];
    return Array.isArray(v) ? v[0] : v ?? null;
  };
  const preset = get("preset") || "last_30";
  const now = new Date();
  let from = new Date(now);
  let to = new Date(now);
  const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0));
  switch (preset) {
    case "today":
      from = startOfDay(now);
      break;
    case "yesterday":
      from = new Date(startOfDay(now).getTime() - 86400000);
      to = new Date(startOfDay(now).getTime() - 1);
      break;
    case "last_7":
      from = new Date(startOfDay(now).getTime() - 6 * 86400000);
      break;
    case "this_month":
      from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      break;
    case "last_month":
      from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
      to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 23, 59, 59));
      break;
    case "custom": {
      const f = get("from");
      const t = get("to");
      if (f) from = new Date(`${f}T00:00:00Z`);
      if (t) to = new Date(`${t}T23:59:59Z`);
      break;
    }
    default:
      from = new Date(startOfDay(now).getTime() - 29 * 86400000);
  }
  const scoreMin = get("scoreMin") ? Number(get("scoreMin")) : null;
  const scoreMax = get("scoreMax") ? Number(get("scoreMax")) : null;
  return {
    clientId: get("clientId") || null,
    campaignId: get("campaignId") || null,
    agentId: get("agentId") || null,
    supervisor: get("supervisor") || null,
    team: get("team") || null,
    status: get("status") || null,
    scoreMin: Number.isFinite(scoreMin) ? scoreMin : null,
    scoreMax: Number.isFinite(scoreMax) ? scoreMax : null,
    severity: get("severity") || null,
    from: iso(from),
    to: iso(to),
    preset,
    label: PRESETS[preset] || PRESETS.last_30,
  };
}

export function scopeClientId(user: SessionUser, filters: DashboardFilters): string | null {
  if (user.role !== "SUPER_ADMIN") return user.clientId;
  return filters.clientId;
}

export function callWhere(clientId: string | null, f: DashboardFilters): SQL | undefined {
  const parts: (SQL | undefined)[] = [isNull(clients.deletedAt)];
  if (clientId) parts.push(eq(calls.clientId, clientId));
  if (f.campaignId) parts.push(eq(calls.campaignId, f.campaignId));
  if (f.agentId) {
    parts.push(or(eq(calls.agentId, f.agentId), sql`exists (
      select 1 from ${agents} where ${agents.clientId} = ${calls.clientId}
        and ((${agents.id} = ${f.agentId} and ${agents.externalId} = ${calls.agentId})
          or (${agents.externalId} = ${f.agentId} and ${agents.id} = ${calls.agentId}))
    )`));
  }
  if (f.supervisor) parts.push(eq(calls.supervisor, f.supervisor));
  if (f.team) parts.push(eq(calls.team, f.team));
  if (f.status) parts.push(eq(calls.status, f.status as never));
  if (f.scoreMin !== null) parts.push(gte(calls.score, f.scoreMin));
  if (f.scoreMax !== null) parts.push(lte(calls.score, f.scoreMax));
  parts.push(callReportingDateRange(f.from, f.to));
  return and(...parts);
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;

export async function getDashboardData(user: SessionUser, filters: DashboardFilters) {
  const clientId = scopeClientId(user, filters);
  const where = callWhere(clientId, filters);

  const totalsRowQuery = db
    .select({
      totalCalls: sql<number>`CAST(COUNT(${calls.id}) AS integer)`,
      transcribed: sql<number>`CAST(COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM ${transcriptions} WHERE ${transcriptions.callId} = ${calls.id})) AS integer)`,
      audited: sql<number>`CAST(COUNT(${calls.score}) AS integer)`,
      notAuditable: sql<number>`CAST(SUM(CASE WHEN ${calls.status} = 'NOT_AUDITABLE' THEN 1 ELSE 0 END) AS integer)`,
      pending: sql<number>`CAST(SUM(CASE WHEN ${calls.status} IN ('UPLOADED','VALIDATING','QUEUED','TRANSCRIBING','TRANSCRIPTION_COMPLETED','AUDIT_QUEUED','AUDITING') THEN 1 ELSE 0 END) AS integer)`,
      failed: sql<number>`CAST(SUM(CASE WHEN ${calls.status} = 'FAILED' THEN 1 ELSE 0 END) AS integer)`,
      avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
      scoredCalls: sql<number>`CAST(COUNT(${calls.score}) AS integer)`,
      auditProcessed: sql<number>`CAST(COUNT(*) FILTER (WHERE ${calls.latestAuditId} IS NOT NULL AND ${calls.status} <> 'NOT_AUDITABLE') AS integer)`,
      passed: sql<number>`CAST(SUM(CASE WHEN ${calls.score} >= COALESCE(${calls.passingScore}, 80) THEN 1 ELSE 0 END) AS integer)`,
      criticalViolations: sql<number>`CAST(COALESCE(SUM(${calls.criticalViolations}), 0) AS integer)`,
      needsReview: sql<number>`CAST(SUM(CASE WHEN ${calls.needsReview} THEN 1 ELSE 0 END) AS integer)`,
      audioSeconds: sql<number>`CAST(COALESCE(SUM(${calls.durationSeconds}), 0) AS integer)`,
      avgProcessingMs: sql<number>`CAST(COALESCE(AVG(CASE WHEN ${calls.latestAuditId} IS NOT NULL THEN ${calls.processingMs} END), 0) AS double precision)`,
    })
    .from(calls)
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(where);

  const clientTotalsQuery = db
    .select({
      total: sql<number>`CAST(COUNT(*) AS integer)`,
      active: sql<number>`CAST(SUM(CASE WHEN ${clients.status} = 'ACTIVE' THEN 1 ELSE 0 END) AS integer)`,
    })
    .from(clients)
    .where(and(isNull(clients.deletedAt), clientId ? eq(clients.id, clientId) : undefined));

  const dailyQuery = db
    .select({
      day: sql<string>`to_char(${callReportingDate} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
      calls: sql<number>`CAST(COUNT(*) AS integer)`,
      audited: sql<number>`CAST(COUNT(${calls.score}) AS integer)`,
      notAuditable: sql<number>`CAST(SUM(CASE WHEN ${calls.status} = 'NOT_AUDITABLE' THEN 1 ELSE 0 END) AS integer)`,
      avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
      failed: sql<number>`CAST(SUM(CASE WHEN ${calls.status} = 'FAILED' THEN 1 ELSE 0 END) AS integer)`,
    })
    .from(calls)
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(where)
    .groupBy(sql`1`)
    .orderBy(sql`1`);


  const byClientQuery = db
    .select({
      name: clients.name,
      calls: sql<number>`CAST(COUNT(${calls.id}) AS integer)`,
      avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
      passRate: sql<number>`CAST(CASE WHEN COUNT(${calls.score}) = 0 THEN 0 ELSE ROUND(SUM(CASE WHEN ${calls.score} >= COALESCE(${calls.passingScore}, 80) THEN 1 ELSE 0 END) * 100.0 / COUNT(${calls.score}), 1) END AS double precision)`,
    })
    .from(calls)
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(where)
    .groupBy(clients.name)
    .orderBy(sql`coalesce(avg(${calls.score}), 0) desc`);

  const byCampaignQuery = db
    .select({
      name: campaigns.name,
      calls: sql<number>`CAST(COUNT(${calls.id}) AS integer)`,
      avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
    })
    .from(calls)
    .innerJoin(campaigns, eq(calls.campaignId, campaigns.id))
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(where)
    .groupBy(campaigns.name)
    .orderBy(sql`coalesce(avg(${calls.score}), 0) desc`);

  const byAgentQuery = db
    .select({
      name: sql<string>`COALESCE(${calls.agentName}, 'Unknown')`,
      calls: sql<number>`CAST(COUNT(*) AS integer)`,
      avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
      critical: sql<number>`CAST(COALESCE(SUM(${calls.criticalViolations}), 0) AS integer)`,
    })
    .from(calls)
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(where)
    .groupBy(sql`coalesce(${calls.agentName}, 'Unknown')`)
    .having(sql`count(${calls.score}) > 0`)
    .orderBy(sql`coalesce(avg(${calls.score}), 0) desc`)
    .limit(10);

  const topFailedParametersQuery = db
    .select({
      name: auditParameterResults.parameterName,
      failures: sql<number>`CAST(SUM(CASE WHEN ${auditParameterResults.status} = 'FAIL' THEN 1 ELSE 0 END) AS integer)`,
      unable: sql<number>`CAST(SUM(CASE WHEN ${auditParameterResults.status} = 'UNABLE_TO_EVALUATE' THEN 1 ELSE 0 END) AS integer)`,
    })
    .from(auditParameterResults)
    .innerJoin(calls, eq(auditParameterResults.callId, calls.id))
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(where)
    .groupBy(auditParameterResults.parameterName)
    .orderBy(sql`SUM(CASE WHEN ${auditParameterResults.status} = 'FAIL' THEN 1 ELSE 0 END) desc`)
    .limit(8);

  const violationTrendQuery = db
    .select({
      day: sql<string>`to_char(${violations.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
      critical: sql<number>`CAST(SUM(CASE WHEN ${violations.severity} = 'CRITICAL' THEN 1 ELSE 0 END) AS integer)`,
      high: sql<number>`CAST(SUM(CASE WHEN ${violations.severity} = 'HIGH' THEN 1 ELSE 0 END) AS integer)`,
      other: sql<number>`CAST(SUM(CASE WHEN ${violations.severity} IN ('MEDIUM','LOW') THEN 1 ELSE 0 END) AS integer)`,
    })
    .from(violations)
    .innerJoin(calls, eq(violations.callId, calls.id))
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(where)
    .groupBy(sql`1`)
    .orderBy(sql`1`);

  const speechQuery = db
    .select({
      avgSpeech: sql<number>`CAST(COALESCE(AVG(${transcriptions.speechPercentage}), 0) AS double precision)`,
      totalSpeech: sql<number>`CAST(COALESCE(SUM(${transcriptions.durationSeconds} * COALESCE(${transcriptions.speechPercentage}, 0) / 100), 0) AS double precision)`,
      totalAudio: sql<number>`CAST(COALESCE(SUM(${transcriptions.durationSeconds}), 0) AS double precision)`,
    })
    .from(transcriptions)
    .innerJoin(calls, eq(transcriptions.callId, calls.id))
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(where);

  const completedAuditWhere = and(where, sql`${audits.status} <> 'NOT_AUDITABLE'`);
  const outcomesQuery = db
    .select({
      name: sql<string>`COALESCE(${audits.callOutcome}, 'unknown')`,
      value: sql<number>`CAST(COUNT(*) AS integer)`,
    })
    .from(audits)
    .innerJoin(calls, eq(audits.callId, calls.id))
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(completedAuditWhere)
    .groupBy(sql`1`)
    .orderBy(sql`count(*) desc`)
    .limit(6);

  const sentimentsQuery = db
    .select({
      name: sql<string>`COALESCE(${audits.customerSentiment}, 'unknown')`,
      value: sql<number>`CAST(COUNT(*) AS integer)`,
    })
    .from(audits)
    .innerJoin(calls, eq(audits.callId, calls.id))
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(completedAuditWhere)
    .groupBy(sql`1`)
    .orderBy(sql`count(*) desc`)
    .limit(6);

  const statusesQuery = db
    .select({ name: calls.status, value: sql<number>`CAST(COUNT(*) AS integer)` })
    .from(calls)
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .where(where)
    .groupBy(calls.status)
    .orderBy(sql`count(*) desc`);

  const recentCallsQuery = db
    .select({
      id: calls.id,
      ref: calls.ref,
      client: clients.name,
      agent: calls.agentName,
      campaign: campaigns.name,
      status: calls.status,
      score: calls.score,
      band: calls.band,
      critical: calls.criticalViolations,
      callDate: calls.callDate,
      duration: calls.durationSeconds,
      review: calls.needsReview,
    })
    .from(calls)
    .innerJoin(clients, eq(calls.clientId, clients.id))
    .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
    .where(where)
    .orderBy(desc(callReportingDate))
    .limit(8);

  const recentAlertsQuery = db
    .select({
      id: alerts.id,
      subject: alerts.subject,
      severity: alerts.severity,
      status: alerts.status,
      type: alerts.type,
      createdAt: alerts.createdAt,
      client: clients.name,
      callRef: calls.ref,
      callId: alerts.callId,
    })
    .from(alerts)
    .innerJoin(clients, eq(alerts.clientId, clients.id))
    .leftJoin(calls, eq(alerts.callId, calls.id))
    .where(and(isNull(clients.deletedAt), clientId ? eq(alerts.clientId, clientId) : undefined))
    .orderBy(desc(alerts.createdAt))
    .limit(6);

  const filterQueries = {
    clients: db
      .select({ id: clients.id, name: clients.name, status: clients.status })
      .from(clients)
      .where(and(isNull(clients.deletedAt), clientId ? eq(clients.id, clientId) : undefined))
      .orderBy(clients.name),
    campaigns: db
      .select({ id: campaigns.id, name: campaigns.name, clientId: campaigns.clientId })
      .from(campaigns)
      .where(and(eq(campaigns.status, "ACTIVE"), clientId ? eq(campaigns.clientId, clientId) : undefined))
      .orderBy(campaigns.name),
    agents: db
      .select({ id: calls.agentId, name: sql<string>`coalesce(max(${calls.agentName}), ${calls.agentId})` })
      .from(calls)
      .where(and(clientId ? eq(calls.clientId, clientId) : undefined, sql`${calls.agentId} is not null`))
      .groupBy(calls.agentId)
      .orderBy(sql`coalesce(max(${calls.agentName}), ${calls.agentId})`)
      .limit(200),
    supervisors: db
      .selectDistinct({ name: calls.supervisor })
      .from(calls)
      .where(and(clientId ? eq(calls.clientId, clientId) : undefined, sql`${calls.supervisor} is not null`)),
    teams: db
      .selectDistinct({ name: calls.team })
      .from(calls)
      .where(and(clientId ? eq(calls.clientId, clientId) : undefined, sql`${calls.team} is not null`)),
  };

  // These reads depend only on the authorized scope and can share one pool.
  const [
    [totalsRow], [clientTotals], daily, byClient, byCampaign, byAgent,
    topFailedParameters, violationTrend, [speech], outcomes, sentiments,
    statuses, recentCalls, recentAlerts, clientOptions, campaignOptions,
    agentOptions, supervisorOptions, teamOptions,
  ] = await Promise.all([
    totalsRowQuery, clientTotalsQuery, dailyQuery, byClientQuery, byCampaignQuery, byAgentQuery,
    topFailedParametersQuery, violationTrendQuery, speechQuery, outcomesQuery, sentimentsQuery,
    statusesQuery, recentCallsQuery, recentAlertsQuery, filterQueries.clients, filterQueries.campaigns,
    filterQueries.agents, filterQueries.supervisors, filterQueries.teams,
  ]);
  const filterOptions = {
    clients: clientOptions,
    campaigns: campaignOptions,
    agents: agentOptions,
    supervisors: supervisorOptions,
    teams: teamOptions,
  };
  const speechShare = speech?.avgSpeech || 0;

  const passFail = [
    { name: "Passed", value: totalsRow?.passed ?? 0 },
    {
      name: "Failed",
      value: Math.max(0, (totalsRow?.scoredCalls ?? 0) - (totalsRow?.passed ?? 0)),
    },
    { name: "Not auditable", value: totalsRow?.notAuditable ?? 0 },
    {
      name: "Unscored",
      value: Math.max(0, (totalsRow?.totalCalls ?? 0) - (totalsRow?.scoredCalls ?? 0) - (totalsRow?.notAuditable ?? 0)),
    },
  ];

  return {
    filters,
    kpis: {
      totalClients: clientTotals?.total ?? 0,
      activeClients: clientTotals?.active ?? 0,
      totalCalls: totalsRow?.totalCalls ?? 0,
      transcribed: totalsRow?.transcribed ?? 0,
      audited: totalsRow?.audited ?? 0,
      auditProcessed: totalsRow?.auditProcessed ?? 0,
      notAuditable: totalsRow?.notAuditable ?? 0,
      pending: totalsRow?.pending ?? 0,
      failed: totalsRow?.failed ?? 0,
      avgScore: Math.round((totalsRow?.avgScore ?? 0) * 10) / 10,
      passRate: totalsRow?.scoredCalls
        ? Math.round(((totalsRow.passed || 0) / totalsRow.scoredCalls) * 1000) / 10
        : 0,
      criticalViolations: totalsRow?.criticalViolations ?? 0,
      needsReview: totalsRow?.needsReview ?? 0,
      audioHours: Math.round(((totalsRow?.audioSeconds ?? 0) / 3600) * 10) / 10,
      avgProcessingSeconds: Math.round(((totalsRow?.avgProcessingMs ?? 0) / 1000) * 10) / 10,
      successRate: totalsRow?.totalCalls
        ? Math.round(((totalsRow.totalCalls - (totalsRow.failed || 0)) / totalsRow.totalCalls) * 1000) / 10
        : 0,
    },
    charts: {
      daily: daily.map((d) => ({
        day: d.day.slice(5),
        calls: d.calls,
        audited: d.audited,
        notAuditable: d.notAuditable,
        avgScore: Math.round(d.avgScore * 10) / 10,
        failed: d.failed,
      })),
      passFail,
      byClient: byClient.map((c) => ({ ...c, avgScore: Math.round(c.avgScore * 10) / 10 })),
      byCampaign: byCampaign.map((c) => ({ ...c, avgScore: Math.round(c.avgScore * 10) / 10 })),
      byAgent: byAgent.map((a) => ({ ...a, avgScore: Math.round(a.avgScore * 10) / 10 })),
      topFailedParameters,
      violationTrend: violationTrend.map((v) => ({ ...v, day: v.day.slice(5) })),
      speechSplit: [
        { name: "Speech", value: Math.round(speechShare * 10) / 10 },
        { name: "Silence / non-speech", value: Math.round((100 - speechShare) * 10) / 10 },
      ],
      outcomes,
      sentiments,
      statuses,
    },
    recentCalls,
    recentAlerts,
    filterOptions,
  };
}
