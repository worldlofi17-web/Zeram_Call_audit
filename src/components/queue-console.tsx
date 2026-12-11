"use client";

import { DeleteRecordButton } from "@/components/delete-record-button";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock, Info, Loader2, Pause, Play, RotateCcw, Trash2, Zap } from "lucide-react";
import { Badge, Button, Card, CardHeader, EmptyState, LinkButton, Select, StatCard, StatusBadge, formatDate, useToast } from "@/components/ui";
import { api, TableShell, Td } from "@/components/forms";

type Job = {
  id: string;
  stage: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  priority: number;
  lastError: string | null;
  outcome: string | null;
  durationMs: number | null;
  availableAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
  lockedBy: string | null;
  callId: string | null;
  callRef: string | null;
  callStatus: string | null;
  clientName: string | null;
  campaignName: string | null;
  agentName: string | null;
};

type Stats = {
  pending: number;
  running: number;
  completed: number;
  failed: number;
  cancelled: number;
  total: number;
  avgDurationMs: number | null;
  lastUpdated: string | null;
  byStage: Record<string, number>;
  paused: boolean;
  concurrency: number;
  maxRetries: number;
};

const STATUS_LABELS: Record<string, string> = {
  ALL: "All statuses",
  pending: "Waiting",
  running: "Processing now",
  completed: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

const STAGE_LABELS: Record<string, string> = {
  ALL: "All steps",
  fetch: "1. Fetch recording",
  transcribe: "2. Transcribe audio",
  audit: "3. AI audit",
};

export function QueueConsole({ role, clients }: { role: string; clients: { id: string; name: string }[] }) {
  const toast = useToast();
  const [stats, setStats] = useState<Stats | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [status, setStatus] = useState("ALL");
  const [stage, setStage] = useState("ALL");
  const [clientId, setClientId] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [autoTick, setAutoTick] = useState(true);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ status, stage });
      if (clientId) params.set("clientId", clientId);
      const data = await api<{ stats: Stats; jobs: Job[] }>(`/api/queue?${params.toString()}`);
      setStats(data.stats);
      setJobs(data.jobs);
    } catch (err) {
      toast.error("Could not refresh queue", (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [status, stage, clientId, toast]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    const interval = setInterval(() => void load(), 6000);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [load]);

  const post = async (action: string, payload: Record<string, unknown> = {}) => {
    setBusy(action);
    try {
      const data = await api<Record<string, unknown>>("/api/queue", { method: "POST", body: JSON.stringify({ action, ...payload }) });
      if (action === "tick") {
        const claimed = Number(data.claimed || 0);
        const succeeded = Number(data.succeeded || 0);
        const failed = Number(data.failed || 0);
        toast[claimed ? "success" : "info"]("Worker tick complete", `${succeeded} succeeded · ${failed} failed · ${claimed} claimed`);
      } else {
        toast.success("Queue updated", JSON.stringify(data));
      }
      setSelected([]);
      await load();
    } catch (err) {
      toast.error("Queue action failed", (err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const runBurst = async () => {
    setBusy("tick");
    let processed = 0;
    for (let i = 0; i < 5; i++) {
      try {
        const data = await api<{ claimed: number }>("/api/queue", { method: "POST", body: JSON.stringify({ action: "tick", limit: 4 }) });
        processed += data.claimed || 0;
        if (!data.claimed) break;
        await load();
      } catch (err) {
        toast.error("Worker failed", (err as Error).message);
        break;
      }
    }
    toast.success("Worker burst finished", `${processed} jobs processed in this burst.`);
    setBusy("");
    await load();
  };

  useEffect(() => {
    if (!autoTick) return;
    const interval = setInterval(async () => {
      try {
        await api("/api/queue", { method: "POST", body: JSON.stringify({ action: "tick", limit: 3 }) });
        await load();
      } catch {
        setAutoTick(false);
      }
    }, 8000);
    return () => clearInterval(interval);
  }, [autoTick, load]);

  const filtersActive = status !== "ALL" || stage !== "ALL" || Boolean(clientId);
  const clearFilters = () => {
    setStatus("ALL");
    setStage("ALL");
    setClientId("");
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface px-4 py-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
            <Info className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">What happens automatically</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {[
                ["1. Fetch", "Checks that the call recording link works."],
                ["2. Transcribe", "Converts the audio into text."],
                ["3. AI audit", "Scores the transcript and creates results."],
              ].map(([step, text]) => (
                <div key={step} className="rounded-lg border border-line bg-surface-2 px-2.5 py-2">
                  <p className="text-[11px] font-semibold text-ink-soft">{step}</p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">{text}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[10.5px] text-muted">
              You do not need to click anything for each call. The background worker or the checked auto-process option keeps jobs moving, and a popup tells you when transcription or audit finishes.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Waiting" value={stats?.pending ?? "—"} icon={<Clock className="h-4 w-4" />} tone="info" sub="Oldest calls go first" />
        <StatCard label="Processing now" value={stats?.running ?? "—"} icon={<Loader2 className="h-4 w-4" />} tone="brand" sub={`Concurrency ${stats?.concurrency ?? 1}`} />
        <StatCard label="Done" value={stats?.completed ?? "—"} icon={<CheckCircle2 className="h-4 w-4" />} tone="success" sub={stats?.avgDurationMs ? `Avg ${Math.round(stats.avgDurationMs / 1000)}s per step` : "No duration yet"} />
        <StatCard label="Failed" value={stats?.failed ?? "—"} icon={<AlertTriangle className="h-4 w-4" />} tone="danger" sub={`Retried up to ${stats?.maxRetries ?? 3} times`} />
        <StatCard label="Cancelled" value={stats?.cancelled ?? "—"} icon={<Trash2 className="h-4 w-4" />} tone="neutral" sub={stats?.lastUpdated ? `Updated ${formatDate(stats.lastUpdated)}` : "—"} />
      </div>

      <Card>
        <CardHeader
          title="Persistent queue"
          subtitle="Transactional job claiming with leases and stale-job recovery. Browser sessions are not required."
          action={
            <>
              {role === "SUPER_ADMIN" ? (
                <Button
                  size="sm"
                  variant={stats?.paused ? "primary" : "secondary"}
                  onClick={() => post(stats?.paused ? "resume" : "pause")}
                  loading={busy === "pause" || busy === "resume"}
                >
                  {stats?.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  {stats?.paused ? "Resume queue" : "Pause queue"}
                </Button>
              ) : null}
              <Button size="sm" variant="outline" onClick={() => post("retry-failed", { clientId: clientId || undefined })} loading={busy === "retry-failed"}>
                <RotateCcw className="h-3.5 w-3.5" /> Retry failed
              </Button>
              <Button size="sm" onClick={runBurst} loading={busy === "tick"}>
                <Zap className="h-3.5 w-3.5" /> Run worker now
              </Button>
            </>
          }
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-8 w-36 text-xs" aria-label="Filter status">
            {["ALL", "pending", "running", "completed", "failed", "cancelled"].map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s] || s}
              </option>
            ))}
          </Select>
          <Select value={stage} onChange={(e) => setStage(e.target.value)} className="h-8 w-40 text-xs" aria-label="Filter step">
            {["ALL", "fetch", "transcribe", "audit"].map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s] || s}
              </option>
            ))}
          </Select>
          {role === "SUPER_ADMIN" ? (
            <Select value={clientId} onChange={(e) => setClientId(e.target.value)} className="h-8 w-44 text-xs" aria-label="Filter client">
              <option value="">All clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          ) : null}
          <label className="ml-auto flex items-center gap-1.5 text-[11px] text-muted">
            <input type="checkbox" checked={autoTick} onChange={(e) => setAutoTick(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--brand)]" />
            Auto-process while this page is open
          </label>
          {stats?.paused ? <Badge tone="warn">Queue paused</Badge> : <Badge tone="success">Queue live</Badge>}
        </div>

        {jobs.length === 0 ? (
          loading ? (
            <EmptyState title="Loading queue" description="Fetching the latest job state." />
          ) : filtersActive ? (
            <EmptyState
              title="No jobs match these filters"
              description="Adjust or clear the filters to see the full queue."
              action={<Button size="sm" variant="outline" onClick={clearFilters}>Clear filters</Button>}
            />
          ) : (
            <EmptyState
              title="Queue is empty"
              description="Upload calls to queue transcription and audits. Background processing keeps jobs moving automatically."
              action={<LinkButton href="/upload" size="sm">Upload calls</LinkButton>}
            />
          )
        ) : (
          <TableShell
            head={[
              <input
                key="select"
                type="checkbox"
                aria-label="Select all jobs"
                checked={selected.length > 0 && selected.length === jobs.filter((j) => ["pending", "failed"].includes(j.status)).length}
                onChange={(e) => setSelected(e.target.checked ? jobs.filter((j) => ["pending", "failed"].includes(j.status)).map((j) => j.id) : [])}
                className="h-3.5 w-3.5 accent-[var(--brand)]"
              />,
              "Job / call",
              "Step",
              "Status",
              "Tries",
              "Duration",
              "Outcome / error",
              "Updated",
              "Actions",
            ]}
          >
            {jobs.map((job) => (
              <tr key={job.id} className="hover:bg-surface-2/60">
                <Td>
                  <input
                    type="checkbox"
                    aria-label={`Select job ${job.id}`}
                    checked={selected.includes(job.id)}
                    disabled={!["pending", "failed"].includes(job.status)}
                    onChange={(e) => setSelected((prev) => (e.target.checked ? [...prev, job.id] : prev.filter((x) => x !== job.id)))}
                    className="h-3.5 w-3.5 accent-[var(--brand)]"
                  />
                </Td>
                <Td>
                  {job.callId ? (
                    <Link href={`/calls/${job.callId}`} className="font-medium text-ink hover:text-brand">
                      {job.callRef}
                    </Link>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                  <span className="block text-[10px] text-muted">
                    {job.clientName || "—"} · {job.campaignName || "—"}
                  </span>
                </Td>
                <Td>
                  <Badge tone="neutral">{STAGE_LABELS[job.stage] || job.stage}</Badge>
                </Td>
                <Td>
                  <StatusBadge status={job.status.toUpperCase()} />
                  <span className="block text-[9px] text-muted">{STATUS_LABELS[job.status] || job.status}</span>
                  {job.outcome && job.callStatus && <StatusBadge status={job.callStatus} />}
                </Td>
                <Td className="font-mono">
                  {job.attempts}/{job.maxAttempts}
                </Td>
                <Td className="font-mono">{job.durationMs ? `${Math.round(job.durationMs / 1000)}s` : "—"}</Td>
                <Td className="max-w-[240px] text-[10.5px] text-danger">{job.lastError || (job.outcome && <span className="text-ink">{job.outcome}</span>) || <span className="text-muted">—</span>}</Td>
                <Td className="text-[10px] text-muted">{formatDate(job.updatedAt)}</Td>
                <Td>
                  <div className="flex items-center gap-1">
                    {["pending", "failed", "completed"].includes(job.status) ? (
                      <Button size="sm" variant="outline" onClick={() => post("retry", { ids: [job.id] })} loading={busy === "retry"}>
                        Retry
                      </Button>
                    ) : null}
                    {job.status === "pending" ? (
                      <Button size="sm" variant="ghost" onClick={() => post("cancel", { ids: [job.id] })} aria-label="Cancel job">
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    ) : null}
                    {role === "SUPER_ADMIN" && ["completed", "failed", "cancelled"].includes(job.status) ? <DeleteRecordButton href={`/api/queue?ids=${job.id}`} label="Delete job" name={job.callRef || job.id} description="Removes this job and its attempt history. The call and its audit are retained." onDeleted={() => { setSelected((ids) => ids.filter((id) => id !== job.id)); void load(); }} /> : null}
                  </div>
                </Td>
              </tr>
            ))}
          </TableShell>
        )}
        {selected.length ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface-2 px-4 py-2">
            <span className="text-[11px] text-muted">{selected.length} selected</span>
            <Button size="sm" variant="outline" onClick={() => post("retry", { ids: selected })}>
              Retry selected
            </Button>
            <Button size="sm" variant="ghost" onClick={() => post("cancel", { ids: selected })}>
              Cancel selected
            </Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
