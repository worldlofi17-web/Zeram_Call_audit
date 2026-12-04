import type { AudioMetrics, TranscriptSegment } from "@/lib/audit-engine";

export const INSUFFICIENT_CONVERSATION = "INSUFFICIENT_CONVERSATION";

export type AuditEligibilityConfig = {
  minAudioDurationSeconds: number;
  minSpeechDurationSeconds: number;
  minTranscriptWords: number;
  minAuditCoveragePercent: number;
  skipGeminiForIneligible: boolean;
  saveTranscriptionForSkipped: boolean;
};

type EligibilitySource =
  | { [K in keyof AuditEligibilityConfig]?: AuditEligibilityConfig[K] | null }
  | null
  | undefined;

export const DEFAULT_AUDIT_ELIGIBILITY: AuditEligibilityConfig = {
  minAudioDurationSeconds: 15,
  minSpeechDurationSeconds: 10,
  minTranscriptWords: 15,
  minAuditCoveragePercent: 70,
  skipGeminiForIneligible: true,
  saveTranscriptionForSkipped: true,
};

function numberOr(value: unknown, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function boolOr(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

export function resolveAuditEligibility(client?: EligibilitySource, campaign?: EligibilitySource): AuditEligibilityConfig {
  return {
    minAudioDurationSeconds: numberOr(campaign?.minAudioDurationSeconds ?? client?.minAudioDurationSeconds, DEFAULT_AUDIT_ELIGIBILITY.minAudioDurationSeconds),
    minSpeechDurationSeconds: numberOr(campaign?.minSpeechDurationSeconds ?? client?.minSpeechDurationSeconds, DEFAULT_AUDIT_ELIGIBILITY.minSpeechDurationSeconds),
    minTranscriptWords: numberOr(campaign?.minTranscriptWords ?? client?.minTranscriptWords, DEFAULT_AUDIT_ELIGIBILITY.minTranscriptWords),
    minAuditCoveragePercent: numberOr(campaign?.minAuditCoveragePercent ?? client?.minAuditCoveragePercent, DEFAULT_AUDIT_ELIGIBILITY.minAuditCoveragePercent),
    skipGeminiForIneligible: boolOr(campaign?.skipGeminiForIneligible ?? client?.skipGeminiForIneligible, DEFAULT_AUDIT_ELIGIBILITY.skipGeminiForIneligible),
    saveTranscriptionForSkipped: boolOr(campaign?.saveTranscriptionForSkipped ?? client?.saveTranscriptionForSkipped, DEFAULT_AUDIT_ELIGIBILITY.saveTranscriptionForSkipped),
  };
}

export type EligibilityCheck = {
  name: "audio_duration" | "speech_duration" | "transcript_words";
  label: string;
  actual: number;
  minimum: number;
  passed: boolean;
};

export type AuditEligibilityResult = {
  eligible: boolean;
  reason: string | null;
  detail: string | null;
  checks: EligibilityCheck[];
  audioDurationSeconds: number;
  speechDurationSeconds: number;
  transcriptWords: number;
  thresholds: AuditEligibilityConfig;
};

export function evaluateAuditEligibility(input: {
  transcript: string;
  metrics?: AudioMetrics | null;
  segments?: TranscriptSegment[] | null;
  durationSeconds?: number | null;
  config: AuditEligibilityConfig;
}): AuditEligibilityResult {
  const transcript = (input.transcript || "").trim();
  const metrics = input.metrics || {};
  const segments = input.segments || [];
  const segmentSpeech = segments.reduce((sum, segment) => sum + Math.max(0, Number(segment.end || 0) - Number(segment.start || 0)), 0);
  const segmentEnd = segments.reduce((max, segment) => Math.max(max, Number(segment.end || 0)), 0);
  const transcriptWords = Math.max(0, Number(metrics.word_count ?? transcript.split(/\s+/).filter(Boolean).length) || 0);
  const audioDurationSeconds = Math.max(0, Number(metrics.duration_seconds ?? input.durationSeconds ?? segmentEnd) || 0);
  const measuredSpeech = segments.length > 0 && segmentSpeech > 0 ? segmentSpeech : audioDurationSeconds;
  const speechDurationSeconds = Math.max(0, Number(metrics.speech_duration_seconds ?? measuredSpeech) || 0);

  const checks: EligibilityCheck[] = [
    {
      name: "audio_duration",
      label: "Minimum call duration",
      actual: audioDurationSeconds,
      minimum: input.config.minAudioDurationSeconds,
      passed: audioDurationSeconds >= input.config.minAudioDurationSeconds,
    },
    {
      name: "speech_duration",
      label: "Minimum speech duration",
      actual: speechDurationSeconds,
      minimum: input.config.minSpeechDurationSeconds,
      passed: speechDurationSeconds >= input.config.minSpeechDurationSeconds,
    },
    {
      name: "transcript_words",
      label: "Minimum transcript words",
      actual: transcriptWords,
      minimum: input.config.minTranscriptWords,
      passed: transcriptWords >= input.config.minTranscriptWords,
    },
  ];

  const failed = checks.filter((check) => !check.passed);
  if (!failed.length) {
    return {
      eligible: true,
      reason: null,
      detail: null,
      checks,
      audioDurationSeconds,
      speechDurationSeconds,
      transcriptWords,
      thresholds: input.config,
    };
  }

  return {
    eligible: false,
    reason: INSUFFICIENT_CONVERSATION,
    detail: failed.map((check) => `${check.label}: ${check.actual} < ${check.minimum}`).join("; "),
    checks,
    audioDurationSeconds,
    speechDurationSeconds,
    transcriptWords,
    thresholds: input.config,
  };
}
