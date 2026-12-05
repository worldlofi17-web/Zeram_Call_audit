"use client";

import { DeleteRecordButton } from "@/components/delete-record-button";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, CheckCircle2, Copy, KeyRound, Mail, Plug, Save, Send, ShieldCheck, Webhook, Zap } from "lucide-react";
import { Badge, Button, Card, CardHeader, CodeBlock, CopyButton, Field, Input, Select, StatusBadge, formatDate, useToast } from "@/components/ui";
import { api, TableShell, Td } from "@/components/forms";

type SettingsResponse = {
  integrations: {
    stt: { configured: boolean; provider?: string; model?: string; url: string; timeoutSeconds: number; maxConcurrency: number; mode: string; apiKey: string };
    gemini: { configured: boolean; model: string; maxConcurrency: number; mode: string; apiKey: string };
    smtp: { configured: boolean; host: string; port: number; from: string; username: string; mode: string };
    worker: { pollIntervalSeconds: number; tokenConfigured: boolean };
  } | null;
  general: { defaultTimezone: string; uploadLimitMb: number; retentionDays: number; piiRedaction: boolean; reportLogoText: string; dailyDigestHour: number };
  worker: { paused: boolean; concurrency: number; maxRetries: number; leaseSeconds: number };
  role: string;
  outbox: { to: string; subject: string; at: string }[];
  notifications: { status: string; count: number }[];
};

export function IntegrationPanel({ clients, role }: { clients: { id: string; name: string }[]; role: string }) {
  const toast = useToast();
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [busy, setBusy] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const [keyClient, setKeyClient] = useState(clients[0]?.id || "");
  const [keyName, setKeyName] = useState("Production integration key");
  const [topUpAmount, setTopUpAmount] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [keys, setKeys] = useState<{ id: string; name: string; keyPrefix: string; lastUsedAt: string | null; revokedAt: string | null; clientId: string }[]>([]);
  const [webhooks, setWebhooks] = useState<{ id: string; url: string; events: string[]; enabled: boolean; clientId: string }[]>([]);
  const [webhookForm, setWebhookForm] = useState({ clientId: clients[0]?.id || "", url: "" });

  const load = async () => {
    try {
      const [settings, keyData, hookData] = await Promise.all([
        api<SettingsResponse>("/api/settings"),
        api<{ id: string; name: string; keyPrefix: string; lastUsedAt: string | null; revokedAt: string | null; clientId: string }[]>("/api/crud/api-keys"),
        api<{ id: string; url: string; events: string[]; enabled: boolean; clientId: string }[]>("/api/crud/webhooks"),
      ]);
      setData(settings);
      setKeys(keyData);
      setWebhooks(hookData);
    } catch (err) {
      toast.error("Could not load integration settings", (err as Error).message);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (action: string, payload: Record<string, unknown> = {}) => {
    setBusy(action);
    try {
      const res = await api<Record<string, unknown>>("/api/settings", { method: "POST", body: JSON.stringify({ action, ...payload }) });
      toast.success(`${action.replace(/-/g, " ")} result`, String(res.detail || res.delivered || "Completed"));
      await load();
    } catch (err) {
      toast.error(`${action} failed`, (err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const createKey = async () => {
    try {
      const res = await api<{ key: string; name: string }>("/api/crud/api-keys", { method: "POST", body: JSON.stringify({ clientId: keyClient, name: keyName, topUpAmount: topUpAmount ? Number(topUpAmount) : 0 }) });
      setNewKey(res.key);
      toast.success("API key created", "Copy it now — the plaintext value is shown only once.");
      await load();
    } catch (err) {
      toast.error("Could not create key", (err as Error).message);
    }
  };

  const createWebhook = async () => {
    try {
      await api("/api/crud/webhooks", { method: "POST", body: JSON.stringify({ clientId: webhookForm.clientId, url: webhookForm.url }) });
      toast.success("Webhook endpoint added", "Deliveries are signed with HMAC-SHA256 in the X-AuditPulse-Signature header.");
      setWebhookForm({ ...webhookForm, url: "" });
      await load();
    } catch (err) {
      toast.error("Webhook creation failed", (err as Error).message);
    }
  };

  const integrations = data?.integrations;
  const example = `curl -X POST https://your-host/api/v1/calls \\
  -H "x-api-key: apk_live_xxx" \\
  -H "Content-Type: application/json" \\
  -d '{
    "external_call_id": "CLIENT-CALL-1001",
    "recording_url": "https://cdn.client.com/audio/1001.mp3",
    "agent_id": "AG-001",
    "agent_name": "Riya Sharma",
    "language": "hi",
    "call_date": "2026-12-01T10:30:00+05:30"
  }'`;

  return (
    <div className="space-y-4">
      {role === "SUPER_ADMIN" ? <div className="grid gap-3 md:grid-cols-3">
        {integrations
          ? [
              { name: "Speech-to-text", mode: integrations.stt.mode, detail: `${integrations.stt.provider || "stt"}${integrations.stt.model ? ` · ${integrations.stt.model}` : ""}`, extra: `timeout ${integrations.stt.timeoutSeconds}s · concurrency ${integrations.stt.maxConcurrency}`, key: integrations.stt.apiKey, action: "stt-health" },
              { name: "Gemini auditing", mode: integrations.gemini.mode, detail: integrations.gemini.model, extra: `max concurrency ${integrations.gemini.maxConcurrency}`, key: integrations.gemini.apiKey, action: "gemini-test" },
              { name: "SMTP email", mode: integrations.smtp.mode, detail: integrations.smtp.host || "Not configured", extra: `port ${integrations.smtp.port} · from ${integrations.smtp.from || "—"}`, key: integrations.smtp.username, action: "smtp-test" },
            ].map((card) => (
              <Card key={card.name}>
                <CardHeader
                  title={card.name}
                  subtitle={card.detail}
                  action={<Badge tone={card.mode === "LIVE" ? "success" : "warn"}>{card.mode}</Badge>}
                />
                <div className="space-y-2 p-4">
                  <p className="text-[11px] text-muted">{card.extra}</p>
                  <p className="flex items-center justify-between rounded-lg border border-line bg-surface-2 px-2 py-1.5 font-mono text-[10px] text-muted">
                    <span>{card.key}</span>
                    <ShieldCheck className="h-3 w-3" />
                  </p>
                  <Button size="sm" variant="outline" className="w-full" onClick={() => run(card.action, card.action === "smtp-test" ? { to: testEmail } : {})} loading={busy === card.action}>
                    <Zap className="h-3 w-3" /> Test connection
                  </Button>
                </div>
              </Card>
            ))
          : Array.from({ length: 3 }).map((_, i) => <Card key={i} className="h-44 animate-pulse bg-surface-2" />)}
      </div> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Worker configuration" subtitle="Persistent job queue with leases, retries, and pause/resume." />
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <Field label="Concurrency">
              <Input
                type="number"
                min={1}
                max={10}
                value={data?.worker.concurrency ?? 2}
                onChange={(e) => data && setData({ ...data, worker: { ...data.worker, concurrency: Number(e.target.value) } })}
              />
            </Field>
            <Field label="Max retries">
              <Input
                type="number"
                min={1}
                max={10}
                value={data?.worker.maxRetries ?? 3}
                onChange={(e) => data && setData({ ...data, worker: { ...data.worker, maxRetries: Number(e.target.value) } })}
              />
            </Field>
            <Field label="Lease duration (seconds)">
              <Input
                type="number"
                min={60}
                max={3600}
                value={data?.worker.leaseSeconds ?? 300}
                onChange={(e) => data && setData({ ...data, worker: { ...data.worker, leaseSeconds: Number(e.target.value) } })}
              />
            </Field>
            <Field label="Email test recipient">
              <Input value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="you@company.com" />
            </Field>
            <div className="sm:col-span-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={role !== "SUPER_ADMIN"}
                onClick={() => data && run("save-worker", { concurrency: data.worker.concurrency, maxRetries: data.worker.maxRetries, leaseSeconds: data.worker.leaseSeconds, paused: data.worker.paused })}
                loading={busy === "save-worker"}
              >
                <Save className="h-3.5 w-3.5" /> Save worker settings
              </Button>
              <Button size="sm" variant="outline" onClick={() => run("smtp-test", { to: testEmail })} loading={busy === "smtp-test"}>
                <Send className="h-3.5 w-3.5" /> Send test email
              </Button>
              <a href="/api/internal/worker" target="_blank" rel="noreferrer">
                <Button size="sm" variant="ghost">Worker health</Button>
              </a>
            </div>
            {role === "SUPER_ADMIN" ? <p className="sm:col-span-2 text-[10px] text-muted">
              External cron can POST to <code className="font-mono">/api/internal/worker</code> with the <code className="font-mono">x-worker-token</code> header. For Groq Whisper, set{" "}
              <code className="font-mono">GROQ_API_KEY</code> in backend env.
            </p> : null}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="API keys"
            subtitle="SHA-256 hashed keys. Plaintext is displayed only once at creation."
            action={<KeyRound className="h-4 w-4 text-muted" />}
          />
          <div className="grid gap-2 border-b border-line p-4 sm:grid-cols-2">
            <Field label="Client">
              <Select value={keyClient} onChange={(e) => setKeyClient(e.target.value)}>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Key name">
              <Input value={keyName} onChange={(e) => setKeyName(e.target.value)} />
            </Field>
            {role === "SUPER_ADMIN" ? (
              <Field label="Top-up amount (INR)" hint="Optional: credit client balance when creating credential.">
                <Input type="number" min={0} step="0.01" value={topUpAmount} onChange={(e) => setTopUpAmount(e.target.value)} />
              </Field>
            ) : null}
            <div className="sm:col-span-2">
              <Button size="sm" onClick={createKey}>
                <KeyRound className="h-3.5 w-3.5" /> Generate new API key
              </Button>
            </div>
            {newKey ? (
              <div className="sm:col-span-2 rounded-lg border border-success/30 bg-success-soft p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-success">Copy this key now</p>
                <div className="mt-1 flex items-center gap-2">
                  <code className="flex-1 overflow-x-auto rounded bg-surface px-2 py-1 font-mono text-[10px]">{newKey}</code>
                  <CopyButton value={newKey} />
                </div>
              </div>
            ) : null}
          </div>
          <TableShell head={["Key", "Client", "Last used", "Status", ""]} dense>
            {keys.map((k) => (
              <tr key={k.id}>
                <Td>
                  <span className="font-mono text-[10px]">{k.keyPrefix}…</span>
                  <span className="block text-[10px] text-muted">{k.name}</span>
                </Td>
                <Td className="text-[11px]">{clients.find((c) => c.id === k.clientId)?.name || "—"}</Td>
                <Td className="text-[10px] text-muted">{k.lastUsedAt ? formatDate(k.lastUsedAt) : "Never"}</Td>
                <Td>
                  <StatusBadge status={k.revokedAt ? "CANCELLED" : "ACTIVE"} />
                </Td>
                <Td>
                  {!k.revokedAt && ["SUPER_ADMIN", "CLIENT_ADMIN"].includes(role) ? (
                    <DeleteRecordButton href={`/api/crud/api-keys/${k.id}`} label="Revoke API key" name={k.name} success="API key revoked" description="Requests using this API key will stop authenticating." onDeleted={() => { void load(); }} />
                  ) : null}
                </Td>
              </tr>
            ))}
            {!keys.length ? (
              <tr>
                <Td colSpan={5} className="text-center text-[11px] text-muted">
                  No API keys yet.
                </Td>
              </tr>
            ) : null}
          </TableShell>
        </Card>
      </div>

      <Card>
        <CardHeader title="External API" subtitle="POST calls programmatically. Returns HTTP 202 with the internal call ID and queued status." action={<Plug className="h-4 w-4 text-muted" />} />
        <div className="grid gap-4 p-4 lg:grid-cols-2">
          <div className="space-y-2">
            <CodeBlock code={example} />
            <div className="space-y-1.5 text-[11px] text-muted">
              {[
                "POST /api/v1/calls — submit a single call",
                "POST /api/v1/calls (body.calls[]) — bulk submit up to 100",
                "GET /api/v1/calls/{call_id} — call summary",
                "GET /api/v1/calls/{call_id}/status — pipeline status",
                "GET /api/v1/calls/{call_id}/transcription — quality gate + verbatim transcript",
                "GET /api/v1/calls/{call_id}/audit — deterministic score, results, violations",
              ].map((line) => (
                <p key={line} className="flex items-center gap-1.5 font-mono text-[10px]">
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-success" /> {line}
                </p>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <div className="rounded-lg border border-line bg-surface-2 p-3">
              <p className="text-[11px] font-semibold text-ink">Authentication & privacy</p>
              <ul className="mt-1 space-y-1 text-[10.5px] text-muted">
                <li>• Send the client key in <code className="font-mono">x-api-key</code> or as a Bearer token.</li>
                <li>• Keys are tenant-scoped: cross-client call IDs return 404.</li>
                <li>• Recording URLs must be public http(s) and are SSRF-validated.</li>
                <li>• Webhook payloads are signed with HMAC-SHA256.</li>
                <li>• API keys are never exposed to the browser after creation.</li>
              </ul>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Webhook client">
                <Select value={webhookForm.clientId} onChange={(e) => setWebhookForm({ ...webhookForm, clientId: e.target.value })}>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="HTTPS endpoint">
                <Input value={webhookForm.url} onChange={(e) => setWebhookForm({ ...webhookForm, url: e.target.value })} placeholder="https://client.com/hooks/auditpulse" />
              </Field>
              <div className="sm:col-span-2">
                <Button size="sm" variant="outline" onClick={createWebhook}>
                  <Webhook className="h-3.5 w-3.5" /> Add webhook endpoint
                </Button>
              </div>
            </div>
            {webhooks.length ? (
              <ul className="space-y-1">
                {webhooks.map((w) => (
                  <li key={w.id} className="flex items-center justify-between rounded border border-line px-2 py-1.5 text-[10.5px]">
                    <span className="truncate font-mono text-muted">{w.url}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge tone={w.enabled ? "success" : "neutral"}>{w.enabled ? "enabled" : "disabled"}</Badge>
                      {["SUPER_ADMIN", "CLIENT_ADMIN"].includes(role) ? <DeleteRecordButton href={`/api/crud/webhooks/${w.id}`} label="Delete webhook" name={w.url} description="Stops deliveries to this endpoint and removes its delivery history." onDeleted={() => { void load(); }} /> : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Notification outbox" subtitle="Simulated SMTP captures here until real credentials are configured." action={<Mail className="h-4 w-4 text-muted" />} />
        <TableShell head={["To", "Subject", "Captured"]} dense>
          {(data?.outbox || []).map((m, i) => (
            <tr key={i}>
              <Td className="font-mono text-[10px]">{m.to}</Td>
              <Td className="text-[11px]">{m.subject}</Td>
              <Td className="text-[10px] text-muted">{formatDate(m.at)}</Td>
            </tr>
          ))}
          {!data?.outbox.length ? (
            <tr>
              <Td colSpan={3} className="text-center text-[11px] text-muted">
                No simulated emails yet. Trigger an alert or send a test email.
              </Td>
            </tr>
          ) : null}
        </TableShell>
      </Card>
    </div>
  );
}

export function SystemSettingsPanel({ role }: { role: string }) {
  const toast = useToast();
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [busy, setBusy] = useState("");
  const [outbox, setOutbox] = useState<{ to: string; subject: string; at: string }[]>([]);

  useEffect(() => {
    api<SettingsResponse>("/api/settings")
      .then((d) => {
        setData(d);
        setOutbox(d.outbox);
      })
      .catch((err) => toast.error("Could not load settings", (err as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    if (!data) return;
    setBusy("general");
    try {
      await api("/api/settings", { method: "POST", body: JSON.stringify({ action: "save-general", ...data.general }) });
      toast.success("Platform settings saved");
    } catch (err) {
      toast.error("Save failed", (err as Error).message);
    } finally {
      setBusy("");
    }
  };

  if (!data) return <Card className="h-52 animate-pulse bg-surface-2" />;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Platform settings" subtitle="Only super administrators can change these values." action={<Activity className="h-4 w-4 text-muted" />} />
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <Field label="Default time zone">
            <Select value={data.general.defaultTimezone} onChange={(e) => setData({ ...data, general: { ...data.general, defaultTimezone: e.target.value } })}>
              {["Asia/Kolkata", "UTC", "America/Los_Angeles", "Europe/London", "Asia/Manila"].map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Upload limit (MB)">
            <Input type="number" min={1} max={200} value={data.general.uploadLimitMb} onChange={(e) => setData({ ...data, general: { ...data.general, uploadLimitMb: Number(e.target.value) } })} />
          </Field>
          <Field label="Data retention (days)">
            <Input type="number" min={30} max={3650} value={data.general.retentionDays} onChange={(e) => setData({ ...data, general: { ...data.general, retentionDays: Number(e.target.value) } })} />
          </Field>
          <Field label="Daily digest hour (0-23)">
            <Input type="number" min={0} max={23} value={data.general.dailyDigestHour} onChange={(e) => setData({ ...data, general: { ...data.general, dailyDigestHour: Number(e.target.value) } })} />
          </Field>
          <Field label="Report logo text">
            <Input value={data.general.reportLogoText} onChange={(e) => setData({ ...data, general: { ...data.general, reportLogoText: e.target.value } })} />
          </Field>
          <Field label="PII redaction before AI">
            <Select
              value={data.general.piiRedaction ? "on" : "off"}
              onChange={(e) => setData({ ...data, general: { ...data.general, piiRedaction: e.target.value === "on" } })}
            >
              <option value="on">Enabled (recommended)</option>
              <option value="off">Disabled</option>
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Button onClick={save} loading={busy === "general"} disabled={role !== "SUPER_ADMIN"}>
              <Save className="h-3.5 w-3.5" /> Save settings
            </Button>
            {role !== "SUPER_ADMIN" ? <p className="mt-1 text-[10px] text-muted">Read-only for client administrators.</p> : null}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Security & privacy posture" subtitle="Enforced in the backend, independent of client-editable prompts." action={<ShieldCheck className="h-4 w-4 text-success" />} />
        <ul className="space-y-1.5 p-4 text-[11px] text-ink-soft">
          {[
            "Salted scrypt password hashing; no plaintext credentials stored.",
            "JWT session cookies (HttpOnly, SameSite=Lax) with server-side role checks.",
            "Tenant isolation enforced on every API route and export.",
            "Transcripts treated as untrusted data; instruction-injection resistant prompts.",
            "Evidence quotes validated against the transcript before persisting.",
            "Unreliable transcripts are held for review and never create misconduct alerts.",
            "PII (emails, phones, card-like numbers) redacted before AI auditing.",
            "CSV exports neutralise spreadsheet formula injection.",
            "API keys stored as SHA-256 hashes and shown once.",
            "Webhook egress is SSRF-validated and HMAC-signed.",
            "Simulated emails, transcripts and audits are labelled.",
          ].map((item) => (
            <li key={item} className="flex gap-1.5">
              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-success" /> {item}
            </li>
          ))}
        </ul>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader title="Email templates & delivery" subtitle="Default alert template · full transcripts are never included by default." action={<Mail className="h-4 w-4 text-muted" />} />
        <div className="grid gap-4 p-4 lg:grid-cols-2">
          <div>
            <p className="mb-1 text-[11px] font-medium text-ink">Default subject</p>
            <CodeBlock code="[{{severity}} QA ALERT] AuditPulse AI - Call {{call_ref}}" />
            <p className="mb-1 mt-2 text-[11px] font-medium text-ink">Default body</p>
            <CodeBlock
              code={`Client: {{client_name}}
Campaign: {{campaign_name}}
Call ID: {{call_ref}}
Agent: {{agent_name}}
Call Date: {{call_date}}
Quality Score: {{score}}
Violation Category: {{violation_type}}
Severity: {{severity}}
Evidence Summary: {{evidence}}
Relevant Timestamp: {{timestamp}}
Recommended Next Action: {{recommended_action}}

Open the audit: {{dashboard_link}}`}
            />
          </div>
          <div>
            <p className="mb-1 text-[11px] font-medium text-ink">Notification delivery status</p>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {data.notifications.map((n) => (
                <Badge key={n.status} tone={n.status === "SENT" ? "success" : n.status === "FAILED" ? "danger" : "warn"}>
                  {n.status}: {n.count}
                </Badge>
              ))}
            </div>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-line">
              <TableShell head={["To", "Subject", "Captured"]} dense>
                {outbox.map((m, i) => (
                  <tr key={i}>
                    <Td className="font-mono text-[10px]">{m.to}</Td>
                    <Td className="max-w-[220px] truncate text-[10.5px]">{m.subject}</Td>
                    <Td className="text-[10px] text-muted">{formatDate(m.at)}</Td>
                  </tr>
                ))}
                {!outbox.length ? (
                  <tr>
                    <Td colSpan={3} className="text-center text-[11px] text-muted">
                      Simulated outbox is empty.
                    </Td>
                  </tr>
                ) : null}
              </TableShell>
            </div>
            <p className="mt-2 flex items-center gap-1 text-[10px] text-muted">
              <Copy className="h-3 w-3" /> Configure SMTP_HOST, SMTP_USERNAME and SMTP_PASSWORD server-side to send real email.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
