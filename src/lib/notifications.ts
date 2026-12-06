import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  alertRules,
  alerts,
  calls,
  clients,
  notificationJobs,
  notificationLogs,
  webhookDeliveries,
  webhookEndpoints,
  type AuditParameter,
} from "@/db/schema";
import { runtimeConfig } from "@/lib/config";
import { isHttpUrl as isHttpUrlSafe } from "@/lib/http";

const APP_URL = process.env.APP_URL || process.env.FRONTEND_URL || "http://localhost:3000";

export const DEFAULT_ALERT_SUBJECT = "[{{severity}} QA ALERT] AuditPulse AI - Call {{call_ref}}";
export const DEFAULT_ALERT_BODY = `Client: {{client_name}}
Campaign: {{campaign_name}}
Call ID: {{call_ref}}
Agent: {{agent_name}}
Call Date: {{call_date}}
Quality Score: {{score}}
any Category: {{violation_type}}
Severity: {{severity}}
Evidence Summary: {{evidence}}
Relevant Timestamp: {{timestamp}}
Recommended Next Action: {{recommended_action}}

Open the audit: {{dashboard_link}}

Full transcripts are not included in email by default.`;

function render(template: string, vars: Record<string, string>) {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (full, key: string) => vars[key] ?? full);
}

type EmailResult = { provider: string; delivered: boolean; detail: string };
const simulatedOutbox: { to: string; subject: string; at: Date }[] = [];

export function getSimulatedOutbox() {
  return simulatedOutbox.slice(-60).reverse();
}

export async function sendEmail(input: { to: string; cc?: string[]; subject: string; body: string }): Promise<EmailResult> {
  if (!runtimeConfig.smtp.host || !runtimeConfig.smtp.username) {
    simulatedOutbox.push({ to: input.to, subject: input.subject, at: new Date() });
    if (simulatedOutbox.length > 200) simulatedOutbox.shift();
    return {
      provider: "simulated",
      delivered: true,
      detail: "SMTP not configured. Message captured in the simulated outbox (visible in Settings → Notifications).",
    };
  }
  try {
    const nodemailer = await import("nodemailer");
    const transporter = nodemailer.createTransport({
      host: runtimeConfig.smtp.host,
      port: runtimeConfig.smtp.port,
      secure: runtimeConfig.smtp.port === 465,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      auth: { user: runtimeConfig.smtp.username, pass: runtimeConfig.smtp.password },
    });
    const info = await transporter.sendMail({
      from: runtimeConfig.smtp.from || runtimeConfig.smtp.username,
      to: input.to,
      cc: input.cc?.length ? input.cc : undefined,
      subject: input.subject,
      text: input.body,
    });
    if (!info.accepted.length) return { provider: runtimeConfig.smtp.host, delivered: false, detail: "SMTP accepted no recipients." };
    return { provider: runtimeConfig.smtp.host, delivered: true, detail: info.messageId || "sent" };
  } catch (error) {
    return { provider: runtimeConfig.smtp.host, delivered: false, detail: (error as Error).message };
  }
}

/* ------------------------------------------------------------------ */
/* Alert rule evaluation                                               */
/* ------------------------------------------------------------------ */

type AlertContext = {
  clientId: string;
  clientName: string;
  campaignName: string;
  callId: string;
  callRef: string;
  agentName: string;
  callDate: string;
  score: number | null;
  results: Pick<any, "parameterCode" | "parameterName" | "status" | "isCritical" | "needsReview">[];
  violations: Pick<any, "type" | "severity" | "description" | "evidence" | "startSeconds" | "needsReview" | "speaker">[];
  parameters: AuditParameter[];
  nonSpeechPct?: number | null;
  defaultRecipients: string[];
  defaultCc: string[];
};

type Candidate = {
  ruleId: string | null;
  type: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  subject: string;
  message: string;
  recipients: string[];
  cc: string[];
  requiresApproval: boolean;
  dedupeSuffix: string;
};

function matchesRule(rule: typeof alertRules.$inferSelect, ctx: AlertContext): Omit<Candidate, "subject" | "message" | "dedupeSuffix" | "recipients" | "cc" | "requiresApproval"> & { evidence: string; violationType: string } | null {
  const failByCode = (re: RegExp) =>
    ctx.results.filter((r) => re.test(r.parameterName) && r.status === "FAIL");
  const scoreThreshold = rule.threshold ?? 80;

  switch (rule.triggerType) {
    case "CRITICAL_VIOLATION": {
      const critical = ctx.violations.filter((v) => v.severity === "CRITICAL");
      if (!critical.length) return null;
      const unverified = critical.every((v) => v.needsReview || v.speaker === "unknown");
      return {
        ruleId: rule.id,
        type: unverified ? "REVIEW_REQUIRED" : "CRITICAL_VIOLATION",
        severity: unverified ? "HIGH" : "CRITICAL",
        evidence: critical[0].description || critical[0].evidence || "Critical finding",
        violationType: critical[0].type,
      };
    }
    case "ABUSIVE_LANGUAGE": {
      const fails = failByCode(/abus|threat|insult|profan/i);
      if (!fails.length) return null;
      const confirmed = fails.some((r) => !r.needsReview);
      return {
        ruleId: rule.id,
        type: confirmed ? "ABUSIVE_LANGUAGE" : "REVIEW_REQUIRED",
        severity: confirmed ? "CRITICAL" : "HIGH",
        evidence: confirmed
          ? "Abusive language flagged with evidence; agent attribution supported."
          : "Possible abusive language flagged, but speaker attribution is uncertain — human review required before any accusation.",
        violationType: "abusive_language",
      };
    }
    case "COMPLIANCE_FAILURE": {
      const fails = failByCode(/compliance|misleading|verification|threat/i);
      if (!fails.length) return null;
      return {
        ruleId: rule.id,
        type: "COMPLIANCE_FAILURE",
        severity: "CRITICAL",
        evidence: `Compliance parameter failed: ${fails[0].parameterName}`,
        violationType: fails[0].parameterName,
      };
    }
    case "QA_SCORE_BELOW": {
      if (ctx.score === null) return null;
      const hit =
        rule.operator === "LT" ? ctx.score < scoreThreshold : rule.operator === "LTE" ? ctx.score <= scoreThreshold : ctx.score >= scoreThreshold;
      if (!hit) return null;
      return {
        ruleId: rule.id,
        type: "QA_SCORE_BELOW",
        severity: rule.severity,
        evidence: `Deterministic QA score ${ctx.score} (threshold ${rule.operator} ${scoreThreshold})`,
        violationType: "quality_score",
      };
    }
    case "EXCESSIVE_SILENCE": {
      const fails = failByCode(/silence/i);
      const metricsHit = (ctx.nonSpeechPct ?? 0) >= scoreThreshold;
      if (!fails.length && !metricsHit) return null;
      return {
        ruleId: rule.id,
        type: "EXCESSIVE_SILENCE",
        severity: rule.severity,
        evidence: fails[0]?.parameterName
          ? `Excessive silence parameter failed (${fails[0].parameterName})`
          : `Non-speech audio at ${ctx.nonSpeechPct}% exceeds ${scoreThreshold}% threshold`,
        violationType: "excessive_silence",
      };
    }
    case "MANDATORY_FAILURE": {
      const fails = ctx.results.filter((r) => r.status === "FAIL" || r.status === "UNABLE_TO_EVALUATE");
      const mandatoryCodes = new Set(ctx.parameters.filter((p) => p.mandatory).map((p) => p.code));
      const hit = fails.filter((r) => mandatoryCodes.has(r.parameterCode));
      if (!hit.length) return null;
      return {
        ruleId: rule.id,
        type: "MANDATORY_FAILURE",
        severity: rule.severity,
        evidence: `Mandatory parameter unresolved: ${hit.map((h) => h.parameterName).join(", ")}`,
        violationType: "mandatory_parameter",
      };
    }
    case "AUDIT_FAILURE": {
      if (ctx.score === null || ctx.score >= (ctx.parameters.length ? scoreThreshold : 0)) {
        if (ctx.score === null) {
          return {
            ruleId: rule.id,
            type: "AUDIT_FAILURE",
            severity: rule.severity,
            evidence: "Audit could not produce a deterministic score.",
            violationType: "audit_failure",
          };
        }
        return null;
      }
      return {
        ruleId: rule.id,
        type: "AUDIT_FAILURE",
        severity: rule.severity,
        evidence: `QA score ${ctx.score} below audit failure threshold ${scoreThreshold}.`,
        violationType: "audit_failure",
      };
    }
    case "REVIEW_REQUIRED": {
      if (!ctx.results.some((r) => r.needsReview) && !ctx.violations.some((v) => v.needsReview)) return null;
      return {
        ruleId: rule.id,
        type: "REVIEW_REQUIRED",
        severity: "MEDIUM",
        evidence: "AI results contain low-confidence findings that require a human reviewer.",
        violationType: "review_required",
      };
    }
    default:
      return null;
  }
}

export async function evaluateAndCreateAlerts(ctx: AlertContext): Promise<{ created: number; notificationJobs: number }> {
  const rules = await db
    .select()
    .from(alertRules)
    .where(and(eq(alertRules.clientId, ctx.clientId), eq(alertRules.enabled, true)));

  const candidates: Candidate[] = [];
  for (const rule of rules) {
    const match = matchesRule(rule, ctx);
    if (!match) continue;
    const recipients = (rule.recipients?.length ? rule.recipients : ctx.defaultRecipients).filter(Boolean);
    if (!recipients.length) continue;
    const bucket = Math.floor(Date.now() / Math.max(1, rule.cooldownMinutes) / 60000);
    const subject = render(DEFAULT_ALERT_SUBJECT, {
      severity: match.severity,
      call_ref: ctx.callRef,
      client_name: ctx.clientName,
    });
    const message = render(DEFAULT_ALERT_BODY, {
      client_name: ctx.clientName,
      campaign_name: ctx.campaignName,
      call_ref: ctx.callRef,
      agent_name: ctx.agentName,
      call_date: ctx.callDate,
      score: ctx.score === null ? "Not scored" : `${ctx.score}`,
      violation_type: match.violationType,
      severity: match.severity,
      evidence: match.evidence,
      timestamp: ctx.violations[0]?.startSeconds != null ? `${ctx.violations[0].startSeconds}s` : "See audit evidence",
      recommended_action:
        match.type === "REVIEW_REQUIRED"
          ? "Assign a quality analyst to verify speaker attribution and evidence."
          : "Review the call audit and initiate coaching or compliance workflow.",
      dashboard_link: `${APP_URL}/calls/${ctx.callId}`,
    });
    candidates.push({
      ruleId: match.ruleId,
      type: match.type,
      severity: match.severity,
      subject,
      message,
      recipients,
      cc: rule.cc?.length ? rule.cc : ctx.defaultCc,
      requiresApproval: rule.requiresApproval,
      dedupeSuffix: `${match.type}:${bucket}`,
    });
  }

  let created = 0;
  let jobs = 0;
  for (const candidate of candidates) {
    const dedupeKey = `${candidate.ruleId ?? "default"}:${ctx.callId}:${candidate.dedupeSuffix}`;
    const existing = (await db.select({ id: alerts.id }).from(alerts).where(and(eq(alerts.clientId, ctx.clientId), eq(alerts.callId, ctx.callId), eq(alerts.type, candidate.type), eq(alerts.subject, candidate.subject))).limit(1))[0];
    if (existing) continue;
    const alertId = randomUUID();
    await db.insert(alerts).values({
      id: alertId,
      clientId: ctx.clientId,
      callId: ctx.callId,
      ruleId: candidate.ruleId ?? null,
      type: candidate.type,
      severity: candidate.severity,
      subject: candidate.subject,
      message: candidate.message,
      status: candidate.requiresApproval ? "PENDING_APPROVAL" : "OPEN",
      dedupeKey,
      requiresApproval: candidate.requiresApproval,
    });
    created += 1;
    await db.insert(notificationJobs).values(
      candidate.recipients.map((recipient) => ({
        id: randomUUID(),
        alertId,
        clientId: ctx.clientId,
        kind: "ALERT" as const,
        recipient,
        cc: candidate.cc,
        subject: candidate.subject,
        body: candidate.message,
        status: "PENDING" as const,
      })),
    );
    jobs += candidate.recipients.length;
  }
  return { created, notificationJobs: jobs };
}

export async function createSimpleAlert(input: {
  clientId: string;
  callId: string | null;
  auditId?: string | null;
  type: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  subject: string;
  message: string;
  dedupe?: string;
  dedupeKey?: string;
  testRecipient?: string;
}) {
  const client = (await db.select().from(clients).where(eq(clients.id, input.clientId)).limit(1))[0];
  if (!client) return;
  const alertId = randomUUID();
  const dedupeKey = input.dedupeKey || `${input.dedupe || input.type}:${input.callId ?? alertId}`;
  const recipients = input.testRecipient ? [input.testRecipient]
    : client.criticalAlertRecipients?.length ? client.criticalAlertRecipients
    : client.contactEmail ? [client.contactEmail] : [];

  return db.transaction(async (tx) => {
    const [alert] = await tx.insert(alerts).values({
      id: alertId,
      clientId: input.clientId,
      callId: input.callId,
      type: input.type,
      severity: input.severity,
      subject: input.subject,
      message: input.message,
      status: "OPEN",
      dedupeKey,
    }).onConflictDoNothing({ target: alerts.dedupeKey }).returning({ id: alerts.id });
    if (!alert) return;

    if (recipients.length) {
      await tx.insert(notificationJobs).values(
        [...new Set(recipients)].map((recipient) => ({
          id: randomUUID(),
          alertId,
          clientId: input.clientId,
          kind: input.testRecipient ? "TEST" as const : "ALERT" as const,
          recipient,
          subject: input.subject,
          body: input.message,
          status: "PENDING" as const,
        })),
      );
    }
    return alertId;
  });
}

export async function dispatchNotifications(limit = 20, clientId: string | null = null, alertId?: string) {
  const pending = await db.select({ id: notificationJobs.id })
    .from(notificationJobs)
    .where(and(
      eq(notificationJobs.status, "PENDING"),
      clientId ? eq(notificationJobs.clientId, clientId) : undefined,
      alertId ? eq(notificationJobs.alertId, alertId) : undefined,
    ))
    .orderBy(notificationJobs.createdAt)
    .limit(limit);

  let sent = 0;
  let failed = 0;
  for (const candidate of pending) {
    const status = await db.transaction(async (tx) => {
      const [job] = await tx.select().from(notificationJobs)
        .where(and(eq(notificationJobs.id, candidate.id), eq(notificationJobs.status, "PENDING")))
        .for("update", { skipLocked: true });
      if (!job?.alertId) return;
      const [alert] = await tx.select({ status: alerts.status }).from(alerts).where(eq(alerts.id, job.alertId));
      if (alert?.status !== "OPEN") {
        await tx.update(notificationJobs).set({ status: "CANCELLED" }).where(eq(notificationJobs.id, job.id));
        return;
      }

      const result = await sendEmail({ to: job.recipient, cc: job.cc, subject: job.subject, body: job.body });
      const status = result.delivered ? "SENT" : "FAILED";
      await tx.update(notificationJobs).set({
        status,
        attempts: job.attempts + 1,
        lastError: result.delivered ? null : result.detail,
        provider: result.provider,
        sentAt: result.delivered ? new Date() : null,
      }).where(eq(notificationJobs.id, job.id));
      await tx.insert(notificationLogs).values({
        notificationId: job.id,
        provider: result.provider,
        status,
        response: result.detail,
      });
      return status;
    });
    if (status === "SENT") sent += 1;
    if (status === "FAILED") failed += 1;
  }
  return { sent, failed, processed: pending.length };
}

export async function retryFailedNotificationJobs(ids?: string[]) {
  const query = db
    .select({ id: notificationJobs.id, alertId: notificationJobs.alertId })
    .from(notificationJobs)
    .where(eq(notificationJobs.status, "FAILED"));
  if (ids && !ids.length) return 0;
  const rows = ids ? await db.select({ id: notificationJobs.id, alertId: notificationJobs.alertId }).from(notificationJobs).where(inArray(notificationJobs.id, ids)) : await query;
  if (!rows.length) return 0;
  const alertIds = rows.map((r) => r.alertId).filter((v): v is string => Boolean(v));
  if (alertIds.length) {
    await db.update(alerts).set({ status: "OPEN", resolvedAt: null }).where(and(inArray(alerts.id, alertIds), eq(alerts.status, "RESOLVED")));
  }
  await db
    .update(notificationJobs)
    .set({ status: "PENDING", lastError: null })
    .where(inArray(notificationJobs.id, rows.map((r) => r.id)));
  return rows.length;
}

export async function sendTestEmail(to: string) {
  const result = await sendEmail({
    to,
    subject: "[TEST] AuditPulse AI SMTP configuration",
    body: `This is a configuration test from AuditPulse AI sent at ${new Date().toISOString()}.\nProvider: ${process.env.SMTP_HOST ? "SMTP" : "simulated outbox"}.`,
  });
  return result;
}

export async function deliverWebhooks(callId: string, event: string) {
  const call = (await db.select().from(calls).where(eq(calls.id, callId)).limit(1))[0];
  if (!call) return 0;
  const endpoints = await db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.clientId, call.clientId), eq(webhookEndpoints.enabled, true)));
  let delivered = 0;
  for (const endpoint of endpoints) {
    if (!endpoint.events.includes(event)) continue;
    if (!isHttpUrlSafe(endpoint.url)) continue;
    const payload = JSON.stringify({ event, call_id: call.id, ref: call.ref, status: call.status, score: call.score, at: new Date().toISOString() });
    try {
      const { createHmac } = await import("node:crypto");
      const signature = createHmac("sha256", endpoint.secret).update(payload).digest("hex");
      const res = await fetch(endpoint.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-AuditPulse-Signature": `sha256=${signature}` },
        body: payload,
        signal: AbortSignal.timeout(8000),
      });
      const text = await res.text().catch(() => "");
      await db.insert(webhookDeliveries).values({
        endpointId: endpoint.id,
        callId: call.id,
        event,
        status: res.ok ? "SENT" : "FAILED",
        responseCode: res.status || null,
        lastError: res.ok ? null : text.slice(0, 2000),
      });
      if (res.ok) delivered += 1;
    } catch (error) {
      await db.insert(webhookDeliveries).values({
        endpointId: endpoint.id,
        callId: call.id,
        event,
        status: "FAILED",
        responseCode: null,
        lastError: (error as Error).message?.slice(0, 2000) || "Webhook failed",
      });
    }
  }
  return delivered;
}

export async function emitCallEvent(callId: string, event: "call.completed" | "call.failed") {
  try {
    return await deliverWebhooks(callId, event);
  } catch (error) {
    console.error("[webhook]", (error as Error).message);
    return 0;
  }
}

export async function notificationStats() {
  const rows = await db
    .select({ status: notificationJobs.status, count: sql<number>`CAST(COUNT(*) AS integer)` })
    .from(notificationJobs)
    .groupBy(notificationJobs.status);
  return rows;
}
