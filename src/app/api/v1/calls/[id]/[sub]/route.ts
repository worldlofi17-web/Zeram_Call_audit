import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditParameterResults, audits, calls, transcriptions, violations } from "@/db/schema";
import { jsonError, jsonOk, processingMessage } from "@/lib/http";
import { authenticateApiKey } from "@/lib/public-api";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; sub: string }> }) {
  const api = await authenticateApiKey(request);
  if (api instanceof Response) return api;
  const { id, sub } = await params;
  const call = (await db.select().from(calls).where(and(eq(calls.id, id), eq(calls.clientId, api.clientId))).limit(1))[0];
  if (!call) return jsonError("Call not found for this API key", 404);

  if (sub === "status") {
    return jsonOk({
      call_id: call.id,
      ref: call.ref,
      external_call_id: call.externalCallId,
      status: call.status,
      needs_review: call.needsReview,
      failure_reason: processingMessage(call.failureReason),
      updated_at: call.updatedAt,
    });
  }

  if (sub === "transcription") {
    const transcription = (await db.select().from(transcriptions).where(eq(transcriptions.callId, call.id)).limit(1))[0];
    if (!transcription) return jsonError("Transcription not available yet", 404);
    return jsonOk({
      call_id: call.id,
      language: transcription.language,
      quality_status: transcription.qualityStatus,
      quality_flags: transcription.qualityFlags,
      word_count: transcription.wordCount,
      duration_seconds: transcription.durationSeconds,
      transcript: transcription.transcript,
      segments: transcription.segments,
      audio_metrics: transcription.audioMetrics,
      simulated: transcription.isSimulated,
    });
  }

  if (sub === "audit") {
    const audit = call.latestAuditId ? (await db.select().from(audits).where(eq(audits.id, call.latestAuditId)).limit(1))[0] : null;
    if (!audit) return jsonError("Audit not available yet", 404);
    const results = await db.select().from(auditParameterResults).where(eq(auditParameterResults.auditId, audit.id));
    const callViolations = await db.select().from(violations).where(eq(violations.callId, call.id));
    return jsonOk({
      call_id: call.id,
      score: call.score,
      band: call.band,
      passing_score: call.passingScore,
      audit_status: audit.status,
      summary: audit.summary,
      customer_intent: audit.customerIntent,
      call_outcome: audit.callOutcome,
      sentiment: { customer: audit.customerSentiment, agent: audit.agentSentiment },
      prompt_version: audit.promptVersion,
      simulated: audit.isSimulated,
      parameter_results: results.map((r) => ({
        parameter_id: r.parameterCode,
        parameter_name: r.parameterName,
        status: r.status,
        earned_score: r.earnedScore,
        max_score: r.maxScore,
        needs_review: r.needsReview,
        evidence: r.evidence,
      })),
      violations: callViolations,
      coaching: audit.coaching,
      warnings: audit.warnings?.map((warning) => processingMessage(warning)),
    });
  }

  return jsonError("Unknown sub-resource. Use status, transcription or audit.", 404);
}
