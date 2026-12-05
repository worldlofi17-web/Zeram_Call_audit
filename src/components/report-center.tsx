"use client";

import { DeleteRecordButton } from "@/components/delete-record-button";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, FileText, Plus, Table2 } from "lucide-react";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Select, StatusBadge, formatDate, useToast } from "@/components/ui";
import { api, TableShell, Td } from "@/components/forms";

type ReportRow = {
  id: string;
  type: string;
  format: string;
  rows: number;
  fileName: string;
  status: string;
  createdAt: string | Date;
  clientName: string | null;
};

const TYPES = [
  { value: "CLIENT_PERFORMANCE", label: "Client Performance Report" },
  { value: "DAILY_AUDIT", label: "Daily Call Audit Report" },
  { value: "WEEKLY_QUALITY", label: "Weekly Quality Report" },
  { value: "MONTHLY_QUALITY", label: "Monthly Quality Report" },
  { value: "AGENT_PERFORMANCE", label: "Agent Performance Report" },
  { value: "CAMPAIGN_PERFORMANCE", label: "Campaign Performance Report" },
  { value: "CRITICAL_VIOLATIONS", label: "Critical Violation Report" },
  { value: "PARAMETER_FAILURE", label: "Parameter Failure Report" },
  { value: "FAILED_PROCESSING", label: "Failed Processing Report" },
  { value: "TRANSCRIPT", label: "Transcript Report" },
  { value: "COACHING", label: "Coaching Report" },
  { value: "COMPLIANCE", label: "Compliance Report" },
];

const DEFAULT_TO = new Date().toISOString().slice(0, 10);
const DEFAULT_FROM = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);

export function ReportCenter({
  clients,
  campaigns,
  initialReports,
  role,
}: {
  clients: { id: string; name: string }[];
  campaigns: { id: string; name: string; clientId: string }[];
  initialReports: ReportRow[];
  role: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [reports, setReports] = useState(initialReports);
  const [form, setForm] = useState({
    type: "CLIENT_PERFORMANCE",
    format: "XLSX",
    clientId: role === "SUPER_ADMIN" ? "" : clients[0]?.id || "",
    campaignId: "",
    from: DEFAULT_FROM,
    to: DEFAULT_TO,
    severity: "",
  });
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ id: string; rows: number; fileName: string } | null>(null);

  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const data = await api<{ report: { id: string; rows: number; fileName: string } }>("/api/reports", {
        method: "POST",
        body: JSON.stringify({ ...form, clientId: form.clientId || undefined, campaignId: form.campaignId || undefined, severity: form.severity || undefined }),
      });
      setLast(data.report);
      toast.success("Report generated", `${data.report.rows} rows · ready to download as ${form.format}.`);
      const refreshed = await api<{ reports: ReportRow[] }>("/api/reports");
      setReports(refreshed.reports);
      router.refresh();
    } catch (err) {
      toast.error("Report generation failed", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-1">
        <CardHeader title="Generate a report" subtitle="Exports honour tenant scope and the selected filters." />
        <form onSubmit={generate} className="space-y-3 p-4">
          <Field label="Report type" required>
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Export format">
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { value: "XLSX", label: "Excel", icon: FileSpreadsheet },
                { value: "CSV", label: "CSV", icon: Table2 },
                { value: "PDF", label: "PDF", icon: FileText },
              ].map((f) => {
                const Icon = f.icon;
                return (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setForm({ ...form, format: f.value })}
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] transition ${
                      form.format === f.value ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-surface-2 text-muted hover:text-ink"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" /> {f.label}
                  </button>
                );
              })}
            </div>
          </Field>
          {role === "SUPER_ADMIN" ? (
            <Field label="Client">
              <Select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value, campaignId: "" })}>
                <option value="">All clients</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Campaign">
            <Select value={form.campaignId} onChange={(e) => setForm({ ...form, campaignId: e.target.value })}>
              <option value="">All campaigns</option>
              {campaigns
                .filter((c) => !form.clientId || c.clientId === form.clientId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="From">
              <Input type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
            </Field>
            <Field label="To">
              <Input type="date" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
            </Field>
          </div>
          {form.type === "CRITICAL_VIOLATIONS" || form.type === "COMPLIANCE" ? (
            <Field label="Severity">
              <Select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
                <option value="">Any severity</option>
                {["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Button type="submit" className="w-full" loading={busy}>
            <Plus className="h-3.5 w-3.5" /> Generate {form.format} report
          </Button>
          {last ? (
            <div className="rounded-lg border border-success/30 bg-success-soft p-2.5">
              <p className="text-[11px] font-semibold text-success">{last.rows} rows ready</p>
              <a href={`/api/reports/${last.id}/download`} className="mt-1 inline-flex items-center gap-1 text-[11px] text-brand hover:underline">
                <Download className="h-3 w-3" /> Download {last.fileName}
              </a>
            </div>
          ) : null}
        </form>
      </Card>

      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader title="Report history" subtitle="Reports are generated on demand from live data — never from stale snapshots." />
          {reports.length === 0 ? (
            <EmptyState title="No reports yet" description="Generate your first report using the panel on the left." icon={<FileText className="h-5 w-5" />} />
          ) : (
            <TableShell head={["Report", "Client", "Format", "Rows", "Status", "Created", "Actions"]}>
              {reports.map((r) => (
                <tr key={r.id} className="hover:bg-surface-2/60">
                  <Td className="font-medium text-ink">{TYPES.find((t) => t.value === r.type)?.label || r.type.replace(/_/g, " ")}</Td>
                  <Td>{r.clientName || "All clients"}</Td>
                  <Td>
                    <Badge tone={r.format === "PDF" ? "danger" : r.format === "CSV" ? "neutral" : "success"}>{r.format}</Badge>
                  </Td>
                  <Td>{r.rows}</Td>
                  <Td>
                    <StatusBadge status={r.status} />
                  </Td>
                  <Td className="text-[11px] text-muted">{formatDate(r.createdAt)}</Td>
                  <Td>
                    <div className="flex items-center gap-1">
                    <a href={`/api/reports/${r.id}/download`}>
                      <Button size="sm" variant="outline">
                        <Download className="h-3 w-3" /> Download
                      </Button>
                    </a>
                    {["SUPER_ADMIN", "CLIENT_ADMIN"].includes(role) ? <DeleteRecordButton href={`/api/crud/reports/${r.id}`} label="Delete report" name={r.fileName} description="Removes this report from history. The underlying calls and audits are retained." onDeleted={() => { setReports((list) => list.filter((item) => item.id !== r.id)); setLast((item) => item?.id === r.id ? null : item); }} /> : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </TableShell>
          )}
        </Card>

        <Card>
          <CardHeader title="Report catalogue" subtitle="Every export contains a summary, call-level data, parameter results, violations and recommendations." />
          <div className="grid gap-2 p-4 sm:grid-cols-2">
            {TYPES.map((t) => (
              <div key={t.value} className="rounded-lg border border-line bg-surface-2 p-2.5">
                <p className="text-[11px] font-semibold text-ink">{t.label}</p>
                <p className="mt-0.5 text-[10px] text-muted">
                  {t.value === "AGENT_PERFORMANCE"
                    ? "Per-agent scores, pass rates, critical findings and review counts."
                    : t.value === "CRITICAL_VIOLATIONS"
                      ? "Evidence-backed critical findings with attribution confidence."
                      : t.value === "PARAMETER_FAILURE"
                        ? "Failure counts per audit parameter for coaching focus."
                        : t.value === "FAILED_PROCESSING"
                          ? "Pipeline failures with reasons and retry counts."
                          : "Filter-aware quality analytics with KPI overview and recommendations."}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
