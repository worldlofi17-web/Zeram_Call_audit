"use client";

import { DeleteRecordButton } from "@/components/delete-record-button";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, Pencil, Plus, Search, Trash2, Users2 } from "lucide-react";
import { Badge, Button, Card, CardHeader, Checkbox, EmptyState, Field, Input, Modal, ScoreBadge, Select, StatusBadge, Textarea, cn, formatCurrency, useToast } from "@/components/ui";
import { api, TableShell, Td } from "@/components/forms";
import { MENU_CATALOG, defaultMenuKeysForRole, MENU_KEYS } from "@/lib/navigation";
import type { MenuKey, Role } from "@/db/schema";

type Option = { id: string; name: string };

export type ClientRow = {
  id: string;
  code: string;
  name: string;
  industry: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  address: string | null;
  timezone: string;
  status: string;
  defaultLanguage: string;
  passingScore: number;
  minAudioDurationSeconds?: number | null;
  minSpeechDurationSeconds?: number | null;
  minTranscriptWords?: number | null;
  minAuditCoveragePercent?: number | null;
  skipGeminiForIneligible?: boolean | null;
  saveTranscriptionForSkipped?: boolean | null;
  balanceAmount?: string | number | null;
  currency?: string | null;
  costPerSuccessfulAudit?: string | number | null;
  notes: string | null;
  criticalAlertRecipients: string[];
  ccRecipients: string[];
  dailyReportRecipients: string[];
  weeklyReportRecipients: string[];
};

const emptyClient = {
  name: "",
  industry: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  address: "",
  timezone: "Asia/Kolkata",
  status: "ACTIVE",
  defaultLanguage: "auto",
  passingScore: 80,
  minAudioDurationSeconds: 15,
  minSpeechDurationSeconds: 10,
  minTranscriptWords: 15,
  minAuditCoveragePercent: 70,
  skipGeminiForIneligible: true,
  saveTranscriptionForSkipped: true,
  balanceAmount: "0",
  costPerSuccessfulAudit: "0",
  currency: "INR",
  alertRecipients: "",
  ccRecipients: "",
  dailyRecipients: "",
  weeklyRecipients: "",
  notes: "",
};

function splitList(value: string) {
  return value
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ClientForm({
  initial,
  onDone,
  role,
}: {
  initial?: ClientRow;
  onDone: () => void;
  role: string;
}) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    ...emptyClient,
    ...(initial
      ? {
          name: initial.name,
          industry: initial.industry || "",
          contactName: initial.contactName || "",
          contactEmail: initial.contactEmail || "",
          contactPhone: initial.contactPhone || "",
          address: initial.address || "",
          timezone: initial.timezone,
          status: initial.status,
          defaultLanguage: initial.defaultLanguage,
          passingScore: initial.passingScore,
          minAudioDurationSeconds: initial.minAudioDurationSeconds ?? 15,
          minSpeechDurationSeconds: initial.minSpeechDurationSeconds ?? 10,
          minTranscriptWords: initial.minTranscriptWords ?? 15,
          minAuditCoveragePercent: initial.minAuditCoveragePercent ?? 70,
          skipGeminiForIneligible: initial.skipGeminiForIneligible ?? true,
          saveTranscriptionForSkipped: initial.saveTranscriptionForSkipped ?? true,
          balanceAmount: String(initial.balanceAmount ?? "0"),
          costPerSuccessfulAudit: String(initial.costPerSuccessfulAudit ?? "0"),
          currency: initial.currency || "INR",
          alertRecipients: (initial.criticalAlertRecipients || []).join(", "),
          ccRecipients: (initial.ccRecipients || []).join(", "),
          dailyRecipients: (initial.dailyReportRecipients || []).join(", "),
          weeklyRecipients: (initial.weeklyReportRecipients || []).join(", "),
          notes: initial.notes || "",
        }
      : {}),
  });
  const [error, setError] = useState("");

  const set = (key: keyof typeof form, value: string | number | boolean) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload: Record<string, unknown> = {
        name: form.name,
        industry: form.industry || null,
        contactName: form.contactName || null,
        contactEmail: form.contactEmail || null,
        contactPhone: form.contactPhone || null,
        address: form.address || null,
        timezone: form.timezone,
        status: form.status,
        defaultLanguage: form.defaultLanguage,
        passingScore: Number(form.passingScore),
        minAudioDurationSeconds: Number(form.minAudioDurationSeconds),
        minSpeechDurationSeconds: Number(form.minSpeechDurationSeconds),
        minTranscriptWords: Number(form.minTranscriptWords),
        minAuditCoveragePercent: Number(form.minAuditCoveragePercent),
        skipGeminiForIneligible: form.skipGeminiForIneligible,
        saveTranscriptionForSkipped: form.saveTranscriptionForSkipped,
        costPerSuccessfulAudit: Number(form.costPerSuccessfulAudit || 0),
        currency: form.currency || "INR",
        criticalAlertRecipients: splitList(form.alertRecipients),
        ccRecipients: splitList(form.ccRecipients),
        dailyReportRecipients: splitList(form.dailyRecipients),
        weeklyReportRecipients: splitList(form.weeklyRecipients),
        notes: form.notes || null,
      };
      if (!initial) payload.balanceAmount = Number(form.balanceAmount || 0);
      if (initial) await api(`/api/crud/clients/${initial.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      else await api("/api/crud/clients", { method: "POST", body: JSON.stringify(payload) });
      toast.success(initial ? "Client updated" : "Client onboarded", "Default audit parameters and an active QA prompt were provisioned automatically.");
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form id="client-form" onSubmit={submit} className="space-y-4">
      {error ? <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Company name" required className="sm:col-span-2">
          <Input required value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Acme BPO Pvt Ltd" />
        </Field>
        <Field label="Industry">
          <Input value={form.industry} onChange={(e) => set("industry", e.target.value)} placeholder="Financial services BPO" />
        </Field>
        <Field label="Time zone">
          <Select value={form.timezone} onChange={(e) => set("timezone", e.target.value)}>
            {["Asia/Kolkata", "UTC", "America/Los_Angeles", "America/New_York", "Europe/London", "Asia/Manila", "Asia/Dubai", "Australia/Sydney"].map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Contact person">
          <Input value={form.contactName} onChange={(e) => set("contactName", e.target.value)} />
        </Field>
        <Field label="Contact email">
          <Input type="email" value={form.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} />
        </Field>
        <Field label="Contact phone">
          <Input value={form.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} />
        </Field>
        <Field label="Status">
          <Select value={form.status} onChange={(e) => set("status", e.target.value)} disabled={role !== "SUPER_ADMIN"}>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="SUSPENDED">Suspended</option>
          </Select>
        </Field>
        <Field label="Default call language">
          <Select value={form.defaultLanguage} onChange={(e) => set("defaultLanguage", e.target.value)}>
            <option value="auto">Auto-detect</option>
            <option value="en">English</option>
            <option value="hi">Hindi</option>
            <option value="es">Spanish</option>
            <option value="pt">Portuguese</option>
            <option value="ar">Arabic</option>
          </Select>
        </Field>
        <Field label="Default passing score" hint="Campaigns may override this threshold.">
          <Input type="number" min={0} max={100} value={form.passingScore} onChange={(e) => set("passingScore", Number(e.target.value))} />
        </Field>
        <div className="space-y-3 rounded-lg border border-line bg-surface-2/50 p-3 sm:col-span-2">
          <div>
            <p className="text-xs font-semibold text-ink">Audit eligibility</p>
            <p className="text-[11px] text-muted">Short or incomplete recordings are marked NOT_AUDITABLE and skipped before auditing unless a campaign overrides these values.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Minimum call duration (seconds)" hint="Short recordings filter">
              <Input type="number" min={0} max={3600} value={form.minAudioDurationSeconds} onChange={(e) => set("minAudioDurationSeconds", Number(e.target.value))} />
            </Field>
            <Field label="Minimum speech duration (seconds)" hint="Actual spoken conversation">
              <Input type="number" min={0} max={3600} value={form.minSpeechDurationSeconds} onChange={(e) => set("minSpeechDurationSeconds", Number(e.target.value))} />
            </Field>
            <Field label="Minimum transcript words">
              <Input type="number" min={0} max={10000} value={form.minTranscriptWords} onChange={(e) => set("minTranscriptWords", Number(e.target.value))} />
            </Field>
            <Field label="Minimum audit coverage (%)" hint="Below this, no final score is published and human review is required.">
              <Input type="number" min={0} max={100} value={form.minAuditCoveragePercent} onChange={(e) => set("minAuditCoveragePercent", Number(e.target.value))} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-4">
            <Checkbox label="Skip auditing for ineligible calls" checked={form.skipGeminiForIneligible} onChange={(v) => set("skipGeminiForIneligible", v)} />
            <Checkbox label="Save transcription of skipped calls" checked={form.saveTranscriptionForSkipped} onChange={(v) => set("saveTranscriptionForSkipped", v)} />
          </div>
        </div>
        {role === "SUPER_ADMIN" ? (
          <>
            {initial ? (
              <Field label="Wallet balance (INR)" hint="Recharge from the client's Wallet tab so every change is recorded in the ledger.">
                <Input value={formatCurrency(initial.balanceAmount ?? 0, form.currency || "INR")} readOnly disabled />
              </Field>
            ) : (
              <Field label="Opening wallet balance (INR)" hint="Recorded as the first credit in the wallet ledger.">
                <Input type="number" min={0} step="0.01" value={form.balanceAmount} onChange={(e) => set("balanceAmount", e.target.value)} />
              </Field>
            )}
            <Field label="Audit rate (INR)" hint="The per-call charge covers audit processing.">
              <Input type="number" min={0} step="0.01" value={form.costPerSuccessfulAudit} onChange={(e) => set("costPerSuccessfulAudit", e.target.value)} />
            </Field>
          </>
        ) : null}
        <Field label="Address" className="sm:col-span-2">
          <Input value={form.address} onChange={(e) => set("address", e.target.value)} />
        </Field>
        <Field label="Critical alert recipients" hint="Comma separated emails">
          <Input value={form.alertRecipients} onChange={(e) => set("alertRecipients", e.target.value)} placeholder="qa.manager@client.com, compliance@client.com" />
        </Field>
        <Field label="CC recipients">
          <Input value={form.ccRecipients} onChange={(e) => set("ccRecipients", e.target.value)} />
        </Field>
        <Field label="Daily report recipients">
          <Input value={form.dailyRecipients} onChange={(e) => set("dailyRecipients", e.target.value)} />
        </Field>
        <Field label="Weekly report recipients">
          <Input value={form.weeklyRecipients} onChange={(e) => set("weeklyRecipients", e.target.value)} />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <Textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Onboarding context, compliance constraints, escalation contacts…" />
        </Field>
      </div>
      <div className="flex justify-end gap-2 sm:hidden">
        <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={saving}>{initial ? "Save changes" : "Create client"}</Button>
      </div>
    </form>
  );
}

export function ClientManager({ clients, role }: { clients: ClientRow[]; role: string }) {
  const router = useRouter();
  const toast = useToast();
  const [modal, setModal] = useState<{ open: boolean; client?: ClientRow }>({ open: false });
  const [query, setQuery] = useState("");
  const filtered = clients.filter((c) => `${c.name} ${c.code} ${c.contactEmail || ""}`.toLowerCase().includes(query.toLowerCase()));

  const updateStatus = async (client: ClientRow, status: string) => {
    try {
      await api(`/api/crud/clients/${client.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      toast.success(`Client marked ${status.toLowerCase()}`);
      router.refresh();
    } catch (err) {
      toast.error("Update failed", (err as Error).message);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Clients"
        subtitle="Isolated tenants with their own campaigns, parameters, prompts, alerts and reports."
        action={
          <>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search clients…" className="h-8 w-44 pl-7 text-xs" />
            </div>
            {role === "SUPER_ADMIN" ? (
              <Button size="sm" onClick={() => setModal({ open: true })}>
                <Plus className="h-3.5 w-3.5" /> New client
              </Button>
            ) : null}
          </>
        }
      />
      {filtered.length === 0 ? (
        <EmptyState title="No clients yet" description="Onboard your first BPO client to provision a tenant." icon={<Users2 className="h-5 w-5" />} />
      ) : (
        <TableShell head={["Client", "Status", "Passing score", "Wallet", "Contacts", "Alert recipients", "Actions"]}>
          {filtered.map((client) => (
            <tr key={client.id} className="hover:bg-surface-2/60">
              <Td>
                <div className="flex items-center gap-2">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-soft text-[11px] font-semibold text-brand-ink">
                    {client.name.slice(0, 2).toUpperCase()}
                  </span>
                  <span>
                    <a href={`/clients/${client.id}`} className="block font-medium text-ink hover:text-brand">
                      {client.name}
                    </a>
                    <span className="text-[10px] text-muted">
                      {client.code} · {client.industry || "—"}
                    </span>
                  </span>
                </div>
              </Td>
              <Td>
                <StatusBadge status={client.status} />
              </Td>
              <Td>{client.passingScore}</Td>
              <Td>
                <span className="block text-[11px] font-medium text-ink">{formatCurrency(client.balanceAmount ?? 0, client.currency || "INR")}</span>
                <span className="block text-[10px] text-muted">
                  {Number(client.costPerSuccessfulAudit) > 0 ? `${formatCurrency(client.costPerSuccessfulAudit, client.currency || "INR")} / audit` : "Not metered"}
                </span>
              </Td>
              <Td>
                <span className="block text-[11px]">{client.contactName || "—"}</span>
                <span className="block text-[10px] text-muted">{client.contactEmail || "—"}</span>
              </Td>
              <Td>
                <span className="text-[11px] text-muted">{(client.criticalAlertRecipients || []).length} recipients</span>
              </Td>
              <Td>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" onClick={() => setModal({ open: true, client })} aria-label="Edit client">
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <a href={`/clients/${client.id}`}>
                    <Button variant="outline" size="sm">
                      Open
                    </Button>
                  </a>
                  {role === "SUPER_ADMIN" ? <DeleteRecordButton href={`/api/crud/clients/${client.id}`} label="Delete client" name={client.name} success="Client removed" description="Removes this client from Clients and Wallets and blocks its user and API access. Audit history and the wallet ledger are retained." /> : null}
                  {role === "SUPER_ADMIN" ? (
                    <Select
                      value={client.status}
                      onChange={(e) => updateStatus(client, e.target.value)}
                      className="h-7 w-[104px] text-[11px]"
                      aria-label={`Status for ${client.name}`}
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                      <option value="SUSPENDED">Suspended</option>
                    </Select>
                  ) : null}
                </div>
              </Td>
            </tr>
          ))}
        </TableShell>
      )}
      <Modal
        open={modal.open}
        onClose={() => setModal({ open: false })}
        title={modal.client ? `Edit ${modal.client.name}` : "Onboard a new client"}
        description="Tenant configuration"
        size="xl"
        footer={<div className="hidden sm:flex gap-2"><Button type="button" variant="secondary" onClick={() => setModal({ open: false })}>Cancel</Button><Button type="submit" form="client-form">{modal.client ? "Save changes" : "Create client"}</Button></div>}
      >
        <ClientForm
          role={role}
          initial={modal.client}
          onDone={() => {
            setModal({ open: false });
            router.refresh();
          }}
        />
      </Modal>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Campaigns                                                           */
/* ------------------------------------------------------------------ */

export type CampaignRow = {
  id: string;
  clientId: string;
  name: string;
  description: string | null;
  language: string;
  passingScore: number | null;
  minAudioDurationSeconds?: number | null;
  minSpeechDurationSeconds?: number | null;
  minTranscriptWords?: number | null;
  minAuditCoveragePercent?: number | null;
  skipGeminiForIneligible?: boolean | null;
  saveTranscriptionForSkipped?: boolean | null;
  status: string;
  promptId: string | null;
  clientName?: string | null;
};

export function CampaignManager({
  campaigns,
  clients,
  prompts,
  role,
  defaultClientId,
}: {
  campaigns: CampaignRow[];
  clients: Option[];
  prompts: { id: string; name: string; clientId: string }[];
  role: string;
  defaultClientId?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [modal, setModal] = useState<{ open: boolean; campaign?: CampaignRow }>({ open: false });
  const [form, setForm] = useState({ clientId: defaultClientId || clients[0]?.id || "", name: "", description: "", language: "auto", passingScore: "", minAudioDurationSeconds: "", minSpeechDurationSeconds: "", minTranscriptWords: "", minAuditCoveragePercent: "", skipGeminiForIneligible: "", saveTranscriptionForSkipped: "", promptId: "", status: "ACTIVE" });
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setForm({ clientId: defaultClientId || clients[0]?.id || "", name: "", description: "", language: "auto", passingScore: "", minAudioDurationSeconds: "", minSpeechDurationSeconds: "", minTranscriptWords: "", minAuditCoveragePercent: "", skipGeminiForIneligible: "", saveTranscriptionForSkipped: "", promptId: "", status: "ACTIVE" });
    setModal({ open: true });
  };
  const openEdit = (c: CampaignRow) => {
    setForm({
      clientId: c.clientId,
      name: c.name,
      description: c.description || "",
      language: c.language,
      passingScore: c.passingScore !== null ? String(c.passingScore) : "",
      minAudioDurationSeconds: c.minAudioDurationSeconds != null ? String(c.minAudioDurationSeconds) : "",
      minSpeechDurationSeconds: c.minSpeechDurationSeconds != null ? String(c.minSpeechDurationSeconds) : "",
      minTranscriptWords: c.minTranscriptWords != null ? String(c.minTranscriptWords) : "",
      minAuditCoveragePercent: c.minAuditCoveragePercent != null ? String(c.minAuditCoveragePercent) : "",
      skipGeminiForIneligible: c.skipGeminiForIneligible == null ? "" : String(c.skipGeminiForIneligible),
      saveTranscriptionForSkipped: c.saveTranscriptionForSkipped == null ? "" : String(c.saveTranscriptionForSkipped),
      promptId: c.promptId || "",
      status: c.status,
    });
    setModal({ open: true, campaign: c });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        clientId: form.clientId,
        name: form.name,
        description: form.description || null,
        language: form.language,
        passingScore: form.passingScore ? Number(form.passingScore) : null,
        minAudioDurationSeconds: form.minAudioDurationSeconds ? Number(form.minAudioDurationSeconds) : null,
        minSpeechDurationSeconds: form.minSpeechDurationSeconds ? Number(form.minSpeechDurationSeconds) : null,
        minTranscriptWords: form.minTranscriptWords ? Number(form.minTranscriptWords) : null,
        minAuditCoveragePercent: form.minAuditCoveragePercent ? Number(form.minAuditCoveragePercent) : null,
        skipGeminiForIneligible: form.skipGeminiForIneligible === "" ? null : form.skipGeminiForIneligible === "true",
        saveTranscriptionForSkipped: form.saveTranscriptionForSkipped === "" ? null : form.saveTranscriptionForSkipped === "true",
        promptId: form.promptId || null,
        status: form.status,
      };
      if (modal.campaign) await api(`/api/crud/campaigns/${modal.campaign.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      else await api("/api/crud/campaigns", { method: "POST", body: JSON.stringify(payload) });
      toast.success(modal.campaign ? "Campaign updated" : "Campaign created");
      setModal({ open: false });
      router.refresh();
    } catch (err) {
      toast.error("Could not save campaign", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const canEdit = ["SUPER_ADMIN", "CLIENT_ADMIN"].includes(role);

  return (
    <Card>
      <CardHeader
        title="Campaigns & business processes"
        subtitle="Client-level configuration with campaign overrides for passing scores and prompts."
        action={canEdit ? <Button size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" /> New campaign</Button> : null}
      />
      {campaigns.length === 0 ? (
        <EmptyState title="No campaigns" description="Campaigns group calls by business process and drive scoring thresholds." />
      ) : (
        <TableShell head={["Campaign", "Client", "Language", "Passing score", "Status", "Actions"]}>
          {campaigns.map((c) => (
            <tr key={c.id} className="hover:bg-surface-2/60">
              <Td>
                <span className="font-medium text-ink">{c.name}</span>
                <span className="block text-[10px] text-muted">{c.description || "—"}</span>
              </Td>
              <Td>{c.clientName || clients.find((x) => x.id === c.clientId)?.name || "—"}</Td>
              <Td>{c.language}</Td>
              <Td>{c.passingScore ?? "Client default"}</Td>
              <Td>
                <StatusBadge status={c.status} />
              </Td>
              <Td>
                {canEdit ? (
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" onClick={() => openEdit(c)} aria-label="Edit campaign"><Pencil className="h-3.5 w-3.5" /></Button>
                    {c.status !== "ARCHIVED" ? <DeleteRecordButton href={`/api/crud/campaigns/${c.id}`} label="Delete campaign" name={c.name} success="Campaign archived" description="Archives the campaign and stops new imports into it. Existing calls and audits are retained." /> : null}
                  </div>
                ) : (
                  <span className="text-[11px] text-muted">Read only</span>
                )}
              </Td>
            </tr>
          ))}
        </TableShell>
      )}
      <Modal open={modal.open} onClose={() => setModal({ open: false })} title={modal.campaign ? "Edit campaign" : "Create campaign"} size="lg">
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Client" required>
              <Select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} disabled={Boolean(modal.campaign)}>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Campaign name" required>
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Loan Collection" />
            </Field>
            <Field label="Description" className="sm:col-span-2">
              <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <Field label="Default language">
              <Select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                <option value="auto">Auto-detect</option>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="es">Spanish</option>
                <option value="ar">Arabic</option>
              </Select>
            </Field>
            <Field label="Passing score override" hint="Blank uses the client default">
              <Input type="number" min={0} max={100} value={form.passingScore} onChange={(e) => setForm({ ...form, passingScore: e.target.value })} />
            </Field>
            <Field label="Min call duration override" hint="Blank uses the client default">
              <Input type="number" min={0} max={3600} value={form.minAudioDurationSeconds} onChange={(e) => setForm({ ...form, minAudioDurationSeconds: e.target.value })} />
            </Field>
            <Field label="Min speech duration override" hint="Blank uses the client default">
              <Input type="number" min={0} max={3600} value={form.minSpeechDurationSeconds} onChange={(e) => setForm({ ...form, minSpeechDurationSeconds: e.target.value })} />
            </Field>
            <Field label="Min transcript words override" hint="Blank uses the client default">
              <Input type="number" min={0} max={10000} value={form.minTranscriptWords} onChange={(e) => setForm({ ...form, minTranscriptWords: e.target.value })} />
            </Field>
            <Field label="Min audit coverage override (%)" hint="Blank uses the client default">
              <Input type="number" min={0} max={100} value={form.minAuditCoveragePercent} onChange={(e) => setForm({ ...form, minAuditCoveragePercent: e.target.value })} />
            </Field>
            <Field label="Skip auditing for ineligible calls">
              <Select value={form.skipGeminiForIneligible} onChange={(e) => setForm({ ...form, skipGeminiForIneligible: e.target.value })}>
                <option value="">Use client default</option>
                <option value="true">Yes - skip before auditing</option>
                <option value="false">No - audit anyway</option>
              </Select>
            </Field>
            <Field label="Save transcription of skipped calls">
              <Select value={form.saveTranscriptionForSkipped} onChange={(e) => setForm({ ...form, saveTranscriptionForSkipped: e.target.value })}>
                <option value="">Use client default</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </Select>
            </Field>
            <Field label="Assigned prompt">
              <Select value={form.promptId} onChange={(e) => setForm({ ...form, promptId: e.target.value })}>
                <option value="">Client default prompt</option>
                {prompts
                  .filter((p) => p.clientId === form.clientId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="ACTIVE">Active</option>
                <option value="PAUSED">Paused</option>
                <option value="ARCHIVED">Archived</option>
              </Select>
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModal({ open: false })}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save campaign
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Audit parameters                                                    */
/* ------------------------------------------------------------------ */

export type ParameterRow = {
  id: string;
  clientId: string;
  code: string;
  name: string;
  category: string;
  description: string | null;
  instructions: string | null;
  positiveExamples: string | null;
  negativeExamples: string | null;
  maxScore: number;
  weight: number;
  evaluationType: string;
  criticalViolation: boolean;
  mandatory: boolean;
  alertSeverity: string;
  alertEnabled: boolean;
  displayOrder: number;
  active: boolean;
};

const emptyParam = {
  name: "",
  category: "General",
  description: "",
  instructions: "",
  positiveExamples: "",
  negativeExamples: "",
  maxScore: 10,
  weight: 1,
  evaluationType: "PASS_FAIL",
  criticalViolation: false,
  mandatory: false,
  alertSeverity: "MEDIUM",
  alertEnabled: false,
  active: true,
};

export function ParameterBuilder({ parameters, clientId, role }: { parameters: ParameterRow[]; clientId: string; role: string }) {
  const router = useRouter();
  const toast = useToast();
  const [modal, setModal] = useState<{ open: boolean; param?: ParameterRow }>({ open: false });
  const [form, setForm] = useState({ ...emptyParam });
  const canEdit = ["SUPER_ADMIN", "CLIENT_ADMIN"].includes(role);

  const openCreate = () => {
    setForm({ ...emptyParam });
    setModal({ open: true });
  };
  const openEdit = (p: ParameterRow) => {
    setForm({
      name: p.name,
      category: p.category,
      description: p.description || "",
      instructions: p.instructions || "",
      positiveExamples: p.positiveExamples || "",
      negativeExamples: p.negativeExamples || "",
      maxScore: p.maxScore,
      weight: p.weight,
      evaluationType: p.evaluationType,
      criticalViolation: p.criticalViolation,
      mandatory: p.mandatory,
      alertSeverity: p.alertSeverity,
      alertEnabled: p.alertEnabled,
      active: p.active,
    });
    setModal({ open: true, param: p });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = { ...form, clientId };
      if (modal.param) await api(`/api/crud/audit-parameters/${modal.param.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      else await api("/api/crud/audit-parameters", { method: "POST", body: JSON.stringify(payload) });
      toast.success(modal.param ? "Parameter updated" : "Parameter created", "Historical audits keep their scoring configuration snapshot.");
      setModal({ open: false });
      router.refresh();
    } catch (err) {
      toast.error("Could not save parameter", (err as Error).message);
    }
  };

  const patch = async (p: ParameterRow, body: Record<string, unknown>) => {
    try {
      await api(`/api/crud/audit-parameters/${p.id}`, { method: "PATCH", body: JSON.stringify(body) });
      router.refresh();
    } catch (err) {
      toast.error("Update failed", (err as Error).message);
    }
  };

  const move = async (p: ParameterRow, dir: -1 | 1) => {
    const sorted = [...parameters].sort((a, b) => a.displayOrder - b.displayOrder);
    const idx = sorted.findIndex((x) => x.id === p.id);
    const swap = sorted[idx + dir];
    if (!swap) return;
    await Promise.all([
      api(`/api/crud/audit-parameters/${p.id}`, { method: "PATCH", body: JSON.stringify({ displayOrder: swap.displayOrder }) }),
      api(`/api/crud/audit-parameters/${swap.id}`, { method: "PATCH", body: JSON.stringify({ displayOrder: p.displayOrder }) }),
    ]);
    router.refresh();
  };

  const totalWeight = parameters.filter((p) => p.active).reduce((acc, p) => acc + p.weight, 0);

  return (
    <Card>
      <CardHeader
        title="Dynamic audit parameters"
        subtitle={`${parameters.filter((p) => p.active).length} active · weighted denominator ${Math.round(totalWeight * 10) / 10}`}
        action={canEdit ? <Button size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" /> New parameter</Button> : null}
      />
      {parameters.length === 0 ? (
        <EmptyState title="No parameters configured" description="Create parameters to define how AI audits score this client." />
      ) : (
        <TableShell head={["#", "Parameter", "Type", "Weight", "Max", "Flags", "Active", "Actions"]}>
          {[...parameters]
            .sort((a, b) => a.displayOrder - b.displayOrder)
            .map((p) => (
              <tr key={p.id} className="hover:bg-surface-2/60">
                <Td className="w-10 text-muted">{p.displayOrder}</Td>
                <Td>
                  <span className="font-medium text-ink">{p.name}</span>
                  <span className="block text-[10px] text-muted">
                    {p.code} · {p.category}
                  </span>
                </Td>
                <Td>
                  <Badge tone="neutral">{p.evaluationType.replace(/_/g, " ")}</Badge>
                </Td>
                <Td className="font-mono">{p.weight}</Td>
                <Td className="font-mono">{p.maxScore}</Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {p.criticalViolation ? <Badge tone="danger">Critical</Badge> : null}
                    {p.mandatory ? <Badge tone="warn">Mandatory</Badge> : null}
                    {p.alertEnabled ? <Badge tone="info">Alert {p.alertSeverity}</Badge> : null}
                  </div>
                </Td>
                <Td>
                  {canEdit ? (
                    <button
                      onClick={() => patch(p, { active: !p.active })}
                      className={`relative h-5 w-9 rounded-full transition ${p.active ? "bg-brand" : "bg-line-strong"}`}
                      aria-label={`Toggle ${p.name}`}
                    >
                      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${p.active ? "left-4.5" : "left-0.5"}`} />
                    </button>
                  ) : (
                    <StatusBadge status={p.active ? "ACTIVE" : "INACTIVE"} />
                  )}
                </Td>
                <Td>
                  {canEdit ? (
                    <div className="flex items-center gap-0.5">
                      <Button variant="ghost" size="icon" onClick={() => move(p, -1)} aria-label="Move up">
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => move(p, 1)} aria-label="Move down">
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => openEdit(p)} aria-label="Edit parameter">
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      {p.active ? <DeleteRecordButton href={`/api/crud/audit-parameters/${p.id}`} label="Delete parameter" name={p.name} success="Parameter deactivated" description="Marks this parameter inactive so it is skipped in future audits. Its existing scores and history are retained." /> : null}
                    </div>
                  ) : null}
                </Td>
              </tr>
            ))}
        </TableShell>
      )}
      <Modal open={modal.open} onClose={() => setModal({ open: false })} title={modal.param ? `Edit ${modal.param.name}` : "Create audit parameter"} size="lg">
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Parameter name" required>
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Abusive Language" />
            </Field>
            <Field label="Category">
              <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </Field>
            <Field label="Description">
              <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <Field label="Evaluation type">
              <Select value={form.evaluationType} onChange={(e) => setForm({ ...form, evaluationType: e.target.value })}>
                {["PASS_FAIL", "NUMERIC", "YES_NO", "SEVERITY", "TEXT_FEEDBACK"].map((t) => (
                  <option key={t} value={t}>
                    {t.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Evaluation instructions" className="sm:col-span-2" hint="Be explicit about evidence and speaker attribution rules.">
              <Textarea
                value={form.instructions}
                onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                placeholder="Determine whether the agent used insulting, abusive or threatening language. Return exact evidence with timestamps and distinguish agent speech from customer speech where possible."
              />
            </Field>
            <Field label="Positive examples">
              <Textarea value={form.positiveExamples} onChange={(e) => setForm({ ...form, positiveExamples: e.target.value })} className="min-h-16" />
            </Field>
            <Field label="Negative examples">
              <Textarea value={form.negativeExamples} onChange={(e) => setForm({ ...form, negativeExamples: e.target.value })} className="min-h-16" />
            </Field>
            <Field label="Maximum score">
              <Input type="number" min={1} max={100} value={form.maxScore} onChange={(e) => setForm({ ...form, maxScore: Number(e.target.value) })} />
            </Field>
            <Field label="Weight">
              <Input type="number" min={0.1} max={50} step={0.1} value={form.weight} onChange={(e) => setForm({ ...form, weight: Number(e.target.value) })} />
            </Field>
            <Field label="Alert severity">
              <Select value={form.alertSeverity} onChange={(e) => setForm({ ...form, alertSeverity: e.target.value })}>
                {["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex flex-wrap items-end gap-4 pb-1">
              <Checkbox label="Critical violation" checked={form.criticalViolation} onChange={(v) => setForm({ ...form, criticalViolation: v })} />
              <Checkbox label="Mandatory" checked={form.mandatory} onChange={(v) => setForm({ ...form, mandatory: v })} />
              <Checkbox label="Alert enabled" checked={form.alertEnabled} onChange={(v) => setForm({ ...form, alertEnabled: v })} />
              <Checkbox label="Active" checked={form.active} onChange={(v) => setForm({ ...form, active: v })} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModal({ open: false })}>
              Cancel
            </Button>
            <Button type="submit">Save parameter</Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Users                                                               */
/* ------------------------------------------------------------------ */

export type UserRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  designation: string | null;
  role: string;
  clientId: string | null;
  status: string;
  menuAccess?: MenuKey[] | null;
  lastLoginAt: string | Date | null;
};

export function UserManager({ users, clients, role, currentUserId }: { users: UserRow[]; clients: Option[]; role: string; currentUserId: string }) {
  const router = useRouter();
  const toast = useToast();
  const makeBlank = (clientId = clients[0]?.id || "") => ({
    clientId,
    name: "",
    email: "",
    phone: "",
    designation: "",
    password: "",
    confirmPassword: "",
    role: "VIEWER",
    status: "ACTIVE",
    useRoleDefaults: true,
    menuAccess: defaultMenuKeysForRole("VIEWER") as MenuKey[],
  });
  const [modal, setModal] = useState<{ open: boolean; user?: UserRow }>({ open: false });
  const [form, setForm] = useState(makeBlank);
  const [saving, setSaving] = useState(false);
  const [rightsQuery, setRightsQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ Main: true, Admin: true });

  const openCreate = () => {
    setForm(makeBlank());
    setRightsQuery("");
    setModal({ open: true });
  };
  const openEdit = (u: UserRow) => {
    const defaults = defaultMenuKeysForRole(u.role as Role);
    setForm({
      clientId: u.clientId || clients[0]?.id || "",
      name: u.name,
      email: u.email,
      phone: u.phone || "",
      designation: u.designation || "",
      password: "",
      confirmPassword: "",
      role: u.role,
      status: u.status,
      useRoleDefaults: u.menuAccess == null,
      menuAccess: (u.menuAccess ?? defaults) as MenuKey[],
    });
    setRightsQuery("");
    setModal({ open: true, user: u });
  };

  const changeRole = (next: string) => {
    const allowed = defaultMenuKeysForRole(next as Role);
    setForm((prev) => ({
      ...prev,
      role: next,
      menuAccess: prev.useRoleDefaults ? allowed : prev.menuAccess.filter((key) => allowed.includes(key)),
    }));
  };

  const toggleMenu = (key: MenuKey, checked: boolean) => {
    setForm((prev) => {
      const next = new Set(prev.menuAccess);
      if (checked) next.add(key);
      else next.delete(key);
      return { ...prev, menuAccess: Array.from(next) as MenuKey[] };
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password !== form.confirmPassword) {
      toast.error("Passwords do not match", "Please re-enter the confirmation password.");
      return;
    }
    if (!modal.user && form.password.length < 8) {
      toast.error("Password too short", "Use at least 8 characters for the login password.");
      return;
    }
    setSaving(true);
    try {
      const menuAccess = form.role === "SUPER_ADMIN" || form.useRoleDefaults ? null : form.menuAccess;
      const base = {
        name: form.name,
        email: form.email,
        phone: form.phone || null,
        designation: form.designation || null,
        role: form.role,
        clientId: form.role === "SUPER_ADMIN" ? null : form.clientId || null,
        status: form.status,
        menuAccess,
      };
      if (modal.user) {
        await api(`/api/crud/users/${modal.user.id}`, {
          method: "PATCH",
          body: JSON.stringify(form.password ? { ...base, password: form.password } : base),
        });
      } else {
        await api("/api/crud/users", { method: "POST", body: JSON.stringify({ ...base, password: form.password }) });
      }
      toast.success(modal.user ? "Login updated" : "Login created", "Passwords are stored using salted scrypt hashes.");
      setModal({ open: false });
      router.refresh();
    } catch (err) {
      toast.error("Could not save login", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const roleMenus = MENU_CATALOG.filter((m) => m.roles.includes(form.role as Role));
  const filteredMenus = roleMenus.filter((m) => !rightsQuery.trim() || m.label.toLowerCase().includes(rightsQuery.trim().toLowerCase()));
  const groups = ["Main", "Admin"] as const;

  return (
    <Card>
      <CardHeader
        title="MANAGE USER LOGINS"
        subtitle="Create client credentials, capture contact details and grant only the menu rights each login needs."
        action={<Button size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" /> Add login</Button>}
      />
      <TableShell head={["S.No.", "Name", "Phone no.", "Email", "Designation", "Action"]}>
        {users.length === 0 ? (
          <tr>
            <Td colSpan={6} className="py-10 text-center text-muted">No user logins yet. Add the first login above.</Td>
          </tr>
        ) : (
          users.map((u, index) => (
            <tr key={u.id} className="hover:bg-surface-2/60">
              <Td className="text-[11px] text-muted">{String(index + 1).padStart(2, "0")}</Td>
              <Td>
                <span className="font-medium text-ink">{u.name}</span>
                <span className="block text-[10px] text-muted">
                  {u.role.replace(/_/g, " ")} · {clients.find((c) => c.id === u.clientId)?.name || "Platform"}
                </span>
              </Td>
              <Td className="font-mono text-[11px]">{u.phone || "—"}</Td>
              <Td className="text-[11px]">{u.email}</Td>
              <Td className="text-[11px]">{u.designation || "—"}</Td>
              <Td>
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={u.status} />
                  <Button variant="ghost" size="icon" onClick={() => openEdit(u)} aria-label={`Edit ${u.name}`}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  {u.id !== currentUserId && (role === "SUPER_ADMIN" || (role === "CLIENT_ADMIN" && u.role !== "SUPER_ADMIN")) ? <DeleteRecordButton href={`/api/crud/users/${u.id}`} label="Delete login" name={u.name} success="Login removed" description="Disables sign-in for this user. Their activity and audit history are retained." /> : null}
                </div>
              </Td>
            </tr>
          ))
        )}
      </TableShell>
      <Modal
        open={modal.open}
        onClose={() => setModal({ open: false })}
        title={modal.user ? "Edit user login" : "New user login"}
        description="Client logins are scoped to their workspace. User Rights control which sections appear in the sidebar."
        size="lg"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setModal({ open: false })}>
              Cancel
            </Button>
            <Button type="submit" form="user-login-form" loading={saving}>
              {modal.user ? "Save changes" : "Create login"}
            </Button>
          </>
        }
      >
        <form id="user-login-form" onSubmit={submit} className="space-y-4">
          <Field label="Select Client" required={form.role !== "SUPER_ADMIN"}>
            <Select
              value={form.clientId}
              onChange={(e) => setForm({ ...form, clientId: e.target.value })}
              disabled={form.role === "SUPER_ADMIN" || role !== "SUPER_ADMIN"}
            >
              {form.role === "SUPER_ADMIN" ? <option value="">Platform-wide (all clients)</option> : null}
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required>
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Full name" />
            </Field>
            <Field label="Email Address" required>
              <Input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                disabled={Boolean(modal.user)}
                placeholder="name@company.com"
              />
            </Field>
            <Field label={modal.user ? "Password (leave blank to keep)" : "Password"} required={!modal.user} hint="Minimum 8 characters">
              <Input
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                minLength={modal.user && !form.password ? 0 : 8}
                autoComplete="new-password"
              />
            </Field>
            <Field label="Confirm Password" required={!modal.user}>
              <Input
                type="password"
                value={form.confirmPassword}
                onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                minLength={modal.user && !form.confirmPassword ? 0 : 8}
                autoComplete="new-password"
              />
            </Field>
            <Field label="Phone No">
              <Input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98765 43210" />
            </Field>
            <Field label="Designation">
              <Input value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} placeholder="Quality Analyst" />
            </Field>
            <Field label="Role">
              <Select value={form.role} onChange={(e) => changeRole(e.target.value)}>
                {["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"]
                  .filter((r) => role === "SUPER_ADMIN" || r !== "SUPER_ADMIN")
                  .map((r) => (
                    <option key={r} value={r}>
                      {r.replace(/_/g, " ")}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
              </Select>
            </Field>
          </div>

          {form.role !== "SUPER_ADMIN" ? (
            <div className="overflow-hidden rounded-xl border border-line bg-surface-2">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-3 py-2.5">
                <div>
                  <p className="text-xs font-semibold text-ink">User Rights</p>
                  <p className="text-[10.5px] text-muted">Tick the menus this login may open. Sections are collapsible.</p>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-ink-soft">
                  <input
                    type="checkbox"
                    checked={form.useRoleDefaults}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        useRoleDefaults: e.target.checked,
                        menuAccess: e.target.checked ? defaultMenuKeysForRole(prev.role as Role) : prev.menuAccess,
                      }))
                    }
                  />
                  Use role defaults
                </label>
              </div>
              <div className="p-3">
                {form.role === "CLIENT_ADMIN" && !form.useRoleDefaults && !form.menuAccess.includes("coaching") && (
                  <p className="mb-2 text-xs text-warn">This custom menu hides Coaching. Select Coaching in Main to grant access.</p>
                )}
                <Input value={rightsQuery} onChange={(e) => setRightsQuery(e.target.value)} placeholder="Search rights…" className="mb-2" />
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {groups.map((group) => {
                    const items = filteredMenus.filter((m) => m.group === group);
                    if (!items.length) return null;
                    const selected = items.filter((m) => form.menuAccess.includes(m.key)).length;
                    return (
                      <div key={group} className="overflow-hidden rounded-lg border border-line bg-surface">
                        <div className="flex items-center gap-2 px-3 py-2">
                          <button
                            type="button"
                            onClick={() => setOpenGroups((prev) => ({ ...prev, [group]: !prev[group] }))}
                            aria-expanded={openGroups[group]}
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left text-[11px] font-semibold text-ink"
                          >
                            <span>
                              {group} menu <span className="font-normal text-muted">({selected}/{items.length})</span>
                            </span>
                            <ArrowDown className={cn("h-3.5 w-3.5 shrink-0 text-muted transition-transform", openGroups[group] && "rotate-180")} />
                          </button>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={form.useRoleDefaults}
                              className="rounded border border-line px-1.5 py-0.5 text-[10px] font-medium text-brand hover:bg-brand-soft disabled:opacity-40"
                              onClick={() => {
                                setForm((prev) => ({
                                  ...prev,
                                  menuAccess: Array.from(new Set([...prev.menuAccess, ...items.map((m) => m.key)])) as MenuKey[],
                                }));
                              }}
                            >
                              All
                            </button>
                            <button
                              type="button"
                              disabled={form.useRoleDefaults}
                              className="rounded border border-line px-1.5 py-0.5 text-[10px] font-medium text-muted hover:bg-surface-2 disabled:opacity-40"
                              onClick={() => {
                                const remove = new Set(items.map((m) => m.key));
                                setForm((prev) => ({ ...prev, menuAccess: prev.menuAccess.filter((key) => !remove.has(key)) }));
                              }}
                            >
                              Clear
                            </button>
                          </span>
                        </div>
                        {openGroups[group] ? (
                          <div className="grid gap-1.5 border-t border-line px-3 py-2 sm:grid-cols-2">
                            {items.map((m) => (
                              <label
                                key={m.key}
                                className={cn(
                                  "flex items-center gap-2 rounded-md px-1.5 py-1 text-[11px] text-ink-soft",
                                  form.useRoleDefaults ? "opacity-50" : "hover:bg-surface-2",
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={form.menuAccess.includes(m.key)}
                                  disabled={form.useRoleDefaults}
                                  onChange={(e) => toggleMenu(m.key, e.target.checked)}
                                />
                                {m.label}
                              </label>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  {filteredMenus.length === 0 ? <p className="py-3 text-center text-[11px] text-muted">No rights match “{rightsQuery}”.</p> : null}
                </div>
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-[11px] text-muted">Super Admin always has full platform access.</p>
          )}
        </form>
      </Modal>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Alert rules                                                         */
/* ------------------------------------------------------------------ */

export type RuleRow = {
  id: string;
  clientId: string;
  campaignId: string | null;
  name: string;
  triggerType: string;
  operator: string;
  threshold: number | null;
  severity: string;
  recipients: string[];
  cc: string[];
  enabled: boolean;
  mode: string;
  cooldownMinutes: number;
  requiresApproval: boolean;
};

export function AlertRuleBuilder({
  rules,
  clients,
  campaigns,
  defaultClientId,
  role,
}: {
  rules: RuleRow[];
  clients: Option[];
  campaigns: { id: string; name: string; clientId: string }[];
  defaultClientId?: string;
  role: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [modal, setModal] = useState<{ open: boolean; rule?: RuleRow }>({ open: false });
  const [form, setForm] = useState({
    clientId: defaultClientId || clients[0]?.id || "",
    campaignId: "",
    name: "",
    triggerType: "CRITICAL_VIOLATION",
    operator: "LT",
    threshold: "60",
    severity: "HIGH",
    recipients: "",
    cc: "",
    enabled: true,
    mode: "IMMEDIATE",
    cooldownMinutes: 30,
    requiresApproval: true,
  });

  const openCreate = () => {
    setForm({
      clientId: defaultClientId || clients[0]?.id || "",
      campaignId: "",
      name: "",
      triggerType: "CRITICAL_VIOLATION",
      operator: "LT",
      threshold: "60",
      severity: "HIGH",
      recipients: "",
      cc: "",
      enabled: true,
      mode: "IMMEDIATE",
      cooldownMinutes: 30,
      requiresApproval: true,
    });
    setModal({ open: true });
  };
  const openEdit = (r: RuleRow) => {
    setForm({
      clientId: r.clientId,
      campaignId: r.campaignId || "",
      name: r.name,
      triggerType: r.triggerType,
      operator: r.operator,
      threshold: r.threshold !== null ? String(r.threshold) : "",
      severity: r.severity,
      recipients: r.recipients.join(", "),
      cc: r.cc.join(", "),
      enabled: r.enabled,
      mode: r.mode,
      cooldownMinutes: r.cooldownMinutes,
      requiresApproval: r.requiresApproval,
    });
    setModal({ open: true, rule: r });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        clientId: form.clientId,
        campaignId: form.campaignId || null,
        name: form.name,
        triggerType: form.triggerType,
        operator: form.operator,
        threshold: form.threshold ? Number(form.threshold) : null,
        severity: form.severity,
        recipients: splitList(form.recipients),
        cc: splitList(form.cc),
        enabled: form.enabled,
        mode: form.mode,
        cooldownMinutes: Number(form.cooldownMinutes),
        requiresApproval: form.requiresApproval,
      };
      if (modal.rule) await api(`/api/crud/alert-rules/${modal.rule.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      else await api("/api/crud/alert-rules", { method: "POST", body: JSON.stringify(payload) });
      toast.success(modal.rule ? "Rule updated" : "Alert rule created", "Notifications are de-duplicated per rule, call and cooldown window.");
      setModal({ open: false });
      router.refresh();
    } catch (err) {
      toast.error("Could not save rule", (err as Error).message);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Alert rules"
        subtitle="Immediate or digest notifications, with cooldowns and optional human approval."
        action={
          <Button size="sm" onClick={openCreate} variant={rules.length ? "secondary" : "primary"}>
            <Plus className="h-3.5 w-3.5" /> New rule
          </Button>
        }
      />
      {rules.length === 0 ? (
        <EmptyState title="No alert rules" description="Create a rule such as “QA score below 60 → notify the quality manager”." />
      ) : (
        <TableShell head={["Rule", "Trigger", "Severity", "Mode", "Recipients", "Enabled", "Actions"]}>
          {rules.map((r) => (
            <tr key={r.id} className="hover:bg-surface-2/60">
              <Td>
                <span className="font-medium text-ink">{r.name}</span>
                <span className="block text-[10px] text-muted">{r.campaignId ? campaigns.find((c) => c.id === r.campaignId)?.name || "Campaign" : "All campaigns"}</span>
              </Td>
              <Td>
                <Badge tone="neutral">{r.triggerType.replace(/_/g, " ")}</Badge>
                {r.threshold !== null ? <span className="ml-1 font-mono text-[10px] text-muted">{r.operator} {r.threshold}</span> : null}
              </Td>
              <Td>
                <StatusBadge status={r.severity} />
              </Td>
              <Td>
                <span className="text-[11px]">{r.mode}</span>
                {r.requiresApproval ? <Badge tone="warn" className="ml-1">Approval</Badge> : null}
                <span className="block text-[10px] text-muted">cooldown {r.cooldownMinutes}m</span>
              </Td>
              <Td className="text-[11px]">
                {r.recipients.slice(0, 2).join(", ")}
                {r.recipients.length > 2 ? ` +${r.recipients.length - 2}` : ""}
              </Td>
              <Td>
                <StatusBadge status={r.enabled ? "ACTIVE" : "INACTIVE"} />
              </Td>
              <Td>
                {["SUPER_ADMIN", "CLIENT_ADMIN"].includes(role) ? <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" onClick={() => openEdit(r)} aria-label="Edit rule"><Pencil className="h-3.5 w-3.5" /></Button>
                  <DeleteRecordButton href={`/api/crud/alert-rules/${r.id}`} label="Delete alert rule" name={r.name} description="Stops this rule from generating future alerts. Alerts already created are retained." />
                </div> : null}
              </Td>
            </tr>
          ))}
        </TableShell>
      )}
      <Modal open={modal.open} onClose={() => setModal({ open: false })} title={modal.rule ? "Edit alert rule" : "Create alert rule"} size="lg">
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Rule name" required>
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="QA score below threshold" />
            </Field>
            <Field label="Client" required>
              <Select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} disabled={Boolean(defaultClientId)}>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Campaign">
              <Select value={form.campaignId} onChange={(e) => setForm({ ...form, campaignId: e.target.value })}>
                <option value="">All campaigns</option>
                {campaigns
                  .filter((c) => c.clientId === form.clientId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Trigger">
              <Select value={form.triggerType} onChange={(e) => setForm({ ...form, triggerType: e.target.value })}>
                {[
                  "CRITICAL_VIOLATION",
                  "ABUSIVE_LANGUAGE",
                  "COMPLIANCE_FAILURE",
                  "QA_SCORE_BELOW",
                  "EXCESSIVE_SILENCE",
                  "MANDATORY_FAILURE",
                  "AUDIT_FAILURE",
                  "TRANSCRIPTION_FAILURE",
                  "PROCESSING_FAILURE",
                  "REVIEW_REQUIRED",
                ].map((t) => (
                  <option key={t} value={t}>
                    {t.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Operator">
                <Select value={form.operator} onChange={(e) => setForm({ ...form, operator: e.target.value })}>
                  {["LT", "LTE", "GT", "GTE", "EQ", "CONTAINS"].map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Threshold">
                <Input type="number" value={form.threshold} onChange={(e) => setForm({ ...form, threshold: e.target.value })} />
              </Field>
            </div>
            <Field label="Severity">
              <Select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
                {["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Recipients" className="sm:col-span-2" hint="Comma separated emails">
              <Input value={form.recipients} onChange={(e) => setForm({ ...form, recipients: e.target.value })} placeholder="quality.manager@client.com" />
            </Field>
            <Field label="CC">
              <Input value={form.cc} onChange={(e) => setForm({ ...form, cc: e.target.value })} />
            </Field>
            <Field label="Mode">
              <Select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
                <option value="IMMEDIATE">Immediate</option>
                <option value="DIGEST">Digest</option>
              </Select>
            </Field>
            <Field label="Cooldown (minutes)">
              <Input type="number" min={0} value={form.cooldownMinutes} onChange={(e) => setForm({ ...form, cooldownMinutes: Number(e.target.value) })} />
            </Field>
            <div className="flex flex-wrap items-end gap-4 pb-1">
              <Checkbox label="Enabled" checked={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} />
              <Checkbox label="Human approval required" checked={form.requiresApproval} onChange={(v) => setForm({ ...form, requiresApproval: v })} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModal({ open: false })}>
              Cancel
            </Button>
            <Button type="submit">Save rule</Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}

export function ClientSettingsForm({ client, role }: { client: ClientRow; role: string }) {
  const router = useRouter();
  return (
    <Card>
      <CardHeader title="Client settings" subtitle="Alert recipients, thresholds and reporting contacts for this tenant." />
      <div className="p-4">
        <ClientForm role={role} initial={client} onDone={() => router.refresh()} />
      </div>
    </Card>
  );
}

export function DangerZone({ clientId }: { clientId: string }) {
  const toast = useToast();
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  return (
    <Card className="border-danger/30">
      <CardHeader title="Danger zone" subtitle="Suspending a client immediately blocks all of its users and API keys." />
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              await api(`/api/crud/clients/${clientId}`, { method: "PATCH", body: JSON.stringify({ status: "SUSPENDED" }) });
              toast.success("Client suspended");
              router.refresh();
            }}
          >
            Suspend client
          </Button>
          <Button
            variant="danger"
            disabled={confirm !== "DELETE"}
            onClick={async () => {
              try {
                await api(`/api/crud/clients/${clientId}`, { method: "DELETE" });
                toast.success("Client soft-deleted");
                router.push("/clients");
              } catch (err) {
                toast.error("Delete failed", (err as Error).message);
              }
            }}
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete client
          </Button>
        </div>
        <Field label="Type DELETE to remove the client" hint="Soft delete retains audit history for compliance.">
          <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
      </div>
    </Card>
  );
}

export function DuplicateIcon() {
  return <Copy className="h-3.5 w-3.5" />;
}

export function ScoreHint({ score }: { score: number | null }) {
  return <ScoreBadge score={score} />;
}
