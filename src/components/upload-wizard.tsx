"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Play, Upload, X } from "lucide-react";
import { Badge, Button, Card, CardHeader, EmptyState, LinkButton, ProgressBar, Select, StatusBadge, useToast } from "@/components/ui";
import { api, TableShell, Td } from "@/components/forms";
import { formatDate, formatNumber } from "@/components/ui";

type PreviewRow = {
  rowNumber: number;
  valid: boolean;
  errors: string[];
  duplicates: string[];
  recordingUrl?: string;
  data: Record<string, string>;
};

type PreviewResponse = {
  fileName: string;
  fileSize: number;
  headers: string[];
  mapping: Record<string, string>;
  targets: { key: string; label: string; required: boolean; description?: string }[];
  preview: PreviewRow[];
  summary: { total: number; valid: number; invalid: number; duplicates: number };
  invalidRows: PreviewRow[];
};

type HistoryRow = {
  id: string;
  fileName: string;
  clientName: string | null;
  campaignName: string | null;
  totalRows: number;
  importedRows: number;
  duplicateRows: number;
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
  const [auditLimit, setAuditLimit] = useState("10");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ imported: number; summary: PreviewResponse["summary"] } | null>(null);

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
    if (!f) return;
    if (!/\.(xlsx|csv|xls)$/i.test(f.name)) {
      toast.error("Unsupported file", "Upload an .xlsx or .csv file.");
      return;
    }
    setFile(f);
    setResult(null);
    void runPreview(f);
  };

  const remap = async (target: string, header: string) => {
    const next = { ...mapping };
    if (header) next[target] = header;
    else delete next[target];
    setMapping(next);
    if (file) await runPreview(file, next);
  };

  const commit = async () => {
    if (!file || !preview) return;
    setImporting(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("clientId", clientId);
      form.append("campaignId", campaignId);
      form.append("mapping", JSON.stringify(mapping));
      form.append("auditLimit", auditLimit || "0");
      const data = await api<{ imported: number; summary: PreviewResponse["summary"]; duplicateFile?: boolean; message?: string }>("/api/uploads/commit", {
        method: "POST",
        body: form,
      });
      setResult({ imported: data.imported, summary: data.summary });
      toast.success(data.duplicateFile ? "File already imported" : `${data.imported} calls queued`, data.message || "Persistent processing jobs created. The worker processes them independently.");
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
        [r.rowNumber, [...r.errors, ...r.duplicates].join("; "), r.recordingUrl || "", ...(preview?.headers || []).map((h) => r.data[h] || "")]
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

  const progress = useMemo(() => {
    if (!preview || preview.summary.total === 0) return 0;
    if (result) return 100;
    return 15;
  }, [preview, result]);

  const requestedLimit = Math.max(0, Math.floor(Number(auditLimit) || 0));
  const selectedCount = preview ? (requestedLimit > 0 ? Math.min(requestedLimit, preview.summary.valid) : preview.summary.valid) : 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Upload call metadata" subtitle="Pick a client and campaign, upload your file, set how many calls to audit, then import." />
        <div className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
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
                disabled={clients.length === 0}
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
                disabled={clientCampaigns.length === 0}
              >
                <option value="">{clientCampaigns.length === 0 ? "No campaigns yet" : "Select a campaign"}</option>
                {clientCampaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-ink-soft">How many calls to audit?</span>
              <input
                type="number"
                min={1}
                max={20000}
                value={auditLimit}
                onChange={(e) => setAuditLimit(e.target.value)}
                placeholder="All calls"
                className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-sm text-ink outline-none focus:border-brand"
              />
              <span className="block text-[10px] text-muted">First N valid calls are imported and audited. Leave blank to audit all.</span>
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
                  <Button size="sm" variant="secondary" loading={creating === "client"} onClick={createClient}>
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
                <Button size="sm" variant="secondary" loading={creating === "campaign"} onClick={createCampaign}>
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
              dragging ? "border-brand bg-brand-soft/40" : "border-line-strong bg-surface-2/60"
            }`}
          >
            <span className="grid h-10 w-10 place-items-center rounded-full bg-surface text-brand shadow-sm">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            </span>
            <p className="text-sm font-medium text-ink">{file ? file.name : "Drag & drop your call file"}</p>
            <p className="text-[11px] text-muted">.xlsx or .csv · recording_url is the only mandatory column · max 20,000 rows</p>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => inputRef.current?.click()}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> Choose file
              </Button>
              <LinkButton size="sm" variant="outline" href="/api/uploads/template">
                <Download className="h-3.5 w-3.5" /> Sample template
              </LinkButton>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.csv,.xls"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
          </div>

          {preview ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: "Rows detected", value: preview.summary.total, tone: "neutral" as const },
                  { label: "Will be audited", value: selectedCount, tone: "success" as const },
                  { label: "Duplicates", value: preview.summary.duplicates, tone: "warn" as const },
                  { label: "Invalid", value: preview.summary.invalid, tone: "danger" as const },
                ].map((s) => (
                  <div key={s.label} className="rounded-lg border border-line bg-surface-2 p-2.5">
                    <p className="text-[10px] uppercase tracking-wide text-muted">{s.label}</p>
                    <p className="text-lg font-semibold text-ink">{formatNumber(s.value)}</p>
                  </div>
                ))}
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-ink">Column mapping</h4>
                  <span className="text-[10px] text-muted">Auto-mapped from your headers · adjust as needed</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {preview.targets.map((t) => (
                    <label key={t.key} className="space-y-1">
                      <span className="text-[11px] font-medium text-ink-soft">
                        {t.label} {t.required ? <span className="text-danger">*</span> : null}
                      </span>
                      <Select value={mapping[t.key] || ""} onChange={(e) => remap(t.key, e.target.value)} className="h-8 text-xs">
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
              </div>

              <div className="overflow-hidden rounded-lg border border-line">
                <TableShell head={["Row", "Recording URL", "Validity", "Issues"]} dense>
                  {preview.preview.map((row) => (
                    <tr key={row.rowNumber}>
                      <Td className="text-muted">{row.rowNumber}</Td>
                      <Td className="max-w-[280px] truncate font-mono text-[10px]">{row.recordingUrl || "—"}</Td>
                      <Td>{row.valid && !row.duplicates.length ? <Badge tone="success">Ready</Badge> : row.duplicates.length ? <Badge tone="warn">Duplicate</Badge> : <Badge tone="danger">Invalid</Badge>}</Td>
                      <Td className="max-w-[320px] text-[10px] text-muted">
                        {[...row.errors, ...row.duplicates].join("; ") || "—"}
                      </Td>
                    </tr>
                  ))}
                </TableShell>
              </div>

              {preview.invalidRows.length ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2">
                  <p className="flex items-center gap-1.5 text-[11px] text-warn">
                    <AlertCircle className="h-3.5 w-3.5" /> {preview.invalidRows.length} rows will be skipped (invalid or duplicate).
                  </p>
                  <Button size="sm" variant="outline" onClick={downloadFailed}>
                    <Download className="h-3 w-3" /> Failed row report
                  </Button>
                </div>
              ) : null}

              <ProgressBar
                value={progress}
                label={result ? "Import complete" : `${selectedCount} of ${preview.summary.valid} valid calls will be audited`}
                tone={result ? "success" : "brand"}
              />

              {result ? (
                <div className="flex items-start gap-2 rounded-lg border border-success/30 bg-success-soft px-3 py-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-success" />
                  <div className="flex-1">
                    <p className="text-xs font-semibold text-success">{result.imported} calls imported and queued</p>
                    <p className="text-[11px] text-muted">
                      Processing runs automatically. A popup will tell you when transcription and auditing finish, or open the Processing Queue to watch progress.
                    </p>
                  </div>
                  <LinkButton size="sm" variant="outline" href="/queue">
                    <Play className="h-3 w-3" /> Go to queue
                  </LinkButton>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setPreview(null);
                      setFile(null);
                    }}
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </Button>
                  <Button onClick={commit} loading={importing} disabled={!selectedCount || !campaignId}>
                    <Upload className="h-3.5 w-3.5" /> Import &amp; audit {selectedCount} calls
                  </Button>
                </div>
              )}
            </>
          ) : null}
        </div>
      </Card>

      <Card>
        <CardHeader title="Upload history" subtitle="Client-scoped batches with idempotency keys to prevent accidental re-processing." />
        {history.length === 0 ? (
          <EmptyState title="No uploads yet" description="Your first import will appear here with row-level results." />
        ) : (
          <TableShell head={["File", "Client / campaign", "Rows", "Imported", "Duplicates", "Invalid", "Status", "Uploaded"]}>
            {history.map((h) => (
              <tr key={h.id} className="hover:bg-surface-2/60">
                <Td className="max-w-[220px] truncate font-medium text-ink">{h.fileName}</Td>
                <Td>
                  <span className="block text-[11px]">{h.clientName || "—"}</span>
                  <span className="text-[10px] text-muted">{h.campaignName || "—"}</span>
                </Td>
                <Td>{h.totalRows}</Td>
                <Td className="text-success">{h.importedRows}</Td>
                <Td className="text-warn">{h.duplicateRows}</Td>
                <Td className="text-danger">{h.invalidRows}</Td>
                <Td>
                  <StatusBadge status={h.status} />
                </Td>
                <Td className="text-[11px] text-muted">{formatDate(h.createdAt)}</Td>
              </tr>
            ))}
          </TableShell>
        )}
      </Card>
    </div>
  );
}
