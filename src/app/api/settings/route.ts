import { eq } from "drizzle-orm";
import { db } from "@/db";
import { systemSettings } from "@/db/schema";
import { logActivity, requireApiUser } from "@/lib/auth";
import { getSimulatedOutbox, notificationStats, sendTestEmail } from "@/lib/notifications";
import { geminiHealthCheck } from "@/lib/ai/gemini";
import { sttHealthCheck } from "@/lib/ai/stt";
import { integrationStatus, maskSecret, runtimeConfig } from "@/lib/config";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";
import { getWorkerSettings } from "@/lib/pipeline";

async function readSetting(key: string) {
  const row = (await db.select().from(systemSettings).where(eq(systemSettings.key, key)).limit(1))[0];
  return (row?.value || {}) as Record<string, unknown>;
}

export async function GET() {
  try {
    const user = await requireApiUser();
    const general = await readSetting("general");
    const worker = await getWorkerSettings();
    const status = integrationStatus();
    const platformWide = user.role === "SUPER_ADMIN";
    return jsonOk({
      integrations: platformWide ? {
        stt: { ...status.stt, apiKey: maskSecret(runtimeConfig.stt.groqApiKey) },
        gemini: { ...status.gemini, apiKey: maskSecret(runtimeConfig.gemini.apiKey) },
        smtp: { ...status.smtp, username: maskSecret(runtimeConfig.smtp.username), password: "••••••••" },
        worker: { pollIntervalSeconds: runtimeConfig.worker.pollIntervalSeconds, tokenConfigured: Boolean(runtimeConfig.worker.authToken) },
      } : null,
      general: {
        defaultTimezone: general.defaultTimezone || "Asia/Kolkata",
        uploadLimitMb: general.uploadLimitMb || runtimeConfig.upload.maxSizeMb,
        retentionDays: general.retentionDays || 365,
        piiRedaction: general.piiRedaction ?? runtimeConfig.piiRedaction,
        reportLogoText: general.reportLogoText || "AuditPulse AI",
        dailyDigestHour: general.dailyDigestHour || 8,
      },
      worker,
      role: user.role,
      platformWide,
      outbox: platformWide ? getSimulatedOutbox() : [],
      notifications: platformWide ? await notificationStats() : [],
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(["SUPER_ADMIN", "CLIENT_ADMIN"]);
    const body = (await request.json()) as Record<string, unknown> & { action?: string };

    switch (body.action) {
      case "save-general": {
        if (user.role !== "SUPER_ADMIN") return jsonError("Only super admins can change platform settings", 403);
        const value = {
          defaultTimezone: String(body.defaultTimezone || "Asia/Kolkata"),
          uploadLimitMb: Math.max(1, Math.min(200, Number(body.uploadLimitMb || 25))),
          retentionDays: Math.max(30, Math.min(3650, Number(body.retentionDays || 365))),
          piiRedaction: Boolean(body.piiRedaction),
          reportLogoText: String(body.reportLogoText || "AuditPulse AI"),
          dailyDigestHour: Math.max(0, Math.min(23, Number(body.dailyDigestHour || 8))),
        };
        await db
          .insert(systemSettings)
          .values({ key: "general", value })
          .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date(), updatedBy: user.id } });
        await logActivity({ user, action: "SETTINGS_UPDATED", entityType: "settings", detail: { scope: "general" } });
        return jsonOk({ ok: true, general: value });
      }
      case "save-worker": {
        if (user.role !== "SUPER_ADMIN") return jsonError("Only super admins can change worker settings", 403);
        const current = await getWorkerSettings();
        const value = {
          ...current,
          concurrency: Math.max(1, Math.min(10, Number(body.concurrency ?? current.concurrency))),
          maxRetries: Math.max(1, Math.min(10, Number(body.maxRetries ?? current.maxRetries))),
          leaseSeconds: Math.max(60, Math.min(3600, Number(body.leaseSeconds ?? current.leaseSeconds))),
          paused: Boolean(body.paused ?? current.paused),
        };
        await db
          .insert(systemSettings)
          .values({ key: "worker", value })
          .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date(), updatedBy: user.id } });
        await logActivity({ user, action: "SETTINGS_UPDATED", entityType: "settings", detail: { scope: "worker", ...value } });
        return jsonOk({ ok: true, worker: value });
      }
      case "stt-health": {
        if (user.role !== "SUPER_ADMIN") return jsonError("Not permitted", 403);
        const health = await sttHealthCheck();
        return jsonOk({ ok: health.reachable, ...health });
      }
      case "gemini-test": {
        if (user.role !== "SUPER_ADMIN") return jsonError("Not permitted", 403);
        if (!runtimeConfig.gemini.apiKey) {
          if (!runtimeConfig.allowSimulation) {
            return jsonOk({
              ok: false,
              mode: "DISABLED",
              model: runtimeConfig.gemini.model,
              detail: "No GEMINI_API_KEY configured. Real auditing is disabled; set the key in .env.",
            });
          }
          return jsonOk({
            ok: true,
            mode: "SIMULATION",
            model: "auditpulse-simulator-v1",
            detail: "No GEMINI_API_KEY configured. Set it in the backend environment to run live audits. The simulator returned this test response.",
            sample: {
              call_summary: "Simulated audit response for the configuration test.",
              parameter_results: [{ parameter_id: "PARAM-001", status: "PASS", earned_score: 10, max_score: 10 }],
            },
          });
        }
        const health = await geminiHealthCheck();
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(runtimeConfig.gemini.model)}:generateContent`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-goog-api-key": runtimeConfig.gemini.apiKey },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: 'Return strict JSON: {"status":"ok","model":"self"}' }] }],
                generation_config: { response_mime_type: "application/json", max_output_tokens: 64, temperature: 0 },
              }),
              signal: AbortSignal.timeout(20000),
            },
          );
          const payload = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
          return jsonOk({
            ok: res.ok,
            mode: "LIVE",
            model: runtimeConfig.gemini.model,
            detail: health.detail,
            sample: payload.candidates?.[0]?.content?.parts?.[0]?.text || null,
          });
        } catch (error) {
          return jsonOk({ ok: false, mode: "LIVE", model: runtimeConfig.gemini.model, detail: (error as Error).message });
        }
      }
      case "smtp-test": {
        if (user.role !== "SUPER_ADMIN" && user.role !== "CLIENT_ADMIN") return jsonError("Not permitted", 403);
        const to = String(body.to || user.email);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return jsonError("Enter a valid recipient email", 400);
        const result = await sendTestEmail(to);
        await logActivity({ user, action: "SMTP_TEST", entityType: "settings", detail: { to, provider: result.provider, delivered: result.delivered } });
        return jsonOk({ ok: result.delivered, ...result });
      }
      case "clear-outbox": {
        return jsonOk({ ok: true, note: "Simulated outbox entries are retained for auditability in this demo." });
      }
      default:
        return jsonError("Unknown settings action", 400);
    }
  } catch (error) {
    return handleApiError(error);
  }
}
