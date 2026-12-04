import "dotenv/config";
import { randomUUID } from "node:crypto";
import {
  computeScore,
  DEFAULT_BANDS,
  runQualityGate,
  sanitizeAiOutput,
  type AiAuditOutput,
  type AudioMetrics,
  type ScoredParam,
  type TranscriptSegment,
} from "../src/lib/audit-engine";
import {
  DEFAULT_AUDIT_ELIGIBILITY,
  evaluateAuditEligibility,
  INSUFFICIENT_CONVERSATION,
  resolveAuditEligibility,
} from "../src/lib/eligibility";
import { simulateTranscription } from "../src/lib/ai/simulator";
import { markCallNotAuditable } from "../src/lib/pipeline";
import { pool } from "../src/db";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function scoredParam(input: Partial<ScoredParam> & Pick<ScoredParam, "parameterCode" | "status">): ScoredParam {
  return {
    parameterName: input.parameterCode,
    category: "Test",
    earnedScore: 0,
    maxScore: 10,
    weight: 1,
    isCritical: false,
    mandatory: false,
    needsReview: false,
    confidence: 0.9,
    weightedEarned: 0,
    ...input,
  };
}

function parameter(code: string, name: string, extra: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    clientId: "test-client",
    code,
    name,
    category: "Test",
    description: null,
    instructions: null,
    positiveExamples: null,
    negativeExamples: null,
    maxScore: 10,
    weight: 1,
    evaluationType: "PASS_FAIL",
    criticalViolation: false,
    mandatory: false,
    alertSeverity: "MEDIUM",
    alertEnabled: false,
    displayOrder: 0,
    active: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  };
}

async function runPureChecks() {
  const shortMetrics: AudioMetrics = {
    duration_seconds: 2,
    speech_duration_seconds: 1.6,
    word_count: 3,
    speech_percentage: 80,
  };
  const shortSegments: TranscriptSegment[] = [
    { start: 0.4, end: 2, speaker: "unknown", text: "Hello, good afternoon.", avg_logprob: -0.2 },
  ];
  const short = evaluateAuditEligibility({
    transcript: "Hello, good afternoon.",
    metrics: shortMetrics,
    segments: shortSegments,
    durationSeconds: 2,
    config: DEFAULT_AUDIT_ELIGIBILITY,
  });
  assert(!short.eligible, "2-second, 3-word call must be ineligible");
  assert(short.reason === INSUFFICIENT_CONVERSATION, "short call must report INSUFFICIENT_CONVERSATION");
  assert(short.checks.filter((check) => !check.passed).length === 3, "all three short-call thresholds must fail");

  const longTranscript = Array.from({ length: 40 }, (_, index) => `word${index}`).join(" ");
  const long = evaluateAuditEligibility({
    transcript: longTranscript,
    metrics: { duration_seconds: 120, speech_duration_seconds: 100, word_count: 40 },
    segments: [{ start: 0, end: 100, speaker: "unknown", text: longTranscript }],
    durationSeconds: 120,
    config: DEFAULT_AUDIT_ELIGIBILITY,
  });
  assert(long.eligible, "long call must be eligible");

  const campaignOverride = resolveAuditEligibility(
    {
      minAudioDurationSeconds: 15,
      minSpeechDurationSeconds: 10,
      minTranscriptWords: 15,
      minAuditCoveragePercent: 70,
      skipGeminiForIneligible: true,
      saveTranscriptionForSkipped: true,
    },
    {
      minAudioDurationSeconds: 45,
      minTranscriptWords: null,
      skipGeminiForIneligible: false,
    },
  );
  assert(campaignOverride.minAudioDurationSeconds === 45, "campaign audio override must win");
  assert(campaignOverride.minTranscriptWords === 15, "null campaign value must fall back to client");
  assert(campaignOverride.skipGeminiForIneligible === false, "campaign boolean override must win");

  const gate = runQualityGate({
    transcript: "Hello, good afternoon.",
    segments: shortSegments,
    metrics: shortMetrics,
    durationSeconds: 2,
  });
  assert(gate.reliable, "short transcript must remain reliable for eligibility routing");
  const tooShort = gate.flags.find((flag) => flag.code === "TOO_SHORT");
  assert(tooShort?.severity === "info", "TOO_SHORT must be informational, not a transcription failure");

  const simulatedShort = simulateTranscription({ ref: "regression-short", durationSeconds: 2 });
  assert(simulatedShort.audio_metrics?.duration_seconds === 2, "simulated short call must keep its duration");
  assert(simulatedShort.audio_metrics?.word_count === 3, "simulated short call must keep its word count");
  assert(simulatedShort.transcript === "Hello, good afternoon.", "simulated short call must keep the short greeting");
  const simulatedShortEligibility = evaluateAuditEligibility({
    transcript: simulatedShort.transcript || "",
    metrics: simulatedShort.audio_metrics,
    segments: simulatedShort.segments,
    durationSeconds: 2,
    config: DEFAULT_AUDIT_ELIGIBILITY,
  });
  assert(!simulatedShortEligibility.eligible, "simulated short call must be ineligible");

  const hindi = "ग्राहक ने बिलिंग विवाद के बारे में बात की और एजेंट ने रिफंड की प्रक्रिया समझाई और पुष्टि की कि राशि तीन दिनों में आ जाएगी।";
  const hindiEligibility = evaluateAuditEligibility({
    transcript: hindi,
    metrics: { duration_seconds: 60, speech_duration_seconds: 45, word_count: hindi.split(/\s+/).length },
    segments: [{ start: 0, end: 45, speaker: "unknown", text: hindi }],
    durationSeconds: 60,
    config: DEFAULT_AUDIT_ELIGIBILITY,
  });
  assert(hindiEligibility.eligible, "Hindi transcript must be counted by whitespace words");
  const kannada = "ನಮಸ್ಕಾರ, ಶುಭ ಮಧ್ಯಾಹ್ನ.";
  const kannadaEligibility = evaluateAuditEligibility({
    transcript: kannada,
    metrics: { duration_seconds: 3, speech_duration_seconds: 2, word_count: 3 },
    segments: [{ start: 0.2, end: 2.4, speaker: "unknown", text: kannada }],
    durationSeconds: 3,
    config: DEFAULT_AUDIT_ELIGIBILITY,
  });
  assert(!kannadaEligibility.eligible, "short Kannada transcript must be ineligible");

  const gatedScore = computeScore(
    [
      scoredParam({ parameterCode: "PASS_OK", status: "PASS", earnedScore: 10 }),
      scoredParam({ parameterCode: "UNKNOWN", status: "UNABLE_TO_EVALUATE" }),
    ],
    80,
    DEFAULT_BANDS,
    { minCoverage: 70 },
  );
  assert(gatedScore.finalized === false, "insufficient coverage must not finalize");
  assert(gatedScore.score === null && gatedScore.passed === null, "insufficient coverage must publish no score or pass/fail");
  assert(gatedScore.coverage === 50 && gatedScore.needsReview, "coverage gap must require review");

  const acceptedScore = computeScore(
    [
      scoredParam({ parameterCode: "PASS_OK", status: "PASS", earnedScore: 10 }),
      scoredParam({ parameterCode: "UNKNOWN", status: "UNABLE_TO_EVALUATE" }),
    ],
    80,
    DEFAULT_BANDS,
    { minCoverage: 50 },
  );
  assert(acceptedScore.finalized && acceptedScore.score === 100, "sufficient coverage must finalize the score");
  assert(acceptedScore.passed === true, "finalized score above threshold must pass");

  const criticalUncertain = computeScore(
    [
      scoredParam({ parameterCode: "PASS_OK", status: "PASS", earnedScore: 10 }),
      scoredParam({ parameterCode: "CRITICAL_UNKNOWN", status: "UNABLE_TO_EVALUATE", isCritical: true }),
    ],
    80,
    DEFAULT_BANDS,
    { minCoverage: 50 },
  );
  assert(criticalUncertain.passed === false, "an uncertain critical parameter must never pass");
  assert(criticalUncertain.needsReview, "an uncertain critical parameter must require review");

  const criticalFail = computeScore(
    [
      scoredParam({ parameterCode: "PASS_OK", status: "PASS", earnedScore: 10 }),
      scoredParam({ parameterCode: "CRITICAL_FAIL", status: "FAIL", earnedScore: 0, isCritical: true }),
    ],
    80,
    DEFAULT_BANDS,
    { minCoverage: 50 },
  );
  assert(criticalFail.passed === false, "a critical failure must auto-fail regardless of score");

  const partialScore = computeScore(
    [
      scoredParam({ parameterCode: "PASS_OK", status: "PASS", earnedScore: 10 }),
      scoredParam({ parameterCode: "PARTIAL_OK", status: "PARTIAL", earnedScore: 5 }),
    ],
    80,
    DEFAULT_BANDS,
    { minCoverage: 70 },
  );
  assert(partialScore.score === 75, "PARTIAL must count as evaluated at its earned score");

  const excludedScore = computeScore(
    [
      scoredParam({ parameterCode: "PASS_OK", status: "PASS", earnedScore: 10 }),
      scoredParam({ parameterCode: "NA", status: "NOT_APPLICABLE" }),
      scoredParam({ parameterCode: "UNKNOWN", status: "UNABLE_TO_EVALUATE" }),
    ],
    80,
    DEFAULT_BANDS,
    { minCoverage: 50 },
  );
  assert(excludedScore.coverage === 50, "NOT_APPLICABLE must leave the denominator and UNABLE must reduce coverage");

  const transcript = "Agent: Thank you for calling. I can help with your refund. ग्राहक ने रिफंड की पुष्टि की।";
  const raw: AiAuditOutput = {
    call_summary: "Test",
    parameter_results: [
      {
        parameter_id: "GREET",
        parameter_name: "Opening Greeting",
        status: "PASS",
        earned_score: 0,
        max_score: 10,
        reason: "Greeting present",
        evidence: [{ quote: "Thank you for calling", start_seconds: 0, end_seconds: 2, speaker: "agent" }],
        confidence: 0.9,
        needs_review: false,
      },
      {
        parameter_id: "FAB",
        parameter_name: "Fabricated Finding",
        status: "PASS",
        earned_score: 10,
        max_score: 10,
        reason: "Claimed without support",
        evidence: [{ quote: "I will cancel your account immediately", start_seconds: 1, end_seconds: 2, speaker: "agent" }],
        confidence: 0.9,
        needs_review: false,
      },
      {
        parameter_id: "NA",
        parameter_name: "Unexplained Not Applicable",
        status: "NOT_APPLICABLE",
        earned_score: 0,
        max_score: 10,
        reason: "",
        evidence: [],
        confidence: 0.9,
        needs_review: false,
      },
      {
        parameter_id: "HINDI",
        parameter_name: "Hindi Evidence",
        status: "PASS",
        earned_score: 10,
        max_score: 10,
        reason: "Verified in Hindi",
        evidence: [{ quote: "ग्राहक ने रिफंड की पुष्टि की", start_seconds: 3, end_seconds: 4, speaker: "customer" }],
        confidence: 0.9,
        needs_review: false,
      },
    ],
    violations: [],
  };
  const sanitized = sanitizeAiOutput(
    raw,
    transcript,
    [
      parameter("GREET", "Opening Greeting"),
      parameter("FAB", "Fabricated Finding"),
      parameter("NA", "Unexplained Not Applicable"),
      parameter("HINDI", "Hindi Evidence"),
    ] as never,
  );
  const sanitizedByCode = new Map(sanitized.output.parameter_results.map((result) => [result.parameter_id, result]));
  assert(sanitizedByCode.get("GREET")?.status === "PASS", "supported PASS must remain PASS");
  assert(sanitizedByCode.get("GREET")?.earned_score === 10, "PASS with zero earned score must receive full credit");
  assert(sanitizedByCode.get("FAB")?.status === "UNABLE_TO_EVALUATE", "unsupported PASS must be downgraded");
  assert(sanitizedByCode.get("NA")?.status === "UNABLE_TO_EVALUATE", "unexplained NOT_APPLICABLE must be rejected");
  assert(sanitizedByCode.get("HINDI")?.status === "PASS", "supported Hindi evidence must remain valid");

  console.log("pure checks passed");
  return { shortMetrics, shortSegments, short };
}

async function runDatabaseCheck(shortCase: Awaited<ReturnType<typeof runPureChecks>>) {
  async function query(statement: string, values: (string | number)[] = []) {
    let index = 0;
    return pool.unsafe<Record<string, unknown>[]>(statement.replace(/\?/g, () => "$" + ++index), values);
  }
  const callId = randomUUID();
  const transcriptionId = randomUUID();
  const ref = `REG-${Date.now().toString(36).toUpperCase()}`;
  let clientId = process.env.TEST_CLIENT_ID || "";

  try {
    if (!clientId) {
      const clientRows = await query("SELECT id FROM clients ORDER BY created_at LIMIT 1");
      clientId = String((clientRows as unknown as { id: string }[])[0]?.id || "");
    }
    assert(clientId, "a client is required for the database regression check");

    const beforeRows = await query(
      "SELECT balance_amount, (SELECT COUNT(*) FROM call_cost_ledger WHERE client_id = ?) AS ledger_count FROM clients WHERE id = ?",
      [clientId, clientId],
    );
    const before = (beforeRows as unknown as { balance_amount: string; ledger_count: number }[])[0];
    assert(before, "client wallet must exist");

    await query(
      "INSERT INTO calls (id, ref, client_id, recording_url, status, source, language, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [callId, ref, clientId, `test://${ref}`, "TRANSCRIPTION_COMPLETED", "UPLOAD", "en", JSON.stringify({ regression: true })],
    );
    await query(
      "INSERT INTO transcriptions (id, call_id, transcript, segments, audio_metrics, word_count, duration_seconds, quality_status, quality_flags, provider) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        transcriptionId,
        callId,
        "Hello, good afternoon.",
        JSON.stringify(shortCase.shortSegments),
        JSON.stringify(shortCase.shortMetrics),
        3,
        2,
        "RELIABLE",
        JSON.stringify([{ code: "TOO_SHORT", message: "short", severity: "info" }]),
        "regression",
      ],
    );

    const config = resolveAuditEligibility({ ...DEFAULT_AUDIT_ELIGIBILITY }, null);
    const result = await markCallNotAuditable({
      call: { id: callId, clientId, ref },
      client: { passingScore: 80 },
      campaign: null,
      eligibility: shortCase.short,
      config,
      stage: "transcribe",
    });

    const auditRows = await query(
      "SELECT status, score, coverage, band, token_usage, model FROM audits WHERE id = ?",
      [result.auditId],
    );
    const audit = (auditRows as unknown as { status: string; score: number | null; coverage: number | null; band: string | null; token_usage: string | Record<string, number>; model: string }[])[0];
    const tokenUsage = typeof audit.token_usage === "string" ? JSON.parse(audit.token_usage) : audit.token_usage;
    assert(audit.status === "NOT_AUDITABLE", "skipped audit must be NOT_AUDITABLE");
    assert(audit.score === null && audit.coverage === null && audit.band === null, "skipped audit must publish no score");
    assert(audit.model === "eligibility-gate", "skipped audit must use the eligibility gate model");
    assert(tokenUsage.total === 0 && tokenUsage.skipped === 1, "skipped audit must record zero Gemini tokens");

    const callRows = await query("SELECT status, audit_reason, latest_audit_id, score FROM calls WHERE id = ?", [callId]);
    const call = (callRows as unknown as { status: string; audit_reason: string | null; latest_audit_id: string; score: number | null }[])[0];
    assert(call.status === "NOT_AUDITABLE", "call must be marked NOT_AUDITABLE");
    assert(call.audit_reason === INSUFFICIENT_CONVERSATION, "call must record the ineligibility reason");
    assert(call.score === null && call.latest_audit_id === result.auditId, "call must point at the skipped audit without a score");

    const transcriptionRows = await query("SELECT COUNT(*) AS count FROM transcriptions WHERE call_id = ?", [callId]);
    assert(Number((transcriptionRows as unknown as { count: number }[])[0]?.count) === 1, "transcription must be saved by default");

    const afterRows = await query(
      "SELECT balance_amount, (SELECT COUNT(*) FROM call_cost_ledger WHERE client_id = ?) AS ledger_count FROM clients WHERE id = ?",
      [clientId, clientId],
    );
    const after = (afterRows as unknown as { balance_amount: string; ledger_count: number }[])[0];
    assert(after.balance_amount === before.balance_amount, "skipped audit must not debit the wallet");
    assert(Number(after.ledger_count) === Number(before.ledger_count), "skipped audit must not create a ledger row");

    const alertRows = await query("SELECT COUNT(*) AS count FROM alerts WHERE call_id = ?", [callId]);
    assert(Number((alertRows as unknown as { count: number }[])[0]?.count) === 0, "skipped audit must not create misconduct alerts");

    await markCallNotAuditable({
      call: { id: callId, clientId, ref },
      client: { passingScore: 80 },
      campaign: null,
      eligibility: shortCase.short,
      config: { ...config, saveTranscriptionForSkipped: false },
      stage: "transcribe",
    });
    const deletedRows = await query("SELECT COUNT(*) AS count FROM transcriptions WHERE call_id = ?", [callId]);
    assert(Number((deletedRows as unknown as { count: number }[])[0]?.count) === 0, "saveTranscriptionForSkipped=false must delete the saved transcript");

    console.log("database checks passed");
  } finally {
    await query("DELETE FROM calls WHERE id = ?", [callId]).catch(() => null);
  }
}

async function main() {
  try {
    const shortCase = await runPureChecks();
    await runDatabaseCheck(shortCase);
    console.log("all audit eligibility regressions passed");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
