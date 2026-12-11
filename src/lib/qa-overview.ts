import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { agents, auditParameterResults, audits, calls, clients, coachingTasks } from "@/db/schema";
import { callWhere, scopeClientId, type DashboardFilters } from "@/lib/analytics";
import type { SessionUser } from "@/lib/auth";

export type Metric = "audited" | "scored" | "pending";
const byMetric = {
  audited: inArray(audits.status, ["COMPLETED", "OVERRIDDEN", "REVIEW_REQUIRED"]),
  scored: and(eq(calls.status, "COMPLETED"), eq(calls.needsReview, false), eq(audits.needsHumanReview, false),
    inArray(audits.status, ["COMPLETED", "OVERRIDDEN"]), isNotNull(audits.score)),
  pending: eq(calls.status, "AUDIT_REVIEW_REQUIRED"),
};
const count = sql<number>`count(*)::integer`;
const open = sql<number>`count(${coachingTasks.id})::integer`;
const scored = sql<number>`count(*) filter (where ${byMetric.scored})::integer`;
const avg = sql<number | null>`avg(${audits.score}) filter (where ${byMetric.scored})`;
const rosterJoin = and(eq(agents.clientId, calls.clientId),
  sql`(${agents.id} = ${calls.agentId} or ${agents.externalId} = ${calls.agentId})`,
  sql`(select count(*) from agents as matches where matches.client_id = ${calls.clientId}
    and (matches.id = ${calls.agentId} or matches.external_id = ${calls.agentId})) = 1`);

export async function qaOverview(user: SessionUser, filters: DashboardFilters, metric: Metric | null, canCoach: boolean) {
  const where = callWhere(scopeClientId(user, filters), filters);
  const base = () => db.select({
    id: calls.id, ref: calls.ref, status: calls.status, score: audits.score,
  }).from(calls).innerJoin(clients, eq(clients.id, calls.clientId))
    .leftJoin(audits, and(eq(audits.id, calls.latestAuditId), eq(audits.callId, calls.id), eq(audits.clientId, calls.clientId)));
  const [totals, roster, misses, detail] = await Promise.all([
    db.select({
      audited: sql<number>`count(*) filter (where ${byMetric.audited} and ${calls.status} in ('COMPLETED', 'AUDIT_REVIEW_REQUIRED'))::integer`,
      pending: sql<number>`count(*) filter (where ${byMetric.pending})::integer`,
      scored, avg, open,
    }).from(calls).innerJoin(clients, eq(clients.id, calls.clientId))
      .leftJoin(audits, and(eq(audits.id, calls.latestAuditId), eq(audits.callId, calls.id), eq(audits.clientId, calls.clientId)))
      .leftJoin(coachingTasks, canCoach ? and(eq(coachingTasks.callId, calls.id), eq(coachingTasks.clientId, calls.clientId), ne(coachingTasks.status, "COMPLETED")) : sql`false`)
      .where(where).then(([row]) => row),
    db.select({
      id: agents.id, agent: agents.name, client: clients.name, scored, avg, open,
      finalized: sql<number>`count(*) filter (where ${calls.status} = 'COMPLETED' and not ${calls.needsReview}
        and not ${audits.needsHumanReview} and ${audits.status} in ('COMPLETED', 'OVERRIDDEN'))::integer`,
      due: sql<string | null>`min(${coachingTasks.dueDate})`,
    }).from(calls).innerJoin(clients, eq(clients.id, calls.clientId)).innerJoin(agents, rosterJoin)
      .leftJoin(audits, and(eq(audits.id, calls.latestAuditId), eq(audits.callId, calls.id), eq(audits.clientId, calls.clientId)))
      .leftJoin(coachingTasks, canCoach ? and(eq(coachingTasks.callId, calls.id), eq(coachingTasks.clientId, calls.clientId), ne(coachingTasks.status, "COMPLETED")) : sql`false`)
      .where(where).groupBy(agents.id, agents.name, clients.name).orderBy(agents.name),
    db.select({ id: agents.id, name: auditParameterResults.parameterName, count }).from(calls)
      .innerJoin(clients, eq(clients.id, calls.clientId)).innerJoin(agents, rosterJoin)
      .innerJoin(audits, and(eq(audits.id, calls.latestAuditId), eq(audits.callId, calls.id), eq(audits.clientId, calls.clientId)))
      .innerJoin(auditParameterResults, and(eq(auditParameterResults.auditId, audits.id), eq(auditParameterResults.callId, calls.id)))
      .where(and(where, byMetric.scored, inArray(auditParameterResults.status, ["FAIL", "PARTIAL"])))
      .groupBy(agents.id, auditParameterResults.parameterName).orderBy(desc(count), auditParameterResults.parameterName),
    metric ? base().where(and(where, byMetric[metric], metric === "audited" ? inArray(calls.status, ["COMPLETED", "AUDIT_REVIEW_REQUIRED"]) : undefined))
      .orderBy(desc(calls.createdAt)).limit(25) : [],
  ]);
  const topMiss = new Map<string, string>();
  for (const miss of misses) if (!topMiss.has(miss.id)) topMiss.set(miss.id, miss.name);
  return { totals, roster: roster.map((row) => ({ ...row, missed: topMiss.get(row.id) })), detail };
}
