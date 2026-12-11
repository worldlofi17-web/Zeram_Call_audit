import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import {
  activityLogs, agents, auditParameterResults, audits, calls, coachingRules, coachingTasks, manualAuditReviews, users,
  type CoachingCriterion,
} from "@/db/schema";
import { AuthError, type SessionUser } from "@/lib/auth";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export const coachingRoles = ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"] as const;

export async function resolveAgent(clientId: string, identifier: string | null, tx: Transaction | typeof db = db) {
  if (!identifier) return null;
  const rows = await tx.select().from(agents).where(and(eq(agents.clientId, clientId),
    or(eq(agents.id, identifier), eq(agents.externalId, identifier))));
  return rows.length === 1 ? rows[0] : null;
}

export async function getCoachingRule(clientId: string, tx: Transaction | typeof db = db) {
  const [rule] = await tx.select().from(coachingRules).where(eq(coachingRules.clientId, clientId));
  return rule ?? { clientId, enabled: false, cutoff: 75 };
}

export function isFinalized(call: typeof calls.$inferSelect, audit: typeof audits.$inferSelect) {
  return call.latestAuditId === audit.id && call.status === "COMPLETED" && !call.needsReview &&
    !audit.needsHumanReview && (audit.status === "COMPLETED" || audit.status === "OVERRIDDEN") &&
    audit.score !== null && Number.isFinite(audit.score);
}

export async function coachingCriteria(auditId: string, callId: string, tx: Transaction | typeof db = db) {
  const rows = await tx.select().from(auditParameterResults)
    .where(and(eq(auditParameterResults.auditId, auditId), eq(auditParameterResults.callId, callId)))
    .orderBy(auditParameterResults.parameterCode);
  return rows.map((row): CoachingCriterion => ({
    code: row.parameterCode,
    name: row.parameterName,
    status: row.status,
    earned: row.earnedScore,
    max: row.maxScore,
    evidence: row.evidence.flatMap((entry) => {
      if (!entry || typeof entry !== "object" || !("quote" in entry) || typeof entry.quote !== "string") return [];
      return [{
        quote: entry.quote,
        start_seconds: "start_seconds" in entry && typeof entry.start_seconds === "number" ? entry.start_seconds : undefined,
        end_seconds: "end_seconds" in entry && typeof entry.end_seconds === "number" ? entry.end_seconds : undefined,
      }];
    }),
  }));
}

export function coachingActivity(tx: Transaction, user: SessionUser | null, clientId: string, action: string, id: string, detail: Record<string, unknown> = {}) {
  return tx.insert(activityLogs).values({ clientId, userId: user?.id ?? null, actorName: user?.name ?? "system",
    action, entityType: "coaching_task", entityId: id, detail });
}

export async function markCoachingSourceChanged(tx: Transaction, user: SessionUser | null, source: {
  callId: string; clientId: string; auditId: string; score: number | null;
}) {
  const { callId, clientId, auditId, score } = source;
  const [existing] = await tx.select().from(coachingTasks)
    .where(and(eq(coachingTasks.callId, callId), eq(coachingTasks.clientId, clientId))).for("update");
  if (!existing) return null;
  const previous = existing.reviewedSource ?? { auditId: existing.auditId, score: existing.score };
  if (previous.auditId !== auditId || previous.score !== score) {
    await tx.update(coachingTasks).set({ reviewRequired: true, reviewedSource: { auditId, score } }).where(eq(coachingTasks.id, existing.id));
    await coachingActivity(tx, user, clientId, "COACHING_SCORE_REVIEW_REQUIRED", existing.id, { auditId, score });
  }
  return existing.id;
}

export async function syncCoaching(tx: Transaction, user: SessionUser, callId: string, clientId: string, manual = false) {
  const [call] = await tx.select().from(calls).where(and(eq(calls.id, callId), eq(calls.clientId, clientId))).for("no key update");
  const [audit] = call?.latestAuditId ? await tx.select().from(audits).where(and(
    eq(audits.id, call.latestAuditId), eq(audits.callId, callId), eq(audits.clientId, clientId),
  )) : [];
  if (!call || !audit || !isFinalized(call, audit) || audit.score === null) {
    if (manual) throw new AuthError("Choose a finalized audit with a score.", 422);
    return null;
  }
  const existing = await markCoachingSourceChanged(tx, user, { callId, clientId, auditId: audit.id, score: audit.score });
  if (existing) return existing;
  const rule = await getCoachingRule(clientId, tx);
  if (!manual && (!rule.enabled || audit.score >= rule.cutoff)) return null;
  const agent = await resolveAgent(clientId, call.agentId, tx);
  if (!agent) {
    if (manual) throw new AuthError("Link agent to enable coaching", 422);
    return null;
  }
  const criteria = await coachingCriteria(audit.id, call.id, tx);
  const [task] = await tx.insert(coachingTasks).values({
    clientId, callId, auditId: audit.id, agentId: agent.id, score: audit.score, cutoff: rule.cutoff, criteria,
    plan: audit.coaching.join("\n") || audit.improvements.join("\n") || "Review the missed QA criteria and agree on practice for the next call.",
  }).onConflictDoNothing({ target: coachingTasks.callId }).returning({ id: coachingTasks.id });
  if (!task) return null;
  await coachingActivity(tx, user, clientId, "COACHING_CREATED", task.id, { callId, auditId: audit.id, score: audit.score, cutoff: rule.cutoff, manual });
  return task.id;
}

export async function getFollowUp(auditId: string, task: typeof coachingTasks.$inferSelect, tx: Transaction | typeof db = db) {
  const [audit] = await tx.select().from(audits).where(and(eq(audits.id, auditId), eq(audits.clientId, task.clientId)));
  if (!audit || audit.callId === task.callId || audit.createdAt <= task.createdAt) return null;
  const [call] = await tx.select().from(calls).where(and(eq(calls.id, audit.callId), eq(calls.clientId, task.clientId)));
  if (!call || !isFinalized(call, audit)) return null;
  const agent = await resolveAgent(task.clientId, call.agentId, tx);
  if (agent?.id !== task.agentId) return null;
  return { audit, call, criteria: await coachingCriteria(audit.id, call.id, tx) };
}

export function coachingOwners(clientId: string, tx: Transaction | typeof db = db) {
  return tx.select({ id: users.id, name: users.name }).from(users).where(and(
    eq(users.clientId, clientId), eq(users.status, "ACTIVE"), isNull(users.deletedAt),
    inArray(users.role, ["CLIENT_ADMIN", "QUALITY_ANALYST"]),
  )).orderBy(users.name);
}

export async function syncLinkedAgent(tx: Transaction, user: SessionUser, call: typeof calls.$inferSelect) {
  if (!call.latestAuditId) return;
  const [review] = await tx.select({ id: manualAuditReviews.id }).from(manualAuditReviews).where(and(
    eq(manualAuditReviews.callId, call.id), eq(manualAuditReviews.auditId, call.latestAuditId),
    inArray(manualAuditReviews.decision, ["APPROVED", "OVERRIDDEN"]),
  )).limit(1);
  if (review) await syncCoaching(tx, user, call.id, call.clientId);
}
