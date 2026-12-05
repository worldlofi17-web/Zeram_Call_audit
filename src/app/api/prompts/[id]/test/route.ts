import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditParameters, calls, campaigns, clients, promptTemplates, transcriptions } from "@/db/schema";
import { assertClientAccess, requireApiUser } from "@/lib/auth";
import { handleApiError, jsonError, jsonOk, processingMessage } from "@/lib/http";
import { buildAuditRequest, compilePrompt, computeScore, DEFAULT_BANDS, redactPii, sanitizeAiOutput } from "@/lib/audit-engine";
import { GeminiError, runGeminiAudit } from "@/lib/ai/gemini";
import { simulateTranscription } from "@/lib/ai/simulator";
import type { TranscriptSegment } from "@/lib/audit-engine";

export const maxDuration = 120;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"]);
    const { id } = await params;
    const body = (await request.json()) as { callId?: string; transcript?: string };
    const prompt = (await db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).limit(1))[0];
    if (!prompt) return jsonError("Prompt not found", 404);
    assertClientAccess(user, prompt.clientId);
    const client = (await db.select().from(clients).where(eq(clients.id, prompt.clientId)).limit(1))[0];
    const params2 = await db
      .select()
      .from(auditParameters)
      .where(and(eq(auditParameters.clientId, prompt.clientId), eq(auditParameters.active, true)))
      .orderBy(auditParameters.displayOrder);
    if (!params2.length) return jsonError("This client has no active audit parameters", 422);

    let transcript = body.transcript?.trim();
    let segments: TranscriptSegment[] = [];
    let metrics: Record<string, unknown> = {};
    let campaignName = "Preview campaign";
    let isSimulatedSample = false;

    if (body.callId) {
      const call = (await db.select().from(calls).where(eq(calls.id, body.callId)).limit(1))[0];
      if (!call) return jsonError("Call not found", 404);
      assertClientAccess(user, call.clientId);
      const transcription = (await db.select().from(transcriptions).where(eq(transcriptions.callId, call.id)).limit(1))[0];
      if (!transcription) return jsonError("Selected call has no transcription yet", 422);
      transcript = transcription.transcript;
      segments = (transcription.segments as unknown as TranscriptSegment[]) || [];
      metrics = (transcription.audioMetrics || {}) as Record<string, unknown>;
      const campaign = call.campaignId ? (await db.select().from(campaigns).where(eq(campaigns.id, call.campaignId)).limit(1))[0] : null;
      campaignName = campaign?.name || campaignName;
    }

    if (!transcript) {
      const sim = simulateTranscription({ ref: "PROMPT-TEST", durationSeconds: 240, agentName: "Sample Agent", language: "en" });
      transcript = sim.transcript || "";
      segments = (sim.segments as TranscriptSegment[]) || [];
      metrics = (sim.audio_metrics || {}) as Record<string, unknown>;
      isSimulatedSample = true;
    }

    const redacted = redactPii(transcript);
    const compiled = compilePrompt(prompt, {
      client_name: client?.name || "Client",
      campaign_name: campaignName,
      language: "en",
      transcript: redacted.text,
      segments: JSON.stringify(segments),
      audio_metrics: JSON.stringify(metrics),
      vad: "{}",
      audit_parameters: JSON.stringify(params2.map((p) => ({ id: p.code, name: p.name, instruction: p.instructions }))),
      call_metadata: JSON.stringify({ test: true }),
    });

    const requestPayload = buildAuditRequest({
      compiledPrompt: compiled,
      transcript: redacted.text,
      segments,
      audioMetrics: metrics as never,
      parameters: params2,
      language: "en",
    });

    const result = await runGeminiAudit({
      system: requestPayload.system,
      user: requestPayload.user,
      ref: `PROMPT-TEST-${Date.now()}`,
      transcript,
      segments,
      parameters: params2.map((p) => ({
        code: p.code,
        name: p.name,
        category: p.category,
        maxScore: p.maxScore,
        criticalViolation: p.criticalViolation,
        mandatory: p.mandatory,
        evaluationType: p.evaluationType,
      })),
    });

    const sanitized = sanitizeAiOutput(result.output, transcript, params2);
    const scored = sanitized.output.parameter_results.map((r) => {
      const config = params2.find((p) => p.code === r.parameter_id);
      return {
        parameterCode: r.parameter_id,
        parameterName: r.parameter_name,
        category: config?.category || "General",
        status: r.status,
        earnedScore: r.earned_score,
        maxScore: r.max_score,
        weight: config?.weight ?? 1,
        weightedEarned: (r.earned_score / Math.max(1, r.max_score)) * (config?.weight ?? 1) * 100,
        isCritical: config?.criticalViolation ?? false,
        mandatory: config?.mandatory ?? false,
        needsReview: r.needs_review,
        confidence: r.confidence,
      };
    });
    const score = computeScore(scored, client?.passingScore ?? 80, client?.scoreBands as never || DEFAULT_BANDS);

    return jsonOk({
      prompt: { id: prompt.id, name: prompt.name, version: prompt.version },
      compiledPrompt: compiled,
      variables: ["{{client_name}}", "{{campaign_name}}", "{{transcript}}", "{{segments}}", "{{audio_metrics}}", "{{vad}}", "{{audit_parameters}}", "{{call_metadata}}", "{{language}}"],
      ...(user.role === "SUPER_ADMIN" ? { model: result.model, tokenUsage: result.tokenUsage } : {}),
      simulated: result.simulated,
      latencyMs: result.latencyMs,
      piiRedactions: redacted.redactions,
      sampleTranscript: isSimulatedSample ? transcript : undefined,
      output: user.role === "SUPER_ADMIN" ? sanitized.output : {
        ...sanitized.output,
        audit_warnings: sanitized.output.audit_warnings?.map((warning) => processingMessage(warning) ?? ""),
      },
      warnings: sanitized.warnings,
      score: {
        final: score.score,
        coverage: score.coverage,
        band: score.band,
        passed: score.passed,
        needsReview: score.needsReview,
        criticalFailed: score.criticalFailed,
      },
    });
  } catch (error) {
    if (error instanceof GeminiError) return jsonError("The audit test could not be completed. Try again later.", 502);
    return handleApiError(error);
  }
}
