"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Filter, RotateCcw } from "lucide-react";
import { Button, Card, Input, Select, cn } from "@/components/ui";

export async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: options.body instanceof FormData ? options.headers : { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const contentType = res.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) {
    const message = typeof payload === "object" && payload && "error" in payload ? String((payload as { error: string }).error) : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return payload as T;
}

export function TableShell({ head, children, footer, dense }: { head: (string | React.ReactNode)[]; children: React.ReactNode; footer?: React.ReactNode; dense?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-xs">
        <thead>
          <tr className="border-b border-line bg-surface-2/60">
            {head.map((h, i) => (
              <th key={i} scope="col" className={cn("whitespace-nowrap px-3 font-medium text-muted", dense ? "py-2" : "py-2.5")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
      {footer}
    </div>
  );
}

export function Td({ children, className, colSpan }: { children?: React.ReactNode; className?: string; colSpan?: number }) {
  return (
    <td colSpan={colSpan} className={cn("px-3 py-2.5 align-middle text-ink-soft", className)}>
      {children}
    </td>
  );
}

const PRESETS = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "last_7", label: "Last 7 days" },
  { value: "last_30", label: "Last 30 days" },
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "custom", label: "Custom range" },
];

export type FilterOptions = {
  clients: { id: string; name: string }[];
  campaigns: { id: string; name: string; clientId: string }[];
  agents: { id: string | null; name: string | null }[];
  supervisors: { name: string | null }[];
  teams: { name: string | null }[];
};

export function FilterBar({
  options,
  showScore,
  showSeverity,
  showStatus = true,
  showClient = true,
  showTeams = true,
  compact,
}: {
  options: FilterOptions;
  showScore?: boolean;
  showSeverity?: boolean;
  showStatus?: boolean;
  showClient?: boolean;
  showTeams?: boolean;
  compact?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(!compact);
  const current = useMemo(() => {
    const obj: Record<string, string> = {};
    searchParams.forEach((v, k) => {
      obj[k] = v;
    });
    return obj;
  }, [searchParams]);

  const setParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete("page");
    router.push(`?${params.toString()}`);
  };

  const activeCount = ["clientId", "campaignId", "agentId", "supervisor", "team", "status", "scoreMin", "scoreMax", "severity"].filter((k) => current[k]).length;

  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
          <Filter className="h-3.5 w-3.5 text-brand" /> Filters
          {activeCount ? <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand-ink">{activeCount}</span> : null}
        </div>
        <Select value={current.preset || "last_30"} onChange={(e) => setParam("preset", e.target.value)} className="h-8 w-auto min-w-[130px] text-xs" aria-label="Date range preset">
          {PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </Select>
        {current.preset === "custom" || current.from ? (
          <div className="flex items-center gap-1">
            <Input type="date" value={current.from || ""} onChange={(e) => setParam("from", e.target.value)} className="h-8 w-[135px] text-xs" aria-label="From date" />
            <span className="text-xs text-muted">→</span>
            <Input type="date" value={current.to || ""} onChange={(e) => setParam("to", e.target.value)} className="h-8 w-[135px] text-xs" aria-label="To date" />
          </div>
        ) : null}
        <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)} className="ml-auto">
          {open ? "Hide" : "More"}
        </Button>
        {activeCount ? (
          <Button variant="ghost" size="sm" onClick={() => router.push("?preset=" + (current.preset || "last_30"))}>
            <RotateCcw className="h-3 w-3" /> Reset
          </Button>
        ) : null}
      </div>
      {open ? (
        <div className="grid grid-cols-2 gap-2 border-t border-line px-3 py-3 sm:grid-cols-3 lg:grid-cols-6">
          {showClient && <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wide text-muted">Client</span>
            <Select value={current.clientId || ""} onChange={(e) => setParam("clientId", e.target.value)} className="h-8 text-xs">
              <option value="">All clients</option>
              {options.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>}
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wide text-muted">Campaign</span>
            <Select value={current.campaignId || ""} onChange={(e) => setParam("campaignId", e.target.value)} className="h-8 text-xs">
              <option value="">All campaigns</option>
              {options.campaigns
                .filter((c) => !current.clientId || c.clientId === current.clientId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wide text-muted">Agent</span>
            <Select value={current.agentId || ""} onChange={(e) => setParam("agentId", e.target.value)} className="h-8 text-xs">
              <option value="">All agents</option>
              {options.agents
                .filter((a) => a.id)
                .map((a) => (
                  <option key={a.id} value={a.id!}>
                    {a.name}
                  </option>
                ))}
            </Select>
          </label>
          {showTeams && <>
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wide text-muted">Supervisor</span>
            <Select value={current.supervisor || ""} onChange={(e) => setParam("supervisor", e.target.value)} className="h-8 text-xs">
              <option value="">All supervisors</option>
              {options.supervisors
                .filter((s) => s.name)
                .map((s) => (
                  <option key={s.name} value={s.name!}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wide text-muted">Team</span>
            <Select value={current.team || ""} onChange={(e) => setParam("team", e.target.value)} className="h-8 text-xs">
              <option value="">All teams</option>
              {options.teams
                .filter((t) => t.name)
                .map((t) => (
                  <option key={t.name} value={t.name!}>
                    {t.name}
                  </option>
                ))}
            </Select>
          </label>
          </>}
          {showStatus ? (
            <label className="space-y-1">
              <span className="text-[10px] uppercase tracking-wide text-muted">Pipeline status</span>
              <Select value={current.status || ""} onChange={(e) => setParam("status", e.target.value)} className="h-8 text-xs">
                <option value="">Any status</option>
                {["QUEUED", "TRANSCRIBING", "TRANSCRIPTION_REVIEW_REQUIRED", "AUDITING", "AUDIT_REVIEW_REQUIRED", "NOT_AUDITABLE", "COMPLETED", "FAILED", "CANCELLED"].map((s) => (
                  <option key={s} value={s}>
                    {s.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          {showScore ? (
            <>
              <label className="space-y-1">
                <span className="text-[10px] uppercase tracking-wide text-muted">Min score</span>
                <Input type="number" min={0} max={100} value={current.scoreMin || ""} onChange={(e) => setParam("scoreMin", e.target.value)} className="h-8 text-xs" />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] uppercase tracking-wide text-muted">Max score</span>
                <Input type="number" min={0} max={100} value={current.scoreMax || ""} onChange={(e) => setParam("scoreMax", e.target.value)} className="h-8 text-xs" />
              </label>
            </>
          ) : null}
          {showSeverity ? (
            <label className="space-y-1">
              <span className="text-[10px] uppercase tracking-wide text-muted">Severity</span>
              <Select value={current.severity || ""} onChange={(e) => setParam("severity", e.target.value)} className="h-8 text-xs">
                <option value="">Any severity</option>
                {["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

export function ClientPicker({ clients, value, onChange, allowAll }: { clients: { id: string; name: string }[]; value: string; onChange: (v: string) => void; allowAll?: boolean }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Client">
      {allowAll ? <option value="">All clients</option> : <option value="">Select a client</option>}
      {clients.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </Select>
  );
}
