"use client";

import { DeleteRecordButton } from "@/components/delete-record-button";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Link2, Loader2, Play, Search, Upload, X } from "lucide-react";
import { Badge, Button, Card, CardHeader, EmptyState, LinkButton, Modal, Select, StatusBadge, useToast } from "@/components/ui";
import { api, TableShell, Td } from "@/components/forms";
import { formatDate, formatNumber } from "@/components/ui";

type PreviewRow = {
  rowNumber: number;
  valid: boolean;
  errors: string[];
  recordingUrl?: string;
  data: Record<string, string>;
};

type PreviewResponse = {
  requestId: string;
  fileName: string;
  fileSize: number;
  headers: string[];
  mapping: Record<string, string>;
  targets: { key: string; label: string; required: boolean; description?: string }[];
  preview: PreviewRow[];
  summary: { total: number; valid: number; invalid: number; recordingUrls: number; duplicates: number };
  eligibleCalls: { rowNumber: number; recordingUrl: string; externalCallId: string | null }[];
  invalidRows: PreviewRow[];
  duplicates: { rowNumber: number; duplicateOfRow: number }[];
};

type HistoryRow = {
  id: string;
  fileName: string;
  clientName: string | null;
  campaignName: string | null;
  totalRows: number;
  importedRows: number;
  invalidRows: number;
  status: string;
  createdAt: string | Date;
};

export function UploadWizard({
  clients: initialClients,
  campaigns: initialCampaigns,
  history,
  role,
}: {
  clients: { id: string; name: string }[];
  campaigns: { id: string; name: string; clientId: string }[];
  history: HistoryRow[];
  role: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [clients, setClients] = useState(initialClients);
  const [campaigns, setCampaigns] = useState(initialCampaigns);
  const [clientId, setClientId] = useState(initialClients[0]?.id || "");
  const [campaignId, setCampaignId] = useState(initialCampaigns.find((c) => c.clientId === (initialClients[0]?.id || ""))?.id || "");
  const [newClientName, setNewClientName] = useState("");
  const [newCampaignName, setNewCampaignName] = useState("");
  const [creating, setCreating] = useState<"" | "client" | "campaign">("");
  const [auditLimit, setAuditLimit] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [selectedRow, setSelectedRow] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ imported: number; duplicateRows?: number } | null>(null);

  const clientCampaigns = campaigns.filter((c) => c.clientId === clientId);
  const canManageClients = role === "SUPER_ADMIN";

  const createClient = async () => {
    const name = newClientName.trim();
    if (name.length < 2) {
      toast.error("Client name is too short", "Enter at least 2 characters.");
      return;
    }
    setCreating("client");
    try {
      const created = await api<{ id: string; name: string }>("/api/crud/clients", { method: "POST", body: JSON.stringify({ name }) });
      setClients((prev) => [...prev, { id: created.id, name: created.name }].sort((a, b) => a.name.localeCompare(b.name)));
      setClientId(created.id);
      setCampaignId("");
      setPreview(null);
      setFile(null);
      setNewClientName("");
      toast.success("Client created", "Default audit parameters and an active QA prompt were provisioned.");
      router.refresh();
    } catch (err) {
      toast.error("Could not create client", (err as Error).message);
    } finally {
      setCreating("");
    }
  };

  const createCampaign = async () => {
    const name = newCampaignName.trim();
    if (!clientId) {
      toast.error("Select a client first");
      return;
    }
    if (name.length < 2) {
      toast.error("Campaign name is too short", "Enter at least 2 characters.");
      return;
    }
    setCreating("campaign");
    try {
      const created = await api<{ id: string; name: string; clientId: string }>("/api/crud/campaigns", {
        method: "POST",
        body: JSON.stringify({ clientId, name }),
      });
      setCampaigns((prev) => [...prev, { id: created.id, name: created.name, clientId: created.clientId }]);
      setCampaignId(created.id);
      setPreview(null);
      setFile(null);
      setNewCampaignName("");
      toast.success("Campaign created");
      router.refresh();
    } catch (err) {
      toast.error("Could not create campaign", (err as Error).message);
    } finally {
      setCreating("");
    }
  };

  const runPreview = async (f: File, mapOverride?: Record<string, string>) => {
    if (!clientId) {
      toast.error("Select a client first");
      return;
    }
    setLoading(true);
    setPreview(null);
    try {
      const form = new FormData();
      form.append("file", f);
      form.append("clientId", clientId);
      if (mapOverride) form.append("mapping", JSON.stringify(mapOverride));
      const data = await api<PreviewResponse>("/api/uploads/preview", { method: "POST", body: form });
      setPreview(data);
      setMapping(data.mapping);
      toast.success("File parsed", `${data.summary.total} rows detected. Review the mapping before importing.`);
    } catch (err) {
      toast.error("Could not read file", (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleFile = (f: File | null | undefined) => {
    if (!f || loading || importing) return;
    if (!/\.(xlsx|csv)$/i.test(f.name)) {
      toast.error("Unsupported file", "Upload an .xlsx or .csv file.");
      return;
    }
    setFile(f);
    setAuditLimit("");
    setIdentifier("");
    setSelectedRow("");
    setResult(null);
    void runPreview(f);
  };

  const remap = async (target: string, header: string) => {
    const next = { ...mapping };
    if (header) next[target] = header;
    else delete next[target];
    setMapping(next);
    setSelectedRow("");
    if (file) await runPreview(file, next);
  };

  const commit = async () => {
    if (!file || !preview || !selectedCount || importing) return;
    setImporting(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("clientId", clientId);
      form.append("campaignId", campaignId);
      form.append("mapping", JSON.stringify(mapping));
      form.append("auditLimit", String(selectedCount));
      if (lookup && specificCall) {
        form.append("callIdentifier", lookup);
        form.append("selectedRow", String(specificCall.rowNumber));
      }
      form.append("requestId", preview.requestId);
      const data = await api<{ imported: number; duplicateRows?: number }>("/api/uploads/commit", {
        method: "POST",
        body: form,
      });
      setResult(data);
      setConfirming(false);
      if (data.duplicateRows) {
        toast.info(`${data.imported} calls queued`, `${data.duplicateRows} duplicate recording URLs were skipped.`);
      } else {
        toast.success(`${data.imported} calls queued`);
      }
      router.refresh();
    } catch (err) {
      toast.error("Import failed", (err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  const downloadFailed = () => {
    const rows = preview?.invalidRows || [];
    if (!rows.length) return;
    const header = ["row_number", "issues", "recording_url", ...(preview?.headers || [])];
    const csv = [
      header.join(","),
      ...rows.map((r) =>
        [r.rowNumber, r.errors.join("; "), r.recordingUrl || "", ...(preview?.headers || []).map((h) => r.data[h] || "")]
          .map((c) => `"${String(c).replace(/"/g, '""')}"`)
          .join(","),
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `auditpulse-failed-rows-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const lookup = identifier.trim();
  const matches = lookup ? (preview?.eligibleCalls ?? []).filter(
    (call) => call.recordingUrl === lookup || call.externalCallId === lookup,
  ) : [];
  const specificCall = matches.length === 1 ? matches[0] : matches.find((call) => String(call.rowNumber) === selectedRow);
  const requestedLimit = Number(auditLimit);
  const eligibleCount = preview?.summary.valid ?? 0;
  const validCount = Number.isInteger(requestedLimit) && requestedLimit >= 1 && requestedLimit <= eligibleCount;
  const selectedCount = lookup ? Number(Boolean(specificCall)) : validCount ? requestedLimit : 0;
  const details = (preview?.targets ?? []).filter((target) => [
    "external_call_id", "agent_name", "agent_id", "call_date", "duration", "disposition",
  ].includes(target.key) && mapping[target.key]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Import calls for audit" subtitle="Upload a spreadsheet, review the recordings, and choose which calls to audit." />
        <div className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs font-medium text-ink-soft">Client *</span>
              <Select
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  const first = campaigns.find((c) => c.clientId === e.target.value);
                  setCampaignId(first?.id || "");
                  setPreview(null);
                  setFile(null);
                }}
                disabled={clients.length === 0 || loading || importing}
              >
                {clients.length === 0 ? <option value="">No clients yet</option> : null}
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-ink-soft">Campaign *</span>
              <Select
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                disabled={clientCampaigns.length === 0 || importing}
              >
                <option value="">{clientCampaigns.length === 0 ? "No campaigns yet" : "Select a campaign"}</option>
                {clientCampaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </label>
          </div>

          {clients.length === 0 ? (
            canManageClients ? (
              <div className="rounded-lg border border-brand/25 bg-brand-soft/40 p-3">
                <p className="mb-2 text-[11px] font-medium text-brand-ink">Create your first client to start uploading</p>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={newClientName}
                    onChange={(e) => setNewClientName(e.target.value)}
                    placeholder="Client / organisation name"
                    className="h-8 min-w-[220px] flex-1 rounded-lg border border-line bg-surface px-2.5 text-xs text-ink outline-none focus:border-brand"
                  />
                  <Button size="sm" variant="secondary" loading={creating === "client"} disabled={loading || importing} onClick={createClient}>
                    Create client
                  </Button>
                </div>
              </div>
            ) : (
              <p className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-[11px] text-muted">
                No client is assigned to your account yet. Ask a super admin to create one before uploading.
              </p>
            )
          ) : clientCampaigns.length === 0 ? (
            <div className="rounded-lg border border-brand/25 bg-brand-soft/40 p-3">
              <p className="mb-2 text-[11px] font-medium text-brand-ink">This client has no campaign yet</p>
              <div className="flex flex-wrap gap-2">
                <input
                  value={newCampaignName}
                  onChange={(e) => setNewCampaignName(e.target.value)}
                  placeholder="Campaign / process name"
                  className="h-8 min-w-[220px] flex-1 rounded-lg border border-line bg-surface px-2.5 text-xs text-ink outline-none focus:border-brand"
                />
                <Button size="sm" variant="secondary" loading={creating === "campaign"} disabled={loading || importing} onClick={createCampaign}>
                  Create campaign
                </Button>
              </div>
            </div>
          ) : null}

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
            className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${
              dragging ? "border-brand bg-brand-soft/40" : "border-brand/30 bg-linear-to-br from-brand-soft/65 to-surface-2/80"
            }`}
          >
            <span className="grid h-12 w-12 place-items-center rounded-xl border border-brand/20 bg-surface text-brand shadow-sm shadow-sm">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            </span>
            <p className="text-sm font-medium text-ink">{file ? file.name : "Drag & drop your call file"}</p>
            <p className="text-[11px] text-muted">.xlsx or .csv · recording_url is the only mandatory column · max 20,000 rows</p>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="secondary" disabled={loading || importing} onClick={() => inputRef.current?.click()}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> Choose file
              </Button>
              <LinkButton size="sm" variant="outline" href="/api/uploads/template">
                <Download className="h-3.5 w-3.5" /> Sample template
              </LinkButton>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => {
                handleFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>

          {preview ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-live="polite">
                {[
                  { label: "Rows in file", value: preview.summary.total, icon: FileSpreadsheet, color: "bg-surface-2 text-ink-soft" },
                  { label: "Valid recording URLs", value: preview.summary.recordingUrls, icon: Link2, color: "bg-brand-soft text-brand-ink" },
                  { label: "Ready to audit", value: preview.summary.valid, icon: CheckCircle2, color: "bg-success-soft text-success" },
                  { label: "Rows with issues", value: preview.summary.invalid, icon: AlertCircle, color: "bg-warn-soft text-warn" },
                ].map(({ label, value, icon: Icon, color }) => (
                  <div key={label} className="rounded-xl border border-line bg-surface p-3 shadow-sm sm:p-4">
                    <Icon aria-hidden="true" className={"mb-3 box-content h-4 w-4 rounded-lg p-2 " + color} />
                    <p className="text-2xl font-semibold tracking-tight text-ink">{formatNumber(value)}</p>
                    <p className="mt-1 text-xs text-muted">{label}</p>
                  </div>
                ))}
              </div>

              {preview.summary.duplicates > 0 ? (
                <div className="rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[11px] text-warn">
                  {preview.summary.duplicates} {preview.summary.duplicates === 1 ? "row repeats" : "rows repeat"} a recording URL within this file. Only the first occurrence is imported. Recordings already imported for this client are also skipped when you confirm.
                </div>
              ) : (
                <p className="text-[11px] text-muted">
                  Preview is a format check. Recordings already imported for this client are detected and skipped when you confirm.
                </p>
              )}

              <details className="rounded-xl border border-line bg-surface-2/40 p-3">
                <summary className="cursor-pointer text-sm font-medium text-ink">Column mapping <span className="ml-2 text-xs font-normal text-muted">{Object.keys(mapping).length} mapped</span></summary>
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {preview.targets.map((t) => (
                    <label key={t.key} className="space-y-1">
                      <span className="text-[11px] font-medium text-ink-soft">
                        {t.label} {t.required ? <span className="text-danger">*</span> : null}
                      </span>
                      <Select disabled={importing} value={mapping[t.key] || ""} onChange={(e) => remap(t.key, e.target.value)} className="h-8 text-xs">
                        <option value="">— Not mapped —</option>
                        {preview.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ))}
                </div>
              </details>

              <div className="overflow-hidden rounded-xl border border-line">
                <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2/40 px-4 py-3">
                  <h3 className="text-sm font-semibold text-ink">Spreadsheet preview</h3>
                  <span className="text-xs text-muted">First {preview.preview.length} rows</span>
                </div>
                <TableShell head={["Row", "Recording URL", ...details.map((field) => field.label), "Status", "Issues"]} dense>
                  {preview.preview.map((row) => (
                    <tr key={row.rowNumber}>
                      <Td className="text-muted">{row.rowNumber}</Td>
                      <Td className="max-w-[280px] truncate font-mono text-[10px]">{row.recordingUrl || "—"}</Td>
                      {details.map((field) => <Td key={field.key} className="max-w-40 truncate">{row.data[mapping[field.key]] || "\u2014"}</Td>)}
                      <Td>{row.valid ? <Badge tone="success">Ready</Badge> : <Badge tone="danger">Invalid</Badge>}</Td>
                      <Td className="max-w-[320px] text-[10px] text-muted">
                        {row.errors.join("; ") || "—"}
                      </Td>
                    </tr>
                  ))}
                </TableShell>
              </div>

              {preview.invalidRows.length ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2">
                  <p className="flex items-center gap-1.5 text-[11px] text-warn">
                    <AlertCircle className="h-3.5 w-3.5" /> {preview.invalidRows.length} invalid rows will be skipped.
                  </p>
                  <Button size="sm" variant="outline" onClick={downloadFailed}>
                    <Download className="h-3 w-3" /> Failed row report
                  </Button>
                </div>
              ) : null}

              {result ? (
                <div className="flex items-start gap-2 rounded-lg border border-success/30 bg-success-soft px-3 py-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-success" />
                  <div className="flex-1">
                    <p className="text-xs font-semibold text-success">
                      {result.imported ? `${result.imported} ${result.imported === 1 ? "call" : "calls"} imported and queued` : "No new calls imported"}
                    </p>
                    <p className="text-[11px] text-muted">
                      {result.duplicateRows ? `${result.duplicateRows} duplicate recording ${result.duplicateRows === 1 ? "URL was" : "URLs were"} already imported and skipped. ` : ""}
                      {result.imported
                        ? "Processing runs automatically. A popup will tell you when transcription and auditing finish, or open the Processing Queue to watch progress."
                        : "Choose a different file or a recording that has not been imported yet."}
                    </p>
                  </div>
                  {result.imported ? (
                    <LinkButton size="sm" variant="outline" href="/queue">
                      <Play className="h-3 w-3" /> Go to queue
                    </LinkButton>
                  ) : null}
                </div>
              ) : (
                <section className="overflow-hidden rounded-xl border border-brand/25 bg-surface shadow-sm">
                  <div className="border-b border-brand/15 bg-brand-soft/45 px-4 py-3 sm:px-5">
                    <h3 className="text-base font-semibold text-ink">Choose calls to audit</h3>
                    <p className="mt-0.5 text-xs text-muted">{formatNumber(eligibleCount)} calls are ready from this spreadsheet.</p>
                  </div>
                  <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
                    <label className="space-y-1.5">
                      <span className="text-sm font-medium text-ink">How many calls do you want to audit?</span>
                      <input type="number" min={1} max={eligibleCount} step={1} value={auditLimit} disabled={Boolean(lookup) || !eligibleCount || importing} onChange={(e) => setAuditLimit(e.target.value)} placeholder={eligibleCount ? "Enter a number" : "No calls available"} className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-brand disabled:opacity-50" />
                      <span className="block text-xs text-muted">{auditLimit && !lookup && !validCount ? "Enter a whole number between 1 and " + eligibleCount + "." : "Calls are taken in spreadsheet order."}</span>
                    </label>
                    <div className="space-y-1.5">
                      <label htmlFor="specific-call" className="block text-sm font-medium text-ink">Audit a specific call <span className="font-normal text-muted">(optional)</span></label>
                      <div className="relative">
                        <Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-muted" />
                        <input id="specific-call" type="text" value={identifier} disabled={!eligibleCount || importing} onChange={(e) => { setIdentifier(e.target.value); setSelectedRow(""); }} placeholder="Paste a recording URL or external call ID" className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm text-ink outline-none focus:border-brand disabled:opacity-50" />
                      </div>
                      <p aria-live="polite" className="text-xs text-muted">{lookup ? specificCall ? "Selected spreadsheet row " + specificCall.rowNumber + "." : matches.length ? "Multiple rows match. Choose the one to audit." : "No audit-ready call matches this URL or ID." : "A specific call takes priority over the audit count."}</p>
                      {matches.length > 1 ? (
                        <Select aria-label="Matching spreadsheet row" disabled={importing} value={selectedRow} onChange={(e) => setSelectedRow(e.target.value)}>
                          <option value="">Choose a matching row</option>
                          {matches.map((call) => <option key={call.rowNumber} value={call.rowNumber}>Row {call.rowNumber}{call.externalCallId ? " \u00b7 " + call.externalCallId : ""}</option>)}
                        </Select>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-2/55 px-4 py-3 sm:px-5">
                    <Button variant="ghost" disabled={importing} onClick={() => { setPreview(null); setFile(null); }}><X className="h-4 w-4" /> Clear file</Button>
                    <Button disabled={!selectedCount || !campaignId} onClick={() => setConfirming(true)}><Play className="h-4 w-4" /> Review audit selection</Button>
                  </div>
                </section>
              )}
            </>
          ) : null}
        </div>
      </Card>

      <Modal open={confirming} onClose={() => { if (!importing) setConfirming(false); }} title="Confirm audit selection" footer={<>
        <Button variant="outline" disabled={importing} onClick={() => setConfirming(false)}>Back</Button>
        <Button loading={importing} disabled={!selectedCount} onClick={commit}>Confirm and queue</Button>
      </>}>
        <p className="text-sm text-ink">{formatNumber(selectedCount)} {selectedCount === 1 ? "call will" : "calls will"} be queued from <strong>{preview?.fileName}</strong>.</p>
        {lookup && specificCall ? <p className="mt-2 text-xs text-muted">Spreadsheet row {specificCall.rowNumber}{specificCall.externalCallId ? " \u00b7 " + specificCall.externalCallId : ""}</p> : null}
      </Modal>

      <Card>
        <CardHeader title="Upload history" />
        {history.length === 0 ? (
          <EmptyState title="No uploads yet" description="Your first import will appear here with row-level results." />
        ) : (
          <TableShell head={["File", "Client / campaign", "Rows", "Imported", "Invalid", "Status", "Uploaded", ...(["SUPER_ADMIN", "CLIENT_ADMIN"].includes(role) ? ["Actions"] : [])]}>
            {history.map((h) => (
              <tr key={h.id} className="hover:bg-surface-2/60">
                <Td className="max-w-[220px] truncate font-medium text-ink">{h.fileName}</Td>
                <Td>
                  <span className="block text-[11px]">{h.clientName || "—"}</span>
                  <span className="text-[10px] text-muted">{h.campaignName || "—"}</span>
                </Td>
                <Td>{h.totalRows}</Td>
                <Td className="text-success">{h.importedRows}</Td>
                <Td className="text-danger">{h.invalidRows}</Td>
                <Td>
                  <StatusBadge status={h.status} />
                </Td>
                <Td className="text-[11px] text-muted">{formatDate(h.createdAt)}</Td>
                {["SUPER_ADMIN", "CLIENT_ADMIN"].includes(role) ? <Td><DeleteRecordButton href={`/api/crud/upload-batches/${h.id}`} label="Delete upload history" name={h.fileName} description="Removes this batch from upload history. Its calls and queued audits are retained." /></Td> : null}
              </tr>
            ))}
          </TableShell>
        )}
      </Card>
    </div>
  );
}
