import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { activityLogs, agents, calls, coachingRules, coachingTasks, type CoachingStatus } from "@/db/schema";
import { assertClientAccess, AuthError, requireApiMenu } from "@/lib/auth";
import { coachingActivity, coachingOwners, coachingRoles, getFollowUp, resolveAgent, syncCoaching, syncLinkedAgent } from "@/lib/coaching";
import { handleApiError, jsonOk } from "@/lib/http";

const statuses = ["OPEN", "IN_PROGRESS", "FOLLOW_UP_DUE", "COMPLETED"] as const;
const nextStatus: Partial<Record<CoachingStatus, CoachingStatus>> = { OPEN: "IN_PROGRESS", IN_PROGRESS: "FOLLOW_UP_DUE", FOLLOW_UP_DUE: "COMPLETED" };
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rule"), enabled: z.boolean(), cutoff: z.number().min(0).max(100) }),
  z.object({ action: z.literal("agent"), name: z.string().trim().min(1).max(255), externalId: z.string().trim().min(1).max(60) }),
  z.object({ action: z.literal("create"), callId: z.uuid() }),
  z.object({ action: z.literal("link"), callId: z.uuid(), agentId: z.uuid() }),
  z.object({
    action: z.literal("update"), id: z.uuid(), status: z.enum(statuses), plan: z.string().trim().min(1).max(12000),
    ownerId: z.uuid().nullable(), dueDate: z.iso.date().nullable(), followUpAuditId: z.uuid().nullable(),
    completionReason: z.string().trim().max(2000), acknowledgeReview: z.boolean(),
  }),
]);

export async function POST(request: Request) {
  try {
    const user = await requireApiMenu("coaching", [...coachingRoles]);
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new AuthError("Check the coaching form values and try again.", 422);
    const body = parsed.data;
    return await db.transaction(async (tx) => {
      if (body.action === "rule") {
        if (user.role !== "CLIENT_ADMIN" || !user.clientId) throw new AuthError("Only a Client Admin can change the coaching rule.", 403);
        const { enabled, cutoff } = body;
        await tx.insert(coachingRules).values({ clientId: user.clientId, enabled, cutoff })
          .onConflictDoUpdate({ target: coachingRules.clientId, set: { enabled, cutoff } });
        await tx.insert(activityLogs).values({
          clientId: user.clientId, userId: user.id, actorName: user.name, action: "COACHING_RULE_UPDATED",
          entityType: "client", entityId: user.clientId, detail: { enabled, cutoff },
        });
        return jsonOk({ ok: true });
      }
      if (body.action === "agent") {
        if (user.role !== "CLIENT_ADMIN" || !user.clientId) throw new AuthError("Only a Client Admin can add roster agents.", 403);
        const [agent] = await tx.insert(agents).values({ clientId: user.clientId, name: body.name, externalId: body.externalId })
          .onConflictDoNothing({ target: [agents.clientId, agents.externalId] }).returning({ id: agents.id });
        if (!agent) throw new AuthError("This agent ID is already in the roster.", 409);
        await tx.insert(activityLogs).values({ clientId: user.clientId, userId: user.id, actorName: user.name,
          action: "AGENT_ADDED", entityType: "agent", entityId: agent.id, detail: { externalId: body.externalId } });
        return jsonOk({ ok: true });
      }
      if (body.action === "create" || body.action === "link") {
        const [call] = await tx.select().from(calls).where(eq(calls.id, body.callId)).for("no key update");
        if (!call) throw new AuthError("Call not found.", 404);
        assertClientAccess(user, call.clientId);
        if (body.action === "create") return jsonOk({ id: await syncCoaching(tx, user, call.id, call.clientId, true) });
        const agent = await resolveAgent(call.clientId, body.agentId, tx);
        if (agent?.id !== body.agentId) throw new AuthError("Choose an agent from this client's roster.", 422);
        const existing = await resolveAgent(call.clientId, call.agentId, tx);
        if (existing && existing.id !== agent.id) throw new AuthError("This call is already linked.", 409);
        if (!existing) {
          await tx.update(calls).set({ agentId: agent.id, agentName: agent.name }).where(eq(calls.id, call.id));
          await tx.insert(activityLogs).values({ clientId: call.clientId, userId: user.id, actorName: user.name,
            action: "CALL_AGENT_LINKED", entityType: "call", entityId: call.id, detail: { agentId: agent.id } });
          await syncLinkedAgent(tx, user, call);
        }
        return jsonOk({ ok: true });
      }
      const [task] = await tx.select().from(coachingTasks).where(eq(coachingTasks.id, body.id)).for("update");
      if (!task) throw new AuthError("Coaching task not found.", 404);
      assertClientAccess(user, task.clientId);
      if (task.status === "COMPLETED") {
        if (task.reviewRequired && body.acknowledgeReview) {
          await tx.update(coachingTasks).set({ reviewRequired: false }).where(eq(coachingTasks.id, task.id));
          await coachingActivity(tx, user, task.clientId, "COACHING_SCORE_REVIEWED", task.id);
          return jsonOk({ ok: true });
        }
        throw new AuthError("This task is already completed.", 409);
      }
      if (body.status !== task.status && body.status !== nextStatus[task.status]) throw new AuthError("Choose the next coaching status.", 422);
      if (body.ownerId && body.ownerId !== task.ownerId && !(await coachingOwners(task.clientId, tx)).some((owner) => owner.id === body.ownerId)) {
        throw new AuthError("Choose an active lead from this client.", 422);
      }
      const candidate = body.followUpAuditId ? await getFollowUp(body.followUpAuditId, task, tx) : null;
      const followUp = candidate?.audit.score != null
        ? { callId: candidate.call.id, ref: candidate.call.ref, score: candidate.audit.score, criteria: candidate.criteria }
        : body.followUpAuditId && body.followUpAuditId === task.followUpAuditId ? task.followUpEvidence : null;
      if (body.followUpAuditId && !followUp) throw new AuthError("Choose a later finalized audit for the same agent.", 422);
      if (body.status === "COMPLETED" && !followUp && !body.completionReason) throw new AuthError("Enter a reason for completing without a follow-up.", 422);
      const reviewed = task.reviewRequired && body.acknowledgeReview;
      await tx.update(coachingTasks).set({
        plan: body.plan, ownerId: body.ownerId, dueDate: body.dueDate, status: body.status,
        followUpAuditId: body.followUpAuditId, followUpEvidence: followUp, completionReason: body.status === "COMPLETED" && !followUp ? body.completionReason : null,
        reviewRequired: task.reviewRequired && !reviewed,
      }).where(and(eq(coachingTasks.id, task.id), eq(coachingTasks.clientId, task.clientId)));
      if (task.ownerId !== body.ownerId) await coachingActivity(tx, user, task.clientId, "COACHING_ASSIGNED", task.id, { from: task.ownerId, to: body.ownerId });
      if (task.status !== body.status) await coachingActivity(tx, user, task.clientId,
        body.status === "COMPLETED" ? "COACHING_COMPLETED" : "COACHING_STATUS_CHANGED", task.id,
        { from: task.status, to: body.status, followUpAuditId: body.followUpAuditId, reason: body.completionReason });
      if (reviewed) await coachingActivity(tx, user, task.clientId, "COACHING_SCORE_REVIEWED", task.id);
      return jsonOk({ ok: true });
    });
  } catch (error) {
    return handleApiError(error);
  }
}
