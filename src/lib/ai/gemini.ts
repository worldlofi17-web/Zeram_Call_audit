import { runtimeConfig } from "@/lib/config";
import type { AiAuditOutput } from "@/lib/audit-engine";
import { simulateAudit } from "@/lib/ai/simulator";
import type { TranscriptSegment } from "@/lib/audit-engine";

export class GeminiError extends Error {
  permanent: boolean;
  status?: number;
  constructor(message: string, permanent: boolean, status?: number) {
    super(message);
    this.permanent = permanent;
    this.status = status;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function extractJson(text: string): unknown {
  const cleaned = text
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new GeminiError("Gemini returned invalid JSON", false, 200);
  }
}

function coerceOutput(value: unknown): AiAuditOutput {
  const v = (value || {}) as Record<string, unknown>;
  if (!Array.isArray(v.parameter_results)) throw new GeminiError("Gemini output missing parameter_results", false, 200);
  return {
    call_summary: String(v.call_summary || "No summary returned."),
    customer_intent: v.customer_intent ? String(v.customer_intent) : undefined,
    call_outcome: v.call_outcome ? String(v.call_outcome) : undefined,
    customer_sentiment: v.customer_sentiment ? String(v.customer_sentiment) : undefined,
    agent_sentiment: v.agent_sentiment ? String(v.agent_sentiment) : undefined,
    parameter_results: (v.parameter_results as AiAuditOutput["parameter_results"]) || [],
    violations: Array.isArray(v.violations) ? (v.violations as AiAuditOutput["violations"]) : [],
    strengths: Array.isArray(v.strengths) ? (v.strengths as string[]) : [],
    improvement_areas: Array.isArray(v.improvement_areas) ? (v.improvement_areas as string[]) : [],
    coaching_suggestions: Array.isArray(v.coaching_suggestions) ? (v.coaching_suggestions as string[]) : [],
    compliance_risks: Array.isArray(v.compliance_risks) ? (v.compliance_risks as string[]) : [],
    audit_warnings: Array.isArray(v.audit_warnings) ? (v.audit_warnings as string[]) : [],
    needs_human_review: Boolean(v.needs_human_review),
  };
}

export type GeminiResult = {
  output: AiAuditOutput;
  raw: Record<string, unknown>;
  model: string;
  tokenUsage?: { prompt: number; candidates: number; total: number };
  simulated: boolean;
  latencyMs: number;
};

export async function runGeminiAudit(input: {
  system: string;
  user: string;
  ref: string;
  transcript: string;
  segments: TranscriptSegment[];
  parameters: { code: string; name: string; category: string; maxScore: number; criticalViolation: boolean; mandatory: boolean; evaluationType: string }[];
  scenario?: string | null;
}): Promise<GeminiResult> {
  const started = Date.now();
  if (!runtimeConfig.gemini.apiKey) {
    if (!runtimeConfig.allowSimulation) {
      throw new GeminiError(
        "GEMINI_API_KEY is not configured. Set it in the backend .env to audit real transcripts. Fake audits are disabled by default.",
        true,
      );
    }
    const output = simulateAudit({
      ref: input.ref,
      transcript: input.transcript,
      segments: input.segments,
      parameters: input.parameters,
      scenario: input.scenario,
    });
    return {
      output,
      raw: { simulated: true, output },
      model: "auditpulse-simulator-v1",
      simulated: true,
      latencyMs: Date.now() - started,
      tokenUsage: { prompt: Math.ceil(input.user.length / 4), candidates: 480, total: Math.ceil(input.user.length / 4) + 480 },
    };
  }

  const model = runtimeConfig.gemini.model;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  let lastError: GeminiError | null = null;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": runtimeConfig.gemini.apiKey },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: input.system }] },
          contents: [{ role: "user", parts: [{ text: input.user }] }],
          generation_config: {
            temperature: 0.15,
            top_p: 0.9,
            max_output_tokens: 8192,
            response_mime_type: "application/json",
          },
          safety_settings: [
            { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_ONLY_HIGH" },
            { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_ONLY_HIGH" },
            { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_ONLY_HIGH" },
            { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_ONLY_HIGH" },
          ],
        }),
        signal: AbortSignal.timeout(process.env.VERCEL === "1" ? 60_000 : 120_000),
      });

      if (response.status === 429 || response.status >= 500) {
        lastError = new GeminiError(`Gemini transient error HTTP ${response.status}`, false, response.status);
        if (attempt < 3) {
          await sleep(2000 * attempt * attempt);
          continue;
        }
        throw lastError;
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new GeminiError(
          `Gemini rejected the request (HTTP ${response.status})${detail ? `: ${detail.slice(0, 240)}` : ""}`,
          response.status === 400 || response.status === 401 || response.status === 403 || response.status === 404,
          response.status,
        );
      }

      const payload = (await response.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      };
      const text = payload.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
      if (!text) throw new GeminiError(`Gemini returned no content (${payload.candidates?.[0]?.finishReason || "unknown"})`, false, 200);
      const parsed = extractJson(text);
      const output = coerceOutput(parsed);
      return {
        output,
        raw: parsed as Record<string, unknown>,
        model,
        simulated: false,
        latencyMs: Date.now() - started,
        tokenUsage: payload.usageMetadata
          ? {
              prompt: payload.usageMetadata.promptTokenCount || 0,
              candidates: payload.usageMetadata.candidatesTokenCount || 0,
              total: payload.usageMetadata.totalTokenCount || 0,
            }
          : undefined,
      };
    } catch (error) {
      if (error instanceof GeminiError) {
        lastError = error;
        if (error.permanent) throw error;
        if (attempt >= 3) throw error;
      } else if (error instanceof SyntaxError) {
        lastError = new GeminiError("Gemini returned malformed JSON", false, 200);
        if (attempt >= 3) throw lastError;
        await sleep(1200 * attempt);
      } else {
        lastError = new GeminiError(`Gemini network/timeout error: ${(error as Error).message}`, false);
        if (attempt >= 3) throw lastError;
        await sleep(2000 * attempt);
      }
    }
  }
  throw lastError ?? new GeminiError("Gemini audit failed", false);
}

export async function geminiHealthCheck(): Promise<{ mode: "LIVE" | "SIMULATION" | "DISABLED"; reachable: boolean; detail: string; model: string }> {
  if (!runtimeConfig.gemini.apiKey) {
    return {
      mode: runtimeConfig.allowSimulation ? "SIMULATION" : "DISABLED",
      reachable: runtimeConfig.allowSimulation,
      model: runtimeConfig.allowSimulation ? "auditpulse-simulator-v1" : runtimeConfig.gemini.model,
      detail: runtimeConfig.allowSimulation
        ? "No GEMINI_API_KEY configured. Audits run through the labelled local simulator."
        : "No GEMINI_API_KEY configured. Real auditing is disabled; set the key in .env.",
    };
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(runtimeConfig.gemini.model)}`,
      { headers: { "x-goog-api-key": runtimeConfig.gemini.apiKey }, signal: AbortSignal.timeout(12000) },
    );
    return {
      mode: "LIVE",
      reachable: res.ok,
      model: runtimeConfig.gemini.model,
      detail: res.ok ? "Gemini model is reachable with the configured key." : `Gemini responded HTTP ${res.status}.`,
    };
  } catch (error) {
    return { mode: "LIVE", reachable: false, model: runtimeConfig.gemini.model, detail: (error as Error).message };
  }
}
