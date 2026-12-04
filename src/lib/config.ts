/**
 * Central runtime configuration. Secrets are ONLY read here on the server and
 * are never returned to the browser in clear text.
 */

export type IntegrationStatus = "CONFIGURED" | "MISSING";

export const APP_NAME = "AuditPulse AI";

/**
 * Reject secrets that are clearly placeholders so the app falls back to the
 * labelled simulator instead of repeatedly failing live calls.
 */
function usableSecret(value: string | undefined, validate?: (v: string) => boolean): string {
  const v = (value || "").trim();
  if (!v) return "";
  if (validate && !validate(v)) return "";
  return v;
}

const isPlaceholder = (v: string) =>
  v.length < 20 || /^(replace|repl|your|change|todo|placeholder|xxx|example|demo|sample|dummy|fake|test|not[-_]?set)/i.test(v);

// The Railway STT worker may accept its configured placeholder value as-is, so
// only an empty key disables live transcription.
const sttApiKey = usableSecret(process.env.STT_API_KEY);
const groqApiKey = usableSecret(process.env.GROQ_API_KEY, (v) => !isPlaceholder(v) && /^gsk_/.test(v));
// Gemini key formats change over time, so validate only against obvious placeholders.
const geminiApiKey = usableSecret(process.env.GEMINI_API_KEY, (v) => !isPlaceholder(v));

if (process.env.GEMINI_API_KEY && !geminiApiKey) {
  console.warn("[config] GEMINI_API_KEY looks like a placeholder. Falling back to the labelled simulator. Note: an existing shell environment variable overrides .env - remove it or open a new terminal.");
}

const sttProviderRaw = (process.env.STT_PROVIDER || "").trim().toLowerCase();
const sttProvider = sttProviderRaw === "groq" || sttProviderRaw === "external"
  ? sttProviderRaw
  : groqApiKey
    ? "groq"
    : "external";

export const runtimeConfig = {
  stt: {
    provider: sttProvider as "groq" | "external",
    url: process.env.STT_API_URL || "https://sttworker-production.up.railway.app/transcribe",
    apiKey: sttApiKey,
    groqApiKey,
    groqModel: process.env.GROQ_TRANSCRIPTION_MODEL || "whisper-large-v3-turbo",
    timeoutSeconds: Number(process.env.STT_TIMEOUT_SECONDS || 600),
    maxConcurrency: Number(process.env.STT_MAX_CONCURRENCY || 1),
  },
  gemini: {
    apiKey: geminiApiKey,
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    maxConcurrency: Number(process.env.GEMINI_MAX_CONCURRENCY || 2),
  },
  smtp: {
    host: process.env.SMTP_HOST || "",
    port: Number(process.env.SMTP_PORT || 587),
    username: process.env.SMTP_USERNAME || "",
    password: process.env.SMTP_PASSWORD || "",
    from: process.env.SMTP_FROM_EMAIL || "",
    useTls: (process.env.SMTP_USE_TLS || "true") !== "false",
  },
  worker: {
    pollIntervalSeconds: Number(process.env.WORKER_POLL_INTERVAL_SECONDS || 3),
    maxRetries: Number(process.env.MAX_JOB_RETRIES || 3),
    authToken: process.env.WORKER_TOKEN || "",
  },
  upload: {
    maxSizeMb: Number(process.env.MAX_UPLOAD_SIZE_MB || 25),
  },
  allowSimulation: process.env.ALLOW_SIMULATION === "true",
  piiRedaction: (process.env.PII_REDACTION || "true") !== "false",
  jwtSecret:
    process.env.JWT_SECRET ||
    "auditpulse-local-development-signing-secret-change-in-production",
};

export function integrationStatus() {
  const sttConfigured = runtimeConfig.stt.provider === "groq"
    ? Boolean(runtimeConfig.stt.groqApiKey)
    : Boolean(runtimeConfig.stt.apiKey);
  const sttUrl = runtimeConfig.stt.provider === "groq"
    ? "https://api.groq.com/openai/v1/audio/transcriptions"
    : runtimeConfig.stt.url;
  return {
    stt: {
      configured: sttConfigured,
      provider: runtimeConfig.stt.provider,
      model: runtimeConfig.stt.provider === "groq" ? runtimeConfig.stt.groqModel : "external-stt",
      url: sttUrl,
      timeoutSeconds: runtimeConfig.stt.timeoutSeconds,
      maxConcurrency: runtimeConfig.stt.maxConcurrency,
      mode: sttConfigured ? ("LIVE" as const) : runtimeConfig.allowSimulation ? ("SIMULATION" as const) : ("DISABLED" as const),
    },
    gemini: {
      configured: Boolean(runtimeConfig.gemini.apiKey),
      model: runtimeConfig.gemini.model,
      maxConcurrency: runtimeConfig.gemini.maxConcurrency,
      mode: runtimeConfig.gemini.apiKey ? ("LIVE" as const) : runtimeConfig.allowSimulation ? ("SIMULATION" as const) : ("DISABLED" as const),
    },
    smtp: {
      configured: Boolean(runtimeConfig.smtp.host && runtimeConfig.smtp.username),
      host: runtimeConfig.smtp.host,
      port: runtimeConfig.smtp.port,
      from: runtimeConfig.smtp.from,
      mode: runtimeConfig.smtp.host && runtimeConfig.smtp.username ? ("LIVE" as const) : ("SIMULATION" as const),
    },
  };
}

export function maskSecret(value: string) {
  if (!value) return "Not configured";
  if (value.length <= 8) return "••••••••";
  return `${value.slice(0, 3)}••••••••${value.slice(-3)}`;
}


