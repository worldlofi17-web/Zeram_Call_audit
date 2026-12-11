import { randomUUID } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { markCoachingSourceChanged } from "@/lib/coaching";
import {
  alerts,
  auditParameterResults,
  auditParameters,
  audits,
  callCostLedger,
  calls,
  campaigns,
  clients,
  jobAttempts,
  processingJobs,
  promptTemplates,
  systemSettings,
  transcriptions,
  violations,
  type ProcessingJob,
} from "@/db/schema";
import {
  buildAuditRequest,
  compilePrompt,
  computeScore,
  DEFAULT_BANDS,
  evidenceIsSupported,
  redactPii,
  runQualityGate,
  sanitizeAiOutput,
  type AudioMetrics,
  type ScoreBands,
  type TranscriptSegment,
} from "@/lib/audit-engine";
import {
  evaluateAuditEligibility,
  INSUFFICIENT_CONVERSATION,
  resolveAuditEligibility,
  type AuditEligibilityConfig,
  type AuditEligibilityResult,
} from "@/lib/eligibility";
import { requestTranscription } from "@/lib/ai/stt";
import { runGeminiAudit } from "@/lib/ai/gemini";
import {
  createSimpleAlert,
  dispatchNotifications,
  emitCallEvent,
  evaluateAndCreateAlerts,
} from "@/lib/notifications";
import { runtimeConfig } from "@/lib/config";
import { debitClientWallet, insufficientFundsMessage } from "@/lib/billing";

export class PermanentJobError extends Error {}

const LEASE_SECONDS = 300;

export type WorkerSettings = {
  paused: boolean;
  concurrency: number;
  maxRetries: number;
  leaseSeconds: number;
};

export async function getWorkerSettings(): Promise<WorkerSettings> {
  const rows = await db.select().from(systemSettings).where(eq(systemSettings.key, "worker")).limit(1);
  const value = (rows[0]?.value || {}) as Partial<WorkerSettings>;
  return {
    paused: Boolean(value.paused),
    concurrency: Math.max(1, Number(value.concurrency ?? 2)),
    maxRetries: Math.max(1, Number(value.maxRetries ?? runtimeConfig.worker.maxRetries)),
    leaseSeconds: Math.max(60, Number(value.leaseSeconds ?? LEASE_SECONDS)),
  };
}

export async function enqueueJob(input: {
  callId: string;
  clientId: string;
  stage: "fetch" | "transcribe" | "audit" | "notify" | "webhook";
  priority?: number;
  payload?: Record<string, unknown>;
}) {
  const existing = await db
    .select({ id: processingJobs.id })
    .from(processingJobs)
    .where(
      and(
        eq(processingJobs.callId, input.callId),
        eq(processingJobs.stage, input.stage),
        inArray(processingJobs.status, ["pending", "running"]),
      ),
    )
    .limit(1);
  if (existing.length) return existing[0].id;
  const settings = await getWorkerSettings();
  const jobId = randomUUID();
  await db.insert(processingJobs).values({
    id: jobId,
    callId: input.callId,
    clientId: input.clientId,
    stage: input.stage,
    priority: input.priority ?? 5,
    maxAttempts: settings.maxRetries,
    payload: input.payload ?? {},
  });
  return jobId;
}

async function setCallStatus(callId: string, status: string, extra: Record<string, unknown> = {}) {
  await db
    .update(calls)
    .set({ status: status as never, updatedAt: new Date(), ...extra })
    .where(eq(calls.id, callId));
}

export async function markCallNotAuditable(input: {
  call: { id: string; clientId: string; ref: string };
  client?: { passingScore?: number | null } | null;
  campaign?: { passingScore?: number | null } | null;
  eligibility: AuditEligibilityResult;
  config: AuditEligibilityConfig;
  stage: "transcribe" | "audit";
}) {
  const auditId = randomUUID();
  const passingScore = input.campaign?.passingScore ?? input.client?.passingScore ?? null;
  const detail = input.eligibility.detail || "The recording does not contain enough conversation to audit.";
  const summary = `Call not audited because it does not contain enough conversation to evaluate. ${detail}`;
  await db.insert(audits).values({
    id: auditId,
    callId: input.call.id,
    clientId: input.call.clientId,
    status: "NOT_AUDITABLE",
    model: "eligibility-gate",
    isSimulated: false,
    rawOutput: { eligibility: input.eligibility } as unknown as Record<string, unknown>,
    summary,
    score: null,
    coverage: null,
    band: null,
    passingScore,
    needsHumanReview: false,
    configSnapshot: {
      stage: input.stage,
      gate: "pre_gemini",
      eligibility: input.eligibility,
      thresholds: input.config,
    },
    tokenUsage: { prompt: 0, candidates: 0, total: 0, skipped: 1, avoidedRequests: 1 },
    strengths: [],
    improvements: [],
    coaching: [],
    complianceRisks: [],
    warnings: [INSUFFICIENT_CONVERSATION, detail],
  });
  await setCallStatus(input.call.id, "NOT_AUDITABLE", {
    latestAuditId: auditId,
    score: null,
    band: null,
    passingScore,
    criticalViolations: 0,
    needsReview: false,
    failureReason: null,
    auditReason: INSUFFICIENT_CONVERSATION,
  });
  if (!input.config.saveTranscriptionForSkipped) {
    await db.delete(transcriptions).where(eq(transcriptions.callId, input.call.id));
  }
  return { auditId, reason: INSUFFICIENT_CONVERSATION, detail };
}

async function notifyProcessingFailure(callId: string, stage: string, error: string) {
  const row = (
    await db
      .select({ call: calls, clientName: clients.name, clientId: calls.clientId })
      .from(calls)
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .where(eq(calls.id, callId))
      .limit(1)
  )[0];
  if (!row) return;
  await createSimpleAlert({
    clientId: row.call.clientId,
    callId,
    type: "PROCESSING_FAILURE",
    severity: "HIGH",
    subject: `[PROCESSING FAILURE] AuditPulse AI - Call ${row.call.ref}`,
    message: `Client: ${row.clientName}\nCall: ${row.call.ref}\nStage: ${stage}\nReason: ${error}\n\nOpen: ${process.env.APP_URL || "http://localhost:3000"}/calls/${callId}`,
    dedupe: `processing-failure:${stage}:${error.slice(0, 48)}`,
  });
}

async function handleTranscribe(job: ProcessingJob, worker: string) {
  if (!job.callId) throw new PermanentJobError("Job has no call reference");
  const call = (await db.select().from(calls).where(eq(calls.id, job.callId)).limit(1))[0];
  if (!call) throw new PermanentJobError("Call record no longer exists");
  await setCallStatus(call.id, "TRANSCRIBING");

  const { raw, simulated, provider, model } = await requestTranscription(call.recordingUrl, call.language, {
    ref: call.ref,
    durationSeconds: call.durationSeconds,
    agentName: call.agentName,
    language: call.language,
  });

  const metrics = raw.audio_metrics || {};
  const segments = raw.segments || [];
  const gate = runQualityGate({
    transcript: raw.transcript || "",
    segments,
    metrics,
    vad: raw.vad,
    durationSeconds: call.durationSeconds,
  });

  const values = {
    callId: call.id,
    sttCallId: raw.call_id || null,
    language: raw.language || call.language,
    transcript: raw.transcript || "",
    segments,
    vad: (raw.vad || {}) as Record<string, unknown>,
    audioMetrics: metrics as Record<string, unknown>,
    rawResponse: raw as unknown as Record<string, unknown>,
    wordCount: metrics.word_count ?? (raw.transcript || "").split(/\s+/).filter(Boolean).length,
    wordsPerMinute: metrics.words_per_minute ?? null,
    durationSeconds: metrics.duration_seconds ?? call.durationSeconds ?? null,
    speechPercentage: metrics.speech_percentage ?? null,
    qualityStatus: gate.reliable ? ("RELIABLE" as const) : ("REVIEW_REQUIRED" as const),
    qualityFlags: gate.flags,
    model,
    isSimulated: simulated,
    provider,
  };

  await db
    .insert(transcriptions)
    .values(values)
    .onConflictDoUpdate({ target: transcriptions.callId, set: values });

  const client = (await db.select().from(clients).where(eq(clients.id, call.clientId)).limit(1))[0];
  const campaign = call.campaignId ? (await db.select().from(campaigns).where(eq(campaigns.id, call.campaignId)).limit(1))[0] : null;
  const eligibilityConfig = resolveAuditEligibility(client, campaign);
  const eligibility = evaluateAuditEligibility({
    transcript: raw.transcript || "",
    metrics: metrics as AudioMetrics,
    segments: segments as TranscriptSegment[],
    durationSeconds: call.durationSeconds,
    config: eligibilityConfig,
  });

  if ((raw.transcript || "").trim() && !eligibility.eligible && eligibilityConfig.skipGeminiForIneligible) {
    const skipped = await markCallNotAuditable({
      call,
      client,
      campaign,
      eligibility,
      config: eligibilityConfig,
      stage: "transcribe",
    });
    return `Transcription saved; call ${call.ref} marked NOT_AUDITABLE (${skipped.reason}, worker ${worker})`;
  }

  await setCallStatus(call.id, gate.reliable ? "TRANSCRIPTION_COMPLETED" : "TRANSCRIPTION_REVIEW_REQUIRED", {
    sttCallId: raw.call_id || null,
    durationSeconds: metrics.duration_seconds ? Math.round(metrics.duration_seconds) : call.durationSeconds,
    failureReason: gate.reliable ? null : gate.flags.map((f) => f.code).join(", "),
    needsReview: !gate.reliable,
    auditReason: null,
  });

  if (gate.reliable) {
    await enqueueJob({ callId: call.id, clientId: call.clientId, stage: "audit", priority: 4 });
  } else {
    await createSimpleAlert({
      clientId: call.clientId,
      callId: call.id,
      type: "TRANSCRIPTION_FAILURE",
      severity: "HIGH",
      subject: `[TRANSCRIPTION REVIEW REQUIRED] AuditPulse AI - Call ${call.ref}`,
      message: `The transcription for call ${call.ref} failed the quality gate and was NOT sent for AI auditing.\nFlags: ${gate.flags
        .map((f) => f.code)
        .join(", ")}\nA reviewer must retranscribe or review manually.\n\nOpen: ${process.env.APP_URL || "http://localhost:3000"}/calls/${call.id}`,
      dedupe: "transcription-quality-gate",
    });
  }
  return `Transcription ${gate.reliable ? "passed" : "failed"} quality gate (${gate.flags.length} flags, worker ${worker})`;
}

async function handleAudit(job: ProcessingJob) {
  if (!job.callId) throw new PermanentJobError("Job has no call reference");
  const call = (await db.select().from(calls).where(eq(calls.id, job.callId)).limit(1))[0];
  if (!call) throw new PermanentJobError("Call record no longer exists");
  const transcription = (await db.select().from(transcriptions).where(eq(transcriptions.callId, call.id)).limit(1))[0];
  if (!transcription) throw new PermanentJobError("No transcription available for auditing");
  if (transcription.qualityStatus !== "RELIABLE")
    throw new PermanentJobError("Transcription is flagged as unreliable. Manual review is required before auditing.");
  if (!transcription.transcript.trim()) throw new PermanentJobError("Transcription is empty");

  const client = (await db.select().from(clients).where(eq(clients.id, call.clientId)).limit(1))[0];
  const campaign = call.campaignId ? (await db.select().from(campaigns).where(eq(campaigns.id, call.campaignId)).limit(1))[0] : null;
  const eligibilityConfig = resolveAuditEligibility(client, campaign);
  const eligibility = evaluateAuditEligibility({
    transcript: transcription.transcript,
    metrics: (transcription.audioMetrics || {}) as AudioMetrics,
    segments: (transcription.segments || []) as TranscriptSegment[],
    durationSeconds: transcription.durationSeconds ?? call.durationSeconds,
    config: eligibilityConfig,
  });
  if (!eligibility.eligible && eligibilityConfig.skipGeminiForIneligible) {
    const skipped = await markCallNotAuditable({
      call,
      client,
      campaign,
      eligibility,
      config: eligibilityConfig,
      stage: "audit",
    });
    return `Call ${call.ref} marked NOT_AUDITABLE before Gemini (${skipped.reason})`;
  }

  const params = await db
    .select()
    .from(auditParameters)
    .where(and(eq(auditParameters.clientId, call.clientId), eq(auditParameters.active, true)))
    .orderBy(auditParameters.displayOrder);
  if (!params.length) throw new PermanentJobError("No active audit parameters configured for this client");

  const prompts = await db
    .select()
    .from(promptTemplates)
    .where(and(eq(promptTemplates.clientId, call.clientId), eq(promptTemplates.active, true)));
  const prompt = prompts.find((p) => p.campaignId && p.campaignId === call.campaignId) || prompts.find((p) => !p.campaignId) || prompts[0];
  if (!prompt) throw new PermanentJobError("No active audit prompt configured for this client");

  const costPerAudit = Number(client?.costPerSuccessfulAudit || 0);
  const balance = Number(client?.balanceAmount || 0);
  if (costPerAudit > 0 && balance + 0.0001 < costPerAudit) {
    const reason = insufficientFundsMessage(balance, costPerAudit, client?.currency || "INR");
    await setCallStatus(call.id, "AUDIT_REVIEW_REQUIRED", { needsReview: true, failureReason: reason });
    await createSimpleAlert({
      clientId: call.clientId,
      callId: call.id,
      type: "INSUFFICIENT_BALANCE",
      severity: "HIGH",
      subject: `Insufficient balance: ${call.ref}`,
      message: reason,
    }).catch(() => null);
    throw new PermanentJobError("Insufficient client balance for audit");
  }
  await setCallStatus(call.id, "AUDITING");

  const contact = { text: transcription.transcript, redactions: 0 };
  let redactions = 0;
  if (runtimeConfig.piiRedaction) {
    const redacted = redactPii(transcription.transcript);
    contact.text = redacted.text;
    redactions = redacted.redactions;
  }
  const segments = (transcription.segments as never[]) || [];
  const metrics = (transcription.audioMetrics || {}) as Record<string, unknown>;

  const compiled = compilePrompt(prompt, {
    client_name: client?.name || "",
    campaign_name: campaign?.name || "General",
    language: transcription.language || call.language,
    transcript: contact.text,
    segments: JSON.stringify(segments).slice(0, 20000),
    audio_metrics: JSON.stringify(metrics),
    vad: JSON.stringify(transcription.vad || {}),
    audit_parameters: JSON.stringify(params.map((p) => ({ id: p.code, name: p.name, instruction: p.instructions }))),
    call_metadata: JSON.stringify({
      call_ref: call.ref,
      agent_name: call.agentName,
      campaign: campaign?.name,
      disposition: call.disposition,
      call_date: call.callDate?.toISOString() || null,
    }),
  });

  const request = buildAuditRequest({
    compiledPrompt: compiled,
    transcript: contact.text,
    segments: segments as never,
    audioMetrics: metrics as never,
    vad: (transcription.vad || {}) as Record<string, unknown>,
    parameters: params,
    language: transcription.language,
  });

  const result = await runGeminiAudit({
    system: request.system,
    user: request.user,
    ref: call.ref,
    transcript: transcription.transcript,
    segments: segments as never,
    parameters: params.map((p) => ({
      code: p.code,
      name: p.name,
      category: p.category,
      maxScore: p.maxScore,
      criticalViolation: p.criticalViolation,
      mandatory: p.mandatory,
      evaluationType: p.evaluationType,
    })),
  });

  const sanitized = sanitizeAiOutput(result.output, transcription.transcript, params);
  const paramByCode = new Map(params.map((p) => [p.code, p]));
  const scored = sanitized.output.parameter_results.map((r) => {
    const config = paramByCode.get(r.parameter_id);
    const weight = config?.weight ?? 1;
    return {
      parameterCode: r.parameter_id,
      parameterName: r.parameter_name,
      category: config?.category || "General",
      status: r.status,
      earnedScore: r.earned_score,
      maxScore: r.max_score,
      weight,
      weightedEarned: (r.earned_score / Math.max(1, r.max_score)) * weight * 100,
      isCritical: config?.criticalViolation ?? false,
      mandatory: config?.mandatory ?? false,
      needsReview: r.needs_review,
      confidence: r.confidence,
    };
  });

  const bands = (client?.scoreBands as ScoreBands) || DEFAULT_BANDS;
  const passingScore = campaign?.passingScore ?? client?.passingScore ?? 80;
  const scoreResult = computeScore(scored, passingScore, bands, eligibilityConfig.minAuditCoveragePercent);

  const auditId = randomUUID();
  await db
    .insert(audits)
    .values({
      id: auditId,
      callId: call.id,
      clientId: call.clientId,
      promptId: prompt.id,
      promptVersion: prompt.version,
      model: result.model,
      isSimulated: result.simulated,
      rawOutput: result.output as unknown as Record<string, unknown>,
      summary: sanitized.output.call_summary,
      customerIntent: sanitized.output.customer_intent,
      callOutcome: sanitized.output.call_outcome,
      customerSentiment: sanitized.output.customer_sentiment,
      agentSentiment: sanitized.output.agent_sentiment,
      score: scoreResult.score,
      coverage: scoreResult.coverage,
      band: scoreResult.score === null ? null : scoreResult.band,
      passingScore,
      status: scoreResult.needsReview || sanitized.output.needs_human_review ? "REVIEW_REQUIRED" : "COMPLETED",
      needsHumanReview: scoreResult.needsReview || Boolean(sanitized.output.needs_human_review),
      configSnapshot: {
        parameters: params.map((p) => ({
          code: p.code,
          name: p.name,
          maxScore: p.maxScore,
          weight: p.weight,
          critical: p.criticalViolation,
          mandatory: p.mandatory,
          status: p.active,
        })),
        prompt: { id: prompt.id, version: prompt.version },
        passingScore,
        bands,
        eligibility: {
          thresholds: eligibilityConfig,
          checks: eligibility.checks,
          audioDurationSeconds: eligibility.audioDurationSeconds,
          speechDurationSeconds: eligibility.speechDurationSeconds,
          transcriptWords: eligibility.transcriptWords,
        },
        scoring: {
          rawScore: scoreResult.rawScore,
          coverage: scoreResult.coverage,
          coverageSufficient: scoreResult.coverageSufficient,
          minCoverage: scoreResult.minCoverage,
          finalized: scoreResult.finalized,
        },
        piiRedactions: redactions,
        model: result.model,
        simulated: result.simulated,
      },
      tokenUsage: result.tokenUsage,
      strengths: sanitized.output.strengths || [],
      improvements: sanitized.output.improvement_areas || [],
      coaching: sanitized.output.coaching_suggestions || [],
      complianceRisks: sanitized.output.compliance_risks || [],
      warnings: [...(sanitized.output.audit_warnings || []), ...sanitized.warnings],
    });

  await db.delete(auditParameterResults).where(eq(auditParameterResults.callId, call.id));
  await db.delete(violations).where(and(eq(violations.callId, call.id), eq(violations.source, "AI")));

  await db.insert(auditParameterResults).values(
    scored.map((p, idx) => ({
      auditId,
      callId: call.id,
      parameterId: paramByCode.get(p.parameterCode)?.id ?? null,
      parameterCode: p.parameterCode,
      parameterName: p.parameterName,
      category: p.category,
      status: p.status,
      earnedScore: p.earnedScore,
      maxScore: p.maxScore,
      weight: p.weight,
      weightedEarned: p.weightedEarned,
      reason: sanitized.output.parameter_results[idx]?.reason || "",
      evidence: sanitized.output.parameter_results[idx]?.evidence || [],
      confidence: p.confidence,
      needsReview: p.needsReview,
      isCritical: p.isCritical,
      source: "AI" as const,
    })),
  );

  if (sanitized.output.violations.length) {
    await db.insert(violations).values(
      sanitized.output.violations.map((v) => ({
        clientId: call.clientId,
        callId: call.id,
        auditId,
        parameterId: paramByCode.get(v.parameter_id || "")?.id ?? null,
        parameterName: v.parameter_id || v.type,
        type: v.type,
        severity: v.severity.toUpperCase() as "CRITICAL" | "HIGH" | "MEDIUM" | "LOW",
        description: v.description,
        evidence: evidenceIsSupported(v.evidence || "", transcription.transcript) ? v.evidence : null,
        startSeconds: v.start_seconds ?? null,
        endSeconds: v.end_seconds ?? null,
        speaker: v.speaker || "unknown",
        attributionConfidence: v.speaker_attribution_confidence === "high" ? 0.9 : v.speaker_attribution_confidence === "medium" ? 0.6 : 0.3,
        needsReview: v.needs_review,
        source: "AI" as const,
      })),
    );
  }

  const criticalCount = sanitized.output.violations.filter((v) => v.severity === "critical").length;
  const reviewRequired = scoreResult.needsReview || Boolean(sanitized.output.needs_human_review);
  let actualFinalStatus = reviewRequired ? "AUDIT_REVIEW_REQUIRED" : "COMPLETED";
  let actualFailureReason: string | null = null;
  let actualNeedsReview = reviewRequired;
  let chargedAmount: number | null = null;
  {
    const freshClient = (await db.select().from(clients).where(eq(clients.id, call.clientId)).limit(1))[0];
    const cost = Number(freshClient?.costPerSuccessfulAudit || 0);
    if (cost > 0) {
      const existingLedger = (await db.select({ id: callCostLedger.id }).from(callCostLedger).where(eq(callCostLedger.callId, call.id)).limit(1))[0];
      if (!existingLedger) {
        const debit = await debitClientWallet({
          clientId: call.clientId,
          amount: cost,
          callId: call.id,
          auditId,
          reason: `Audit processing charge: ${call.ref}`,
          metadata: { callRef: call.ref },
        });
        if (!debit.ok) {
          actualFinalStatus = "AUDIT_REVIEW_REQUIRED";
          actualNeedsReview = true;
          actualFailureReason = debit.reason;
          await createSimpleAlert({ clientId: call.clientId, callId: call.id, auditId, type: "INSUFFICIENT_BALANCE", severity: "HIGH", subject: `Insufficient balance: ${call.ref}`, message: actualFailureReason }).catch(() => null);
        } else {
          chargedAmount = cost;
          if (debit.balanceAfter + 0.0001 < cost) {
            await createSimpleAlert({
              clientId: call.clientId,
              callId: call.id,
              type: "LOW_BALANCE",
              severity: "HIGH",
              subject: `Low wallet balance: ${client?.name || "Client"}`,
              message: insufficientFundsMessage(debit.balanceAfter, cost, freshClient?.currency || "INR"),
              dedupeKey: `LOW_BALANCE:${call.clientId}:${new Date().toISOString().slice(0, 10)}`,
            }).catch(() => null);
          }
        }
      } else chargedAmount = cost;
    }
  }

  await db.transaction(async (tx) => {
    await tx.update(calls).set({
      status: actualFinalStatus as "COMPLETED" | "AUDIT_REVIEW_REQUIRED" | "FAILED",
      updatedAt: new Date(),
      latestAuditId: auditId,
      score: scoreResult.score,
      band: scoreResult.score === null ? null : scoreResult.band,
      passingScore,
      criticalViolations: criticalCount,
      needsReview: actualNeedsReview,
      failureReason: actualFailureReason,
      auditReason: null,
      processingMs: result.latencyMs,
      costAmount: chargedAmount !== null ? chargedAmount.toFixed(2) : call.costAmount,
    }).where(eq(calls.id, call.id));
    if (actualFinalStatus === "COMPLETED") {
      await markCoachingSourceChanged(tx, null, { clientId: call.clientId, callId: call.id, auditId, score: scoreResult.score });
    }
  });

  await evaluateAndCreateAlerts({
    clientId: call.clientId,
    clientName: client?.name || "Client",
    campaignName: campaign?.name || "General",
    callId: call.id,
    callRef: call.ref,
    agentName: call.agentName || "Unknown agent",
    callDate: call.callDate?.toISOString().slice(0, 10) || "unknown",
    score: scoreResult.score,
    results: scored.map((p) => ({
      parameterCode: p.parameterCode,
      parameterName: p.parameterName,
      status: p.status,
      isCritical: p.isCritical,
      needsReview: p.needsReview,
    })),
    violations: sanitized.output.violations.map((v) => ({
      type: v.type,
      severity: v.severity.toUpperCase() as "CRITICAL" | "HIGH" | "MEDIUM" | "LOW",
      description: v.description,
      evidence: v.evidence,
      startSeconds: v.start_seconds ?? null,
      needsReview: v.needs_review,
      speaker: v.speaker || "unknown",
    })),
    parameters: params,
    nonSpeechPct: Number(metrics.non_speech_percentage ?? 0),
    defaultRecipients: client?.criticalAlertRecipients || [],
    defaultCc: client?.ccRecipients || [],
  });

  if (actualFinalStatus === "COMPLETED") await emitCallEvent(call.id, "call.completed");
    return `Audited with ${result.model}: score ${scoreResult.score ?? "n/a"} (coverage ${scoreResult.coverage}%)`;
}

async function recoverStaleJobs(clientId: string | null) {
  const clientFilter = clientId ? sql`AND client_id = ${clientId}` : sql``;
  const result = await db.execute(sql`
    UPDATE processing_jobs
    SET status = 'pending', locked_by = NULL, lease_until = NULL, available_at = now(),
        last_error = COALESCE(last_error, 'Lease expired - job recovered after worker restart')
    WHERE status = 'running' AND lease_until IS NOT NULL AND lease_until < now() ${clientFilter}
  `);
  const recovered = result.count;
  return { recovered };
}

export async function nextWorkerDelay(): Promise<number | null> {
  const [row] = await db.execute(sql`
    SELECT CEIL(EXTRACT(EPOCH FROM (MIN(CASE
      WHEN status = 'pending' THEN available_at
      WHEN status = 'running' THEN lease_until
    END) - now())))::integer AS delay
    FROM processing_jobs
    WHERE status IN ('pending', 'running')
  `);
  return row?.delay == null ? null : Math.max(0, Number(row.delay));
}

export async function runWorker(limit = 5, worker = `worker-${process.pid}`, clientId: string | null = null, minimumLeaseSeconds = 0) {
  const settings = await getWorkerSettings();
  if (settings.paused) {
    return { paused: true, claimed: 0, succeeded: 0, failed: 0, recovered: 0, messages: [] as string[] };
  }
  const leaseSeconds = Math.max(settings.leaseSeconds, minimumLeaseSeconds);
  const stale = await recoverStaleJobs(clientId);
  const claimLimit = Math.min(limit, settings.concurrency * 2, 20);
  const claimToken = `${worker}-${randomUUID()}`;
  const clientFilter = clientId ? sql`AND client_id = ${clientId}` : sql``;
  await db.execute(sql`
    UPDATE processing_jobs
    SET status = 'running', locked_by = ${claimToken},
        lease_until = now() + ${leaseSeconds} * interval '1 second',
        started_at = COALESCE(started_at, now()), attempts = attempts + 1, updated_at = now()
    WHERE id IN (
      SELECT id FROM (
        SELECT id FROM processing_jobs
        WHERE status = 'pending' AND available_at <= now() ${clientFilter}
        ORDER BY priority ASC, created_at ASC
        LIMIT ${claimLimit}
        FOR UPDATE SKIP LOCKED
      ) AS claimable
    )
  `);
  const claimedRows = await db.execute(sql`
    SELECT id, call_id AS "callId", client_id AS "clientId", stage, status, priority, attempts,
           max_attempts AS "maxAttempts", payload, last_error AS "lastError", duration_ms AS "durationMs",
           available_at AS "availableAt", lease_until AS "leaseUntil", locked_by AS "lockedBy",
           started_at AS "startedAt", completed_at AS "completedAt", created_at AS "createdAt", updated_at AS "updatedAt"
    FROM processing_jobs
    WHERE locked_by = ${claimToken} ${clientFilter}
  `);
  const jobs = claimedRows as unknown as ProcessingJob[];

  let succeeded = 0;
  let failed = 0;
  const messages: string[] = [];

  for (const job of jobs) {
    const started = Date.now();
    try {
      let message = "Done";
      if (job.stage === "transcribe") message = await handleTranscribe(job, worker);
      else if (job.stage === "audit") message = await handleAudit(job);
      else if (job.stage === "fetch") {
        if (job.callId) {
          await setCallStatus(job.callId, "QUEUED");
          await enqueueJob({ callId: job.callId, clientId: job.clientId!, stage: "transcribe", priority: 3 });
        }
        message = "Metadata validated and queued for transcription";
      } else message = `Stage ${job.stage} handled`;

      const duration = Date.now() - started;
      await db
        .update(processingJobs)
        .set({ status: "completed", completedAt: new Date(), leaseUntil: null, durationMs: duration, lastError: null, updatedAt: new Date() })
        .where(eq(processingJobs.id, job.id));
      await db.insert(jobAttempts).values({ jobId: job.id, attempt: job.attempts, stage: job.stage, worker, status: "SUCCEEDED", durationMs: duration });
      if (job.callId) {
        const pending = await db
          .select({ id: processingJobs.id })
          .from(processingJobs)
          .where(and(eq(processingJobs.callId, job.callId), inArray(processingJobs.status, ["pending", "running"])))
          .limit(1);
        if (!pending.length) {
          const current = (await db.select({ status: calls.status }).from(calls).where(eq(calls.id, job.callId)).limit(1))[0];
          if (current && ["TRANSCRIPTION_COMPLETED", "QUEUED", "VALIDATING", "UPLOADED"].includes(current.status)) {
            await setCallStatus(job.callId, "COMPLETED");
          }
        }
      }
      succeeded += 1;
      messages.push(`${job.stage}: ${message}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      const duration = Date.now() - started;
      const permanent =
        error instanceof PermanentJobError ||
        (error instanceof Error && (error as Error & { permanent?: boolean }).permanent === true);
      const willRetry = !permanent && job.attempts < job.maxAttempts;
      await db
        .update(processingJobs)
        .set({
          status: willRetry ? "pending" : "failed",
          leaseUntil: null,
          lockedBy: null,
          lastError: message,
          durationMs: duration,
          availableAt: new Date(Date.now() + Math.min(300, 15 * job.attempts * job.attempts) * 1000),
          completedAt: willRetry ? null : new Date(),
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, job.id));
      await db.insert(jobAttempts).values({
        jobId: job.id,
        attempt: job.attempts,
        stage: job.stage,
        worker,
        status: "FAILED",
        error: message,
        durationMs: duration,
      });
      if (job.callId) {
        if (!willRetry) {
          await setCallStatus(job.callId, "FAILED", {
            needsReview: true,
            failureReason: message.slice(0, 500),

          });
          await notifyProcessingFailure(job.callId, job.stage, message);
          await emitCallEvent(job.callId, "call.failed");
        } else {
          await setCallStatus(job.callId, job.stage === "audit" ? "AUDIT_QUEUED" : "QUEUED", { failureReason: message.slice(0, 500) });
        }
      }
      failed += 1;
      messages.push(`${job.stage} failed: ${message}${willRetry ? " (scheduled retry)" : ""}`);
    }
  }

  const notifications = await dispatchNotifications(25, clientId);
  return {
    paused: false,
    claimed: jobs.length,
    succeeded,
    failed,
    recovered: stale.recovered,
    notifications,
    messages,
  };
}

export async function queueStats(clientId: string | null) {
  const where = clientId ? sql`WHERE client_id = ${clientId}` : sql``;
  const counts = await db.execute(sql`
    SELECT status, stage, CAST(COUNT(*) AS integer) AS count
    FROM processing_jobs ${where}
    GROUP BY status, stage
  `);
  const rows = counts as unknown as { status: string; stage: string; count: number }[];
  const summary = { pending: 0, running: 0, completed: 0, failed: 0, cancelled: 0, total: 0 };
  for (const r of rows) {
    if (r.status in summary) summary[r.status as keyof typeof summary] += Number(r.count);
    summary.total += Number(r.count);
  }
  const avg = await db.execute(sql`
    SELECT CAST(AVG(duration_ms) AS integer) AS avg_ms, MAX(updated_at) AS last_updated FROM processing_jobs ${where}
  `);
  const avgRow = avg[0] as { avg_ms: number | null; last_updated: Date | string | null } | undefined;
  const settings = await getWorkerSettings();
  const byStage = rows.reduce<Record<string, number>>((acc, r) => {
    acc[r.stage] = (acc[r.stage] || 0) + Number(r.count);
    return acc;
  }, {});
  return {
    ...summary,
    avgDurationMs: avgRow?.avg_ms ?? null,
    lastUpdated: avgRow?.last_updated ?? null,
    byStage,
    paused: settings.paused,
    concurrency: settings.concurrency,
    maxRetries: settings.maxRetries,
  };
}

export async function retryJobs(ids: string[], clientId: string | null = null) {
  if (!ids.length) return 0;
  const filters = [inArray(processingJobs.id, ids), ne(processingJobs.status, "running")];
  if (clientId) filters.push(eq(processingJobs.clientId, clientId));
  const targets = await db
    .select({ id: processingJobs.id, callId: processingJobs.callId })
    .from(processingJobs)
    .where(and(...filters));
  if (!targets.length) return 0;
  await db
    .update(processingJobs)
    .set({ status: "pending", attempts: 0, availableAt: new Date(), lastError: null, leaseUntil: null, lockedBy: null, completedAt: null })
    .where(inArray(processingJobs.id, targets.map((t) => t.id)));
  const callIds = targets.map((r) => r.callId).filter((v): v is string => Boolean(v));
  if (callIds.length) {
    await db
      .update(calls)
      .set({ status: "QUEUED", failureReason: null, needsReview: false, updatedAt: new Date() })
      .where(and(inArray(calls.id, callIds), inArray(calls.status, ["FAILED", "TRANSCRIPTION_REVIEW_REQUIRED", "AUDIT_REVIEW_REQUIRED"])));
  }
  return targets.length;
}

export async function retryFailedJobs(clientId: string | null) {
  const where = clientId
    ? and(eq(processingJobs.status, "failed"), eq(processingJobs.clientId, clientId))
    : eq(processingJobs.status, "failed");
  const rows = await db.select({ id: processingJobs.id }).from(processingJobs).where(where);
  return retryJobs(rows.map((r) => r.id), clientId);
}

export async function cancelJobs(ids: string[], clientId: string | null = null) {
  if (!ids.length) return 0;
  const filters = [inArray(processingJobs.id, ids)];
  if (clientId) filters.push(eq(processingJobs.clientId, clientId));
  const targets = await db
    .select({ id: processingJobs.id, callId: processingJobs.callId })
    .from(processingJobs)
    .where(and(...filters));
  if (!targets.length) return 0;
  await db
    .update(processingJobs)
    .set({ status: "cancelled", completedAt: new Date(), leaseUntil: null, lockedBy: null })
    .where(inArray(processingJobs.id, targets.map((t) => t.id)));
  const callIds = targets.map((r) => r.callId).filter((v): v is string => Boolean(v));
  if (callIds.length) {
    await db.update(calls).set({ status: "CANCELLED", updatedAt: new Date() }).where(inArray(calls.id, callIds));
  }
  return targets.length;
}

export async function setQueuePaused(paused: boolean, userId?: string) {
  const settings = await getWorkerSettings();
  await db
    .insert(systemSettings)
    .values({ key: "worker", value: { ...settings, paused }, updatedBy: userId ?? null })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: { ...settings, paused }, updatedAt: new Date(), updatedBy: userId ?? null } });
  return { ...settings, paused };
}

export async function acknowledgeAlert(alertId: string, userId: string, status: "ACKNOWLEDGED" | "RESOLVED" | "OPEN") {
  await db
    .update(alerts)
    .set({
      status,
      acknowledgedBy: userId,
      acknowledgedAt: new Date(),
      resolvedAt: status === "RESOLVED" ? new Date() : null,
    })
    .where(eq(alerts.id, alertId));
}

