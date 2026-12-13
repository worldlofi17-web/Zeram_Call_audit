import { wakeWorkerAfterResponse } from "@/lib/worker-trigger";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  activityLogs,
  auditParameterResults,
  auditParameters,
  audits,
  calls,
  campaigns,
  clients,
  manualAuditReviews,
  processingJobs,
  transcriptions,
} from "@/db/schema";
import { assertClientAccess, logActivity, requireApiUser } from "@/lib/auth";
import { createSimpleAlert } from "@/lib/notifications";
import { BillingError, chargeCompletedAudit, getWalletInfo } from "@/lib/billing";
import { markCoachingSourceChanged, syncCoaching } from "@/lib/coaching";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";
import { cancelJobs, enqueueJob, markCallNotAuditable } from "@/lib/pipeline";
import { computeScore, DEFAULT_BANDS, scoreBand, type AudioMetrics, type ScoreBands } from "@/lib/audit-engine";
import { evaluateAuditEligibility, resolveAuditEligibility } from "@/lib/eligibility";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"]);
    const { id } = await params;
    const body = (await request.json()) as {
      action: string;
      reason?: string;
      decision?: "APPROVED" | "OVERRIDDEN" | "FLAGGED";
      overrides?: { parameterCode: string; status: string; earnedScore?: number; note?: string }[];
      finalScore?: number;
    };
    const call = (await db.select().from(calls).where(eq(calls.id, id)).limit(1))[0];
    if (!call) return jsonError("Call not found", 404);
    assertClientAccess(user, call.clientId);

    if (body.action === "cancel") {
      const jobs = await db.select({ id: processingJobs.id }).from(processingJobs).where(and(eq(processingJobs.callId, id), inArray(processingJobs.status, ["pending", "running"])));
      await cancelJobs(jobs.map((j) => j.id));
      await db.update(calls).set({ status: "CANCELLED", updatedAt: new Date() }).where(eq(calls.id, id));
      await logActivity({ user, clientId: call.clientId, action: "CALL_CANCELLED", entityType: "call", entityId: id });
      return jsonOk({ ok: true, status: "CANCELLED" });
    }

    if (body.action === "retranscribe") {
      const wallet = await getWalletInfo(call.clientId);
      if (wallet?.blockedReason) {
        return jsonError(wallet.blockedReason, 402, { code: "INSUFFICIENT_BALANCE", balance: wallet.balance, rate: wallet.rate, currency: wallet.currency });
      }
    }

    if (body.action === "retranscribe") {
      const jobs = await db.select({ id: processingJobs.id }).from(processingJobs).where(and(eq(processingJobs.callId, id), inArray(processingJobs.status, ["pending"])));
      await cancelJobs(jobs.map((j) => j.id));
      await db.delete(transcriptions).where(eq(transcriptions.callId, id));
      await db.update(calls).set({ status: "QUEUED", needsReview: true, failureReason: null, sttCallId: null, updatedAt: new Date() }).where(eq(calls.id, id));
      await enqueueJob({ callId: id, clientId: call.clientId, stage: "transcribe", priority: 1 });
      wakeWorkerAfterResponse();
      await logActivity({ user, clientId: call.clientId, action: "CALL_RETRANSCRIBE_REQUESTED", entityType: "call", entityId: id });
      return jsonOk({ ok: true, status: "QUEUED", message: "Transcription re-queued for automatic processing." });
    }

    if (body.action === "reaudit") {
      const transcription = (await db.select().from(transcriptions).where(eq(transcriptions.callId, id)).limit(1))[0];
      if (!transcription) return jsonError("No transcription available to audit. Re-transcribe first.", 422);
      if (transcription.qualityStatus !== "RELIABLE") return jsonError("Transcription is flagged unreliable. Review or retranscribe before auditing.", 422);
      const client = (await db.select().from(clients).where(eq(clients.id, call.clientId)).limit(1))[0];
      const campaign = call.campaignId ? (await db.select().from(campaigns).where(eq(campaigns.id, call.campaignId)).limit(1))[0] : null;
      const eligibilityConfig = resolveAuditEligibility(client, campaign);
      const eligibility = evaluateAuditEligibility({
        transcript: transcription.transcript,
        metrics: (transcription.audioMetrics || {}) as AudioMetrics,
        segments: (transcription.segments || []) as never[],
        durationSeconds: transcription.durationSeconds ?? call.durationSeconds,
        config: eligibilityConfig,
      });
      if (!eligibility.eligible && eligibilityConfig.skipGeminiForIneligible) {
        const pending = await db
          .select({ id: processingJobs.id, stage: processingJobs.stage })
          .from(processingJobs)
          .where(and(eq(processingJobs.callId, id), eq(processingJobs.status, "pending")));
        await cancelJobs(pending.filter((job) => job.stage === "audit").map((job) => job.id));
        const skipped = await markCallNotAuditable({ call, client, campaign, eligibility, config: eligibilityConfig, stage: "audit" });
        await logActivity({
          user,
          clientId: call.clientId,
          action: "CALL_REAUDIT_SKIPPED",
          entityType: "call",
          entityId: id,
          detail: { reason: skipped.reason, detail: skipped.detail },
        });
        return jsonOk({ ok: true, status: "NOT_AUDITABLE", reason: skipped.reason, detail: skipped.detail });
      }
      const wallet = await getWalletInfo(call.clientId);
      if (wallet?.blockedReason) {
        return jsonError(wallet.blockedReason, 402, { code: "INSUFFICIENT_BALANCE", balance: wallet.balance, rate: wallet.rate, currency: wallet.currency });
      }
      await db.update(calls).set({ status: "AUDIT_QUEUED", needsReview: false, updatedAt: new Date() }).where(eq(calls.id, id));
      await enqueueJob({ callId: id, clientId: call.clientId, stage: "audit", priority: 1 });
      wakeWorkerAfterResponse();
      await logActivity({ user, clientId: call.clientId, action: "CALL_REAUDIT_REQUESTED", entityType: "call", entityId: id });
      return jsonOk({ ok: true, status: "AUDIT_QUEUED" });
    }

    if (body.action === "manual-review" || body.action === "confirm-review") {
      const selectedAuditId = call.latestAuditId;
      let lowBalance: string | null = null;
      const response = await db.transaction(async (tx) => {
        const [call] = await tx.select().from(calls).where(eq(calls.id, id)).for("no key update");
        if (!call) return jsonError("Call not found", 404);
        assertClientAccess(user, call.clientId);
        if (call.latestAuditId !== selectedAuditId) return jsonError("The audit changed. Refresh and try again.", 409);
        const reason = (body.reason || "").trim();
        if (reason.length < 10) return jsonError("A reason of at least 10 characters is required for manual review", 422);
        if (!call.latestAuditId) return jsonError("This call has no AI audit to review yet", 422);
        const audit = (await tx.select().from(audits).where(eq(audits.id, call.latestAuditId)).limit(1))[0];
        if (!audit || audit.clientId !== call.clientId || audit.callId !== id) return jsonError("Audit record not found", 404);
        if (!["COMPLETED", "AUDIT_REVIEW_REQUIRED"].includes(call.status)) return jsonError("Wait for the audit to finish processing.", 409);
        if (body.finalScore !== undefined && !Number.isFinite(body.finalScore)) return jsonError("Enter a valid score.", 422);
        if (body.decision && !["APPROVED", "OVERRIDDEN", "FLAGGED"].includes(body.decision)) return jsonError("Choose a valid review decision.", 422);
        const results = await tx.select().from(auditParameterResults).where(eq(auditParameterResults.auditId, audit.id));
        const parameterRows = await tx.select().from(auditParameters).where(eq(auditParameters.clientId, call.clientId));
        const paramByCode = new Map(parameterRows.map((p) => [p.code, p]));

        const overrides = body.overrides || [];
        for (const override of overrides) {
          const target = results.find((r) => r.parameterCode === override.parameterCode);
          if (!target) continue;
          const config = paramByCode.get(override.parameterCode);
          const maxScore = config?.maxScore ?? target.maxScore;
          const earned = override.status === "PASS" ? maxScore : Math.max(0, Math.min(maxScore, Number(override.earnedScore ?? target.earnedScore)));
          await tx
            .update(auditParameterResults)
            .set({
              status: override.status as any["status"],
              earnedScore: earned,
              reason: `${target.reason || ""}\n\n[Manual override by ${user.name}] ${override.note || reason}`.trim(),
              source: "MANUAL",
              needsReview: false,
            })
            .where(eq(auditParameterResults.id, target.id));
        }

        const updated = await tx.select().from(auditParameterResults).where(eq(auditParameterResults.auditId, audit.id));
        const client = (await tx.select().from(clients).where(eq(clients.id, call.clientId)).limit(1))[0];
        const campaign = call.campaignId ? (await tx.select().from(campaigns).where(eq(campaigns.id, call.campaignId)).limit(1))[0] : null;
        const passingScore = campaign?.passingScore ?? client?.passingScore ?? 80;
        const bands = (client?.scoreBands as ScoreBands) || DEFAULT_BANDS;
        const recalculated = computeScore(
          updated.map((r) => {
            const config = paramByCode.get(r.parameterCode);
            return {
              parameterCode: r.parameterCode,
              parameterName: r.parameterName,
              category: r.category || "General",
              status: r.status,
              earnedScore: r.earnedScore,
              maxScore: r.maxScore,
              weight: config?.weight ?? r.weight,
              weightedEarned: 0,
              isCritical: config?.criticalViolation ?? r.isCritical,
              mandatory: config?.mandatory ?? false,
              needsReview: r.needsReview,
              confidence: r.confidence ?? 0.5,
            };
          }),
          passingScore,
          bands,
          resolveAuditEligibility(client, campaign).minAuditCoveragePercent,
        );
        const finalScore = body.finalScore !== undefined ? Math.max(0, Math.min(100, Number(body.finalScore))) : recalculated.score;
        const decision = body.decision || (overrides.length ? "OVERRIDDEN" : "APPROVED");

        const debit = decision !== "FLAGGED" && finalScore !== null ? await chargeCompletedAudit(tx, call, audit.id) : null;
        if (debit && !debit.ok) throw new BillingError(debit.reason, { balance: debit.balance, rate: debit.rate, currency: debit.currency });
        lowBalance = debit?.lowBalance ?? null;
        await tx.insert(manualAuditReviews).values({
          callId: call.id,
          auditId: audit.id,
          reviewerId: user.id,
          reviewerName: user.name,
          decision,
          finalScore: finalScore ?? null,
          band: scoreBand(finalScore ?? null, bands),
          reason,
          overrides,
        });
        await tx
          .update(audits)
          .set({
            status: decision === "APPROVED" ? "COMPLETED" : "OVERRIDDEN",
            needsHumanReview: decision === "FLAGGED",
            score: finalScore,
            band: scoreBand(finalScore ?? null, bands),
            warnings: [...(audit.warnings || []), `Manual review by ${user.name}: ${reason}`],
          })
          .where(eq(audits.id, audit.id));
        await tx
          .update(calls)
          .set({
            score: finalScore,
            band: scoreBand(finalScore ?? null, bands),
            status: decision === "FLAGGED" ? "AUDIT_REVIEW_REQUIRED" : "COMPLETED",
            needsReview: decision === "FLAGGED",
            costAmount: debit?.ok ? debit.amount : call.costAmount,
            updatedAt: new Date(),
          })
          .where(eq(calls.id, id));
        if (decision !== "FLAGGED") {
          if (finalScore === null) await markCoachingSourceChanged(tx, user, { callId: id, clientId: call.clientId, auditId: audit.id, score: null });
          else await syncCoaching(tx, user, id, call.clientId);
        }
        await tx.insert(activityLogs).values({
          userId: user.id, actorName: user.name, clientId: call.clientId,
          action: "MANUAL_AUDIT_REVIEW", entityType: "call", entityId: id,
          detail: { decision, reason, overrides: overrides.length, previousScore: audit.score, finalScore },
        });
        return jsonOk({ ok: true, finalScore, band: scoreBand(finalScore ?? null, bands), coverage: recalculated.coverage, decision });
      });
      if (lowBalance) {
        await createSimpleAlert({
          clientId: call.clientId, callId: call.id, auditId: selectedAuditId,
          type: "LOW_BALANCE", severity: "HIGH", subject: "Low wallet balance: " + call.ref,
          message: lowBalance, dedupeKey: "LOW_BALANCE:" + call.clientId + ":" + new Date().toISOString().slice(0, 10),
        }).catch(() => null);
      }
      return response;
    }

    return jsonError("Unknown call action", 400);
  } catch (error) {
    return handleApiError(error);
  }
}
