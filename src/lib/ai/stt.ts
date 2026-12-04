import { runtimeConfig } from "@/lib/config";
import type { AudioMetrics, SttResponse, TranscriptSegment } from "@/lib/audit-engine";
import { simulateTranscription, type SimulatedCallMeta } from "@/lib/ai/simulator";

export class SttError extends Error {
  permanent: boolean;
  status?: number;
  constructor(message: string, permanent: boolean, status?: number) {
    super(message);
    this.permanent = permanent;
    this.status = status;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type GroqVerboseSegment = {
  start?: number;
  end?: number;
  text?: string;
  avg_logprob?: number;
};

type GroqVerboseWord = {
  word?: string;
  start?: number;
  end?: number;
  probability?: number;
};

type GroqVerboseResponse = {
  text?: string;
  language?: string;
  duration?: number;
  segments?: GroqVerboseSegment[];
  words?: GroqVerboseWord[];
};

function round(value: number, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function normalizeGroqSegments(raw: GroqVerboseResponse): TranscriptSegment[] {
  const words = Array.isArray(raw.words) ? raw.words : [];
  const segments = Array.isArray(raw.segments) ? raw.segments : [];
  if (segments.length > 0) {
    return segments
      .map((segment) => {
        const start = Number(segment.start ?? 0);
        const end = Number(segment.end ?? start);
        const text = String(segment.text || "").trim();
        const segmentWords = words
          .filter((word) => Number(word.start ?? 0) >= start - 0.05 && Number(word.end ?? 0) <= end + 0.05)
          .map((word) => ({
            word: String(word.word || "").trim(),
            start: round(Number(word.start ?? 0), 2),
            end: round(Number(word.end ?? 0), 2),
            probability: Number(word.probability ?? 0),
          }))
          .filter((word) => word.word.length > 0);
        return {
          start: round(start, 2),
          end: round(Math.max(start, end), 2),
          speaker: "unknown",
          text,
          avg_logprob: typeof segment.avg_logprob === "number" ? segment.avg_logprob : undefined,
          needs_review: typeof segment.avg_logprob === "number" ? segment.avg_logprob < -1.2 : false,
          ...(segmentWords.length ? { words: segmentWords } : {}),
        } satisfies TranscriptSegment;
      })
      .filter((segment) => segment.text.length > 0);
  }

  const transcript = String(raw.text || "").trim();
  if (!transcript) return [];
  const duration = Math.max(1, Number(raw.duration ?? 0));
  return [{
    start: 0,
    end: round(duration, 2),
    speaker: "unknown",
    text: transcript,
    needs_review: false,
  }];
}

function buildMetrics(raw: GroqVerboseResponse, segments: TranscriptSegment[]): AudioMetrics {
  const duration = Number(raw.duration ?? 0) || Math.max(0, ...segments.map((s) => Number(s.end || 0)));
  const speech = segments.reduce((sum, segment) => sum + Math.max(0, Number(segment.end || 0) - Number(segment.start || 0)), 0);
  const transcript = String(raw.text || segments.map((s) => s.text).join(" ")).trim();
  const wordCount = transcript ? transcript.split(/\s+/).filter(Boolean).length : 0;
  const safeDuration = duration > 0 ? duration : speech;
  const nonSpeech = Math.max(0, safeDuration - speech);
  return {
    duration_seconds: round(safeDuration, 2),
    speech_duration_seconds: round(speech, 2),
    non_speech_duration_seconds: round(nonSpeech, 2),
    speech_percentage: safeDuration > 0 ? round((speech / safeDuration) * 100, 2) : 0,
    non_speech_percentage: safeDuration > 0 ? round((nonSpeech / safeDuration) * 100, 2) : 0,
    word_count: wordCount,
    words_per_minute: safeDuration > 0 ? round((wordCount / safeDuration) * 60, 2) : 0,
  };
}

function buildVad(segments: TranscriptSegment[], durationSeconds: number) {
  const speechSegments = segments.map((s) => ({ start: Number(s.start || 0), end: Number(s.end || 0) }));
  const nonSpeechSegments: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const segment of speechSegments) {
    if (segment.start > cursor + 0.2) nonSpeechSegments.push({ start: round(cursor, 2), end: round(segment.start, 2) });
    cursor = Math.max(cursor, segment.end);
  }
  if (durationSeconds > cursor + 0.2) nonSpeechSegments.push({ start: round(cursor, 2), end: round(durationSeconds, 2) });
  const longest = nonSpeechSegments.reduce((max, seg) => Math.max(max, seg.end - seg.start), 0);
  return {
    speech_segments: speechSegments,
    non_speech_segments: nonSpeechSegments,
    longest_non_speech_seconds: round(longest, 2),
    non_speech_count_over_3_seconds: nonSpeechSegments.filter((seg) => seg.end - seg.start >= 3).length,
    non_speech_count_over_5_seconds: nonSpeechSegments.filter((seg) => seg.end - seg.start >= 5).length,
    non_speech_count_over_10_seconds: nonSpeechSegments.filter((seg) => seg.end - seg.start >= 10).length,
  };
}

function normalizeGroqResponse(raw: GroqVerboseResponse): SttResponse {
  const segments = normalizeGroqSegments(raw);
  const metrics = buildMetrics(raw, segments);
  const duration = Number(metrics.duration_seconds || 0);
  return {
    call_id: `groq-${Date.now()}`,
    status: "completed",
    language: raw.language ? String(raw.language) : undefined,
    transcript: String(raw.text || segments.map((s) => s.text).join(" ")).trim(),
    segments,
    audio_metrics: metrics,
    vad: buildVad(segments, duration),
  };
}

function getSttConfig() {
  const provider = runtimeConfig.stt.provider;
  if (provider === "groq") {
    return {
      provider,
      configured: Boolean(runtimeConfig.stt.groqApiKey),
      url: "https://api.groq.com/openai/v1/audio/transcriptions",
      apiKey: runtimeConfig.stt.groqApiKey,
      model: runtimeConfig.stt.groqModel || "whisper-large-v3-turbo",
    };
  }
  return {
    provider,
    configured: Boolean(runtimeConfig.stt.apiKey),
    url: runtimeConfig.stt.url,
    apiKey: runtimeConfig.stt.apiKey,
    model: "external-stt",
  };
}

/**
 * Calls the configured STT provider. API keys never leave the server.
 * Returns the raw/normalized response so the caller can persist it verbatim.
 */
export async function requestTranscription(
  recordingUrl: string,
  language?: string | null,
  meta?: SimulatedCallMeta,
): Promise<{ raw: SttResponse; simulated: boolean; provider: string; model: string }> {
  const cfg = getSttConfig();
  if (!cfg.configured) {
    if (!runtimeConfig.allowSimulation) {
      const missing = cfg.provider === "groq" ? "GROQ_API_KEY" : "STT_API_KEY";
      throw new SttError(
        `${missing} is not configured. Set it in the backend .env to transcribe real audio. Fake transcripts are disabled by default.`,
        true,
      );
    }
    return { raw: simulateTranscription({ ...meta, language }), simulated: true, provider: "auditpulse-simulator", model: "simulated-stt-v1" };
  }

  const safeLanguage = language && language !== "auto" && language !== "string" && language.trim().length > 0 ? language.trim() : null;
  let lastError: SttError | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      let response: Response;
      if (cfg.provider === "groq") {
        const form = new FormData();
        form.append("model", cfg.model);
        form.append("url", recordingUrl);
        form.append("response_format", "verbose_json");
        form.append("timestamp_granularities[]", "segment");
        form.append("timestamp_granularities[]", "word");
        form.append("temperature", "0");
        if (safeLanguage) form.append("language", safeLanguage);
        response = await fetch(cfg.url, {
          method: "POST",
          headers: { Authorization: `Bearer ${cfg.apiKey}` },
          body: form,
          signal: AbortSignal.timeout(runtimeConfig.stt.timeoutSeconds * 1000),
        });
      } else {
        const body: Record<string, string> = { recording_url: recordingUrl };
        if (safeLanguage) body.language = safeLanguage;
        response = await fetch(cfg.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": cfg.apiKey,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(runtimeConfig.stt.timeoutSeconds * 1000),
        });
      }

      if (response.status === 429 || response.status >= 500) {
        lastError = new SttError(`STT transient error HTTP ${response.status}`, false, response.status);
        if (attempt < 2) {
          await sleep(1500 * attempt);
          continue;
        }
        throw lastError;
      }
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new SttError(
          `STT request rejected (HTTP ${response.status})${text ? `: ${text.slice(0, 240)}` : ""}`,
          true,
          response.status,
        );
      }

      const payload = (await response.json()) as Record<string, unknown>;
      const raw = cfg.provider === "groq"
        ? normalizeGroqResponse(payload as GroqVerboseResponse)
        : (payload as SttResponse);

      if (raw.status && raw.status !== "completed") {
        throw new SttError(`STT returned status "${raw.status}"`, true, 200);
      }
      if (typeof raw.transcript !== "string") {
        throw new SttError("STT response did not contain a transcript field", true, 200);
      }
      return { raw, simulated: false, provider: cfg.provider === "groq" ? "groq" : "external-stt", model: cfg.model };
    } catch (error) {
      if (error instanceof SttError) {
        lastError = error;
        if (error.permanent) throw error;
        if (attempt >= 2) throw error;
      } else {
        const message = error instanceof Error ? error.message : "network failure";
        lastError = new SttError(`STT network/timeout error: ${message}`, false);
        if (attempt >= 2) throw lastError;
        await sleep(1500 * attempt);
      }
    }
  }
  throw lastError ?? new SttError("STT request failed", false);
}

export async function sttHealthCheck(): Promise<{ mode: "LIVE" | "SIMULATION" | "DISABLED"; reachable: boolean; detail: string; latencyMs: number }> {
  const started = Date.now();
  const cfg = getSttConfig();
  if (!cfg.configured) {
    return {
      mode: runtimeConfig.allowSimulation ? "SIMULATION" : "DISABLED",
      reachable: false,
      detail: runtimeConfig.allowSimulation
        ? `No ${cfg.provider === "groq" ? "GROQ_API_KEY" : "STT_API_KEY"} configured. Transcription runs through the labelled local simulator.`
        : `No ${cfg.provider === "groq" ? "GROQ_API_KEY" : "STT_API_KEY"} configured. Real transcription is disabled; set the key in .env.`,
      latencyMs: Date.now() - started,
    };
  }
  try {
    if (cfg.provider === "groq") {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
        signal: AbortSignal.timeout(10000),
      });
      return {
        mode: "LIVE",
        reachable: res.ok,
        detail: res.ok ? `Groq API reachable. Model: ${cfg.model}.` : `Groq responded with HTTP ${res.status}.`,
        latencyMs: Date.now() - started,
      };
    }
    const res = await fetch(cfg.url, { method: "OPTIONS", signal: AbortSignal.timeout(10000) });
    return {
      mode: "LIVE",
      reachable: res.status < 500,
      detail: `Endpoint responded with HTTP ${res.status}.`,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      mode: "LIVE",
      reachable: false,
      detail: `Unable to reach STT endpoint: ${(error as Error).message}`,
      latencyMs: Date.now() - started,
    };
  }
}
