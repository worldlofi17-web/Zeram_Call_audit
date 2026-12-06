import { wakeWorkerAfterResponse } from "@/lib/worker-trigger";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { audits, calls, campaigns, clients, processingJobs } from "@/db/schema";
import { requireApiUser, tenantScope } from "@/lib/auth";
import { handleApiError, jsonError, jsonOk, processingMessage } from "@/lib/http";
import { cancelJobs, queueStats, retryFailedJobs, retryJobs, runWorker, setQueuePaused } from "@/lib/pipeline";

export const maxDuration = 120;

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const url = new URL(request.url);
    const requestedClient = url.searchParams.get("clientId");
    const scope = tenantScope(user, requestedClient);
    const status = url.searchParams.get("status");
    const stage = url.searchParams.get("stage");

    const jobs = await db
      .select({
        id: processingJobs.id,
        stage: processingJobs.stage,
        status: processingJobs.status,
        attempts: processingJobs.attempts,
        maxAttempts: processingJobs.maxAttempts,
        priority: processingJobs.priority,
        lastError: processingJobs.lastError,
        durationMs: processingJobs.durationMs,
        availableAt: processingJobs.availableAt,
        startedAt: processingJobs.startedAt,
        completedAt: processingJobs.completedAt,
        updatedAt: processingJobs.updatedAt,
        lockedBy: processingJobs.lockedBy,
        callId: processingJobs.callId,
        callRef: calls.ref,
        callStatus: calls.status,
        callFailureReason: calls.failureReason,
        auditSummary: audits.summary,
        clientName: clients.name,
        campaignName: campaigns.name,
        agentName: calls.agentName,
      })
      .from(processingJobs)
      .leftJoin(calls, eq(processingJobs.callId, calls.id))
      .leftJoin(audits, and(eq(calls.latestAuditId, audits.id), eq(calls.id, audits.callId), eq(calls.status, "NOT_AUDITABLE")))
      .leftJoin(clients, eq(processingJobs.clientId, clients.id))
      .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
      .where(
        and(
          scope ? eq(processingJobs.clientId, scope) : undefined,
          status && status !== "ALL" ? eq(processingJobs.status, status as never) : undefined,
          stage && stage !== "ALL" ? eq(processingJobs.stage, stage as never) : undefined,
        ),
      )
      .orderBy(desc(processingJobs.createdAt))
      .limit(150);

    const stats = await queueStats(scope);
    return jsonOk({ stats, jobs: jobs.map(({ auditSummary, callFailureReason, ...job }) => ({
      ...job,
      outcome: job.status === "completed" && ["transcribe", "audit"].includes(job.stage)
        ? auditSummary ?? (job.callStatus === "TRANSCRIPTION_REVIEW_REQUIRED"
          ? processingMessage(callFailureReason, user.role === "SUPER_ADMIN") ?? "Transcription needs review before auditing."
          : null)
        : null,
      lastError: processingMessage(job.lastError, user.role === "SUPER_ADMIN"),
    })) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"]);
    const body = (await request.json()) as { action: string; ids?: string[]; limit?: number; clientId?: string | null };
    const scope = tenantScope(user, body.clientId ?? null);

    switch (body.action) {
      case "tick": {
        const result = await runWorker(Math.min(20, body.limit || 4), `ui-${user.id.slice(0, 8)}`, scope);
        return jsonOk(user.role === "SUPER_ADMIN" ? result : { ...result, messages: [] });
      }
      case "retry": {
        const ids = body.ids || [];
        const count = await retryJobs(ids, scope);
        if (count) wakeWorkerAfterResponse();
        return jsonOk({ retried: count });
      }
      case "retry-failed": {
        const count = await retryFailedJobs(scope);
        if (count) wakeWorkerAfterResponse();
        return jsonOk({ retried: count });
      }
      case "cancel": {
        const count = await cancelJobs(body.ids || [], scope);
        return jsonOk({ cancelled: count });
      }
      case "pause":
      case "resume": {
        if (user.role !== "SUPER_ADMIN") return jsonError("Only a super admin can pause or resume the shared worker", 403);
        const settings = await setQueuePaused(body.action === "pause", user.id);
        if (!settings.paused) wakeWorkerAfterResponse();
        return jsonOk(settings);
      }
      case "retry-all-failed-notifications": {
        if (user.role !== "SUPER_ADMIN") return jsonError("Not permitted", 403);
        const count = await retryFailedJobs(scope);
        if (count) wakeWorkerAfterResponse();
        return jsonOk({ retried: count });
      }
      default:
        return jsonError("Unknown queue action", 400);
    }
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await requireApiUser(["SUPER_ADMIN"]);
    const url = new URL(request.url);
    const ids = (url.searchParams.get("ids") || "").split(",").filter(Boolean);
    if (!ids.length) return jsonError("No job ids provided", 400);
    const removed = await db.delete(processingJobs).where(and(
      inArray(processingJobs.id, ids),
      inArray(processingJobs.status, ["completed", "failed", "cancelled"]),
    )).returning({ id: processingJobs.id });
    if (!removed.length) return jsonError("Only completed, failed, or cancelled jobs can be deleted.", 409);
    return jsonOk({ deleted: removed.length });
  } catch (error) {
    return handleApiError(error);
  }
}
