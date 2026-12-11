"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  Gavel,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import { Badge, Button, Card, CardHeader, Field, LinkButton, ScoreBadge, Select, StatusBadge, Textarea, formatDate, formatDuration, useToast } from "@/components/ui";
import { api, TableShell, Td } from "@/components/forms";

type Segment = { start: number; end: number; speaker?: string; text: string; avg_logprob?: number; needs_review?: boolean };
type Result = {
  id: string;
  parameterCode: string;
  parameterName: string;
  category: string | null;
  status: string;
  earnedScore: number;
  maxScore: number;
  weight: number;
  reason: string | null;
  evidence: { quote: string; start_seconds?: number; end_seconds?: number; speaker?: string }[];
  confidence: number | null;
  needsReview: boolean;
  isCritical: boolean;
  source: string;
};

export type CallDetailProps = {
  role: string;
  call: {
    id: string;
    ref: string;
    status: string;
    score: number | null;
    band: string | null;
    passingScore: number | null;
    agentName: string | null;
    agentId: string | null;
    supervisor: string | null;
    team: string | null;
    campaignName: string | null;
    clientName: string;
    recordingUrl: string;
    callDate: string | null;
    durationSeconds: number | null;
    language: string;
    disposition: string | null;
    needsReview: boolean;
    criticalViolations: number;
    failureReason: string | null;
    retryCount: number;
  };
  transcription: {
    transcript: string;
    segments: Segment[];
    qualityStatus: string;
    qualityFlags: { code: string; message: string; severity: string }[];
    audioMetrics: Record<string, number | undefined>;
    language: string | null;
    isSimulated: boolean;
    model: string | null;
    sttCallId: string | null;
    createdAt: string;
  } | null;
  audit: {
    id: string;
    summary: string | null;
    customerIntent: string | null;
    callOutcome: string | null;
    customerSentiment: string | null;
    agentSentiment: string | null;
    score: number | null;
    coverage: number | null;
    coverageMin: number | null;
    band: string | null;
    status: string;
    model: string | null;
    promptVersion: number | null;
    isSimulated: boolean;
    strengths: string[];
    improvements: string[];
    coaching: string[];
    complianceRisks: string[];
    warnings: string[];
    tokenUsage: Record<string, number> | null;
    createdAt: string;
  } | null;
  results: Result[];
  violations: {
    id: string;
    type: string;
    severity: string;
    description: string | null;
    evidence: string | null;
    startSeconds: number | null;
    speaker: string;
    attributionConfidence: string;
    needsReview: boolean;
    status: string;
  }[];
  historical?: boolean;
  reviews: { id: string; reviewerName: string | null; decision: string; finalScore: number | null; reason: string; createdAt: string }[];
};

export function CallDetail(props: CallDetailProps) {
  const { role, call, transcription, audit, results, violations, reviews, historical } = props;
  const router = useRouter();
  const toast = useToast();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewForm, setReviewForm] = useState({ decision: "APPROVED", reason: "", finalScore: "" });
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const canReview = !historical && ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"].includes(role);
  const canDelete = !historical && ["SUPER_ADMIN", "CLIENT_ADMIN"].includes(role);
  const processing = ["UPLOADED", "VALIDATING", "QUEUED", "TRANSCRIBING", "TRANSCRIPTION_COMPLETED", "AUDIT_QUEUED", "AUDITING"].includes(call.status);
  const previousStatus = useRef(call.status);

  useEffect(() => {
    if (previousStatus.current === call.status) return;
    previousStatus.current = call.status;
    if (call.status === "COMPLETED") {
      toast.success("Call processing complete", "The transcription and AI audit are ready.");
    } else if (call.status === "FAILED") {
      toast.error("Call processing failed", call.failureReason || "Open the queue to see the error and retry.");
    } else if (call.status === "TRANSCRIPTION_REVIEW_REQUIRED" || call.status === "AUDIT_REVIEW_REQUIRED") {
      toast.info("Human review required", "The call finished processing but needs a reviewer to confirm the result.");
    }
  }, [call.status, call.failureReason, toast]);

  useEffect(() => {
    if (!processing) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(`/api/calls/${call.id}`, { signal: controller.signal, cache: "no-store" });
        if (response.ok) {
          const result = await response.json();
          if (!controller.signal.aborted && result.status && result.status !== call.status) router.refresh();
        }
      } catch {
        // Keep the last confirmed call status while the connection recovers.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 5000);
      }
    };
    timer = setTimeout(poll, 5000);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [call.id, call.status, processing, router]);

  const segments = useMemo(() => transcription?.segments || [], [transcription]);
  const visibleSegments = useMemo(() => {
    if (!search.trim()) return segments;
    return segments.filter((s) => s.text.toLowerCase().includes(search.toLowerCase()));
  }, [segments, search]);

  const seek = (seconds: number, autoPlay = false) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, seconds);
    setCurrentTime(audio.currentTime);
    if (autoPlay) void audio.play();
  };

  const action = async (name: string) => {
    setBusy(name);
    try {
      const res = await api<{ message?: string; status?: string }>(`/api/calls/${call.id}/action`, { method: "POST", body: JSON.stringify({ action: name }) });
      toast.success("Action queued", res.message || `Call status: ${res.status}`);
      router.refresh();
    } catch (err) {
      toast.error("Action failed", (err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const submitReview = async () => {
    if (reviewForm.reason.trim().length < 10) {
      toast.error("Reason required", "Manual review decisions must include a written justification of at least 10 characters.");
      return;
    }
    setBusy("review");
    try {
      const res = await api<{ finalScore: number; band: string }>(`/api/calls/${call.id}/action`, {
        method: "POST",
        body: JSON.stringify({
          action: "manual-review",
          decision: reviewForm.decision,
          reason: reviewForm.reason,
          finalScore: reviewForm.finalScore ? Number(reviewForm.finalScore) : undefined,
        }),
      });
      toast.success("Review saved", `Final score ${res.finalScore} · ${res.band}`);
      setReviewOpen(false);
      setReviewForm({ decision: "APPROVED", reason: "", finalScore: "" });
      router.refresh();
    } catch (err) {
      toast.error("Could not save review", (err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const removeCall = async () => {
    if (deleteConfirm !== "DELETE") return;
    setBusy("delete");
    try {
      await api(`/api/calls/${call.id}`, { method: "DELETE" });
      toast.success("Call deleted", `${call.ref} and its audit data were removed.`);
      router.push("/calls");
      router.refresh();
    } catch (err) {
      toast.error("Delete failed", (err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const activeSegmentIndex = segments.findIndex((s) => currentTime >= s.start && currentTime <= s.end);
  const reviewState = call.status === "TRANSCRIPTION_REVIEW_REQUIRED" || call.status === "AUDIT_REVIEW_REQUIRED";
  const showFailure = Boolean(call.failureReason) && !processing;
  const failureHeading = call.status === "FAILED"
    ? `Processing failed (${call.retryCount} retries)`
    : reviewState
      ? "Reason for review"
      : "Last attempt";
  const failureTone = call.status === "FAILED"
    ? "border-danger/30 bg-danger-soft text-danger"
    : "border-warn/30 bg-warn-soft text-warn";

  return (
    <div className="space-y-4">
      {transcription?.isSimulated || audit?.isSimulated ? (
        <div className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[11px] text-warn">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            This record uses simulated processing results.
          </span>
        </div>
      ) : null}

      {processing ? (
        <div className="flex items-start gap-2 rounded-lg border border-info/30 bg-info-soft px-3 py-2 text-[11px] text-info">
          <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>
            This call is being processed automatically. This page refreshes every few seconds and you will get a popup when transcription and auditing finish.
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Recording & transcript"
            subtitle={[transcription?.language || call.language, formatDuration(call.durationSeconds), transcription?.model].filter(Boolean).join(" \u00b7 ")}
            action={
              !historical && <>
                <Button size="sm" variant="outline" onClick={() => action("retranscribe")} loading={busy === "retranscribe"}>
                  <RefreshCw className="h-3.5 w-3.5" /> Re-transcribe
                </Button>
                <Button size="sm" variant="outline" onClick={() => action("reaudit")} loading={busy === "reaudit"}>
                  <Sparkles className="h-3.5 w-3.5" /> Re-audit
                </Button>
                <LinkButton href={`/api/calls/${call.id}/report`} size="sm" download>
                  <Download className="h-3.5 w-3.5" /> PDF
                </LinkButton>
              </>
            }
          />
          <div className="space-y-3 p-4">
            <audio
              ref={audioRef}
              src={call.recordingUrl}
              preload="none"
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={() => setPlaying(false)}
              className="hidden"
            />
            <div className="rounded-xl border border-line bg-surface-2 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="icon"
                  onClick={() => {
                    const audio = audioRef.current;
                    if (!audio) return;
                    if (playing) audio.pause();
                    else void audio.play().catch(() => toast.error("Playback unavailable", "The recording URL is not reachable from this environment."));
                  }}
                  aria-label={playing ? "Pause" : "Play"}
                >
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </Button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, call.durationSeconds || transcription?.audioMetrics.duration_seconds || 300)}
                  value={currentTime}
                  onChange={(e) => seek(Number(e.target.value))}
                  className="h-1.5 flex-1 min-w-[120px] accent-[var(--brand)]"
                  aria-label="Seek"
                />
                <span className="font-mono text-[11px] text-muted">
                  {formatDuration(currentTime)} / {formatDuration(call.durationSeconds)}
                </span>
              </div>

              {transcription ? (
                <>
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-3">
                    <div className="h-full bg-brand" style={{ width: `${Math.min(100, (currentTime / Math.max(1, Number(transcription.audioMetrics.duration_seconds || call.durationSeconds || 1))) * 100)}%` }} />
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-muted">
                    <span className="flex items-center gap-1">
                      <Volume2 className="h-3 w-3" /> Speech {transcription.audioMetrics.speech_percentage != null ? `${transcription.audioMetrics.speech_percentage}%` : "—"}
                    </span>
                    <span>Words {transcription.audioMetrics.word_count ?? "—"} · WPM {transcription.audioMetrics.words_per_minute ?? "—"}</span>
                    <span>Audio {formatDuration(Number(transcription.audioMetrics.duration_seconds || 0))}</span>
                  </div>
                </>
              ) : (
                <p className="mt-2 text-[11px] text-muted">No transcription available yet.</p>
              )}
            </div>

            {transcription ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search within transcript…"
                      className="h-8 w-full rounded-lg border border-line bg-surface-2 pl-7 pr-2 text-xs"
                      aria-label="Search transcript"
                    />
                  </div>
                  <StatusBadge status={transcription.qualityStatus} />
                  {transcription.isSimulated ? <Badge tone="warn">Simulation</Badge> : null}
                </div>

                {transcription.qualityFlags.length ? (
                  <div className="rounded-lg border border-warn/30 bg-warn-soft p-2.5">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-warn">
                      <ShieldAlert className="h-3.5 w-3.5" /> Transcription quality gate flags
                    </p>
                    <ul className="mt-1 space-y-0.5 text-[10.5px] text-warn">
                      {transcription.qualityFlags.map((f) => (
                        <li key={f.code}>
                          <strong>{f.code}</strong> · {f.message}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-[10px] text-muted">Unreliable transcripts are held for review and never trigger misconduct alerts.</p>
                  </div>
                ) : null}

                <div className="max-h-[420px] space-y-1 overflow-y-auto rounded-lg border border-line p-2">
                  {visibleSegments.length === 0 ? (
                    <p className="p-4 text-center text-[11px] text-muted">No transcript segments match your search.</p>
                  ) : (
                    visibleSegments.map((s, idx) => {
                      const lowConfidence = (s.avg_logprob ?? 0) < -1.2 || s.needs_review;
                      const isActive = segments[activeSegmentIndex] === s;
                      return (
                        <button
                          key={`${s.start}-${idx}`}
                          onClick={() => seek(s.start, true)}
                          className={`flex w-full gap-2 rounded-md border-l-2 p-1.5 text-left transition hover:bg-surface-2 ${
                            isActive ? "transcript-line-active" : lowConfidence ? "border-l-warn bg-warn-soft/40" : "border-l-transparent"
                          }`}
                        >
                          <span className="w-10 shrink-0 pt-0.5 font-mono text-[10px] text-muted">{formatDuration(s.start)}</span>
                          <span className="min-w-0">
                            <span className="mr-1 text-[10px] font-medium uppercase tracking-wide text-brand-ink">
                              {s.speaker && s.speaker !== "unknown" ? s.speaker : "Speaker unknown"}
                            </span>
                            {lowConfidence ? <Badge tone="warn">low confidence</Badge> : null}
                            <span className="block text-[11.5px] leading-relaxed text-ink-soft">{s.text}</span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
                <details className="rounded-lg border border-line">
                  <summary className="flex cursor-pointer items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-muted">
                    <ChevronDown className="h-3 w-3" /> Full transcript (verbatim, never rewritten)
                  </summary>
                  <p className="border-t border-line p-2.5 text-[11.5px] leading-relaxed text-ink-soft">{transcription.transcript || "—"}</p>
                </details>
              </>
            ) : (
              <p className="rounded-lg border border-line bg-surface-2 p-3 text-[11px] text-muted">
                This call has not been transcribed. Queue a transcription job or retry failed processing.
              </p>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Audit snapshot" subtitle={audit ? [audit.model, "Prompt v" + (audit.promptVersion ?? "\u2014")].filter(Boolean).join(" \u00b7 ") : "No audit yet"} />
            <div className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <ScoreBadge score={call.score} band={call.band} />
                <Badge
                  tone={
                    call.status === "NOT_AUDITABLE"
                      ? "warn"
                      : call.score === null
                        ? "neutral"
                        : call.score >= (call.passingScore || 80)
                          ? "success"
                          : "danger"
                  }
                >
                  {call.status === "NOT_AUDITABLE"
                    ? "Not auditable"
                    : call.score === null
                      ? "Not scored"
                      : call.score >= (call.passingScore || 80)
                        ? "Passed"
                        : "Below threshold"}
                </Badge>
              </div>
              {call.status === "NOT_AUDITABLE" ? (
                <p className="rounded-lg border border-warn/30 bg-warn-soft p-2 text-[11px] text-warn">
                  Insufficient conversation for a valid audit. The call was skipped without a score or misconduct alert.
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg border border-line bg-surface-2 p-2">
                  <p className="text-[10px] uppercase text-muted">Evidence coverage</p>
                  <p className="font-semibold text-ink">{audit?.coverage != null ? `${audit.coverage}%` : "Not scored"}</p>
                  {audit?.coverageMin != null ? (
                    <p className="text-[9.5px] text-muted">Minimum {audit.coverageMin}% for a final score</p>
                  ) : null}
                </div>
                <div className="rounded-lg border border-line bg-surface-2 p-2">
                  <p className="text-[10px] uppercase text-muted">Critical findings</p>
                  <p className="font-semibold text-danger">{call.criticalViolations}</p>
                </div>
                <div className="rounded-lg border border-line bg-surface-2 p-2">
                  <p className="text-[10px] uppercase text-muted">Passing score</p>
                  <p className="font-semibold text-ink">{call.passingScore ?? "—"}</p>
                </div>
                <div className="rounded-lg border border-line bg-surface-2 p-2">
                  <p className="text-[10px] uppercase text-muted">Outcome</p>
                  <p className="font-semibold text-ink">{audit?.callOutcome || "—"}</p>
                </div>
              </div>
              {audit && audit.coverage != null && audit.coverageMin != null && audit.coverage < audit.coverageMin && call.score == null ? (
                <p className="rounded-lg border border-warn/30 bg-warn-soft p-2 text-[11px] text-warn">
                  Evidence coverage is {audit.coverage}%, below the {audit.coverageMin}% minimum. No final score is published and the audit is held for human review.
                </p>
              ) : null}
              {audit ? (
                <>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-muted">AI call summary</p>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">{audit.summary || "—"}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <p>
                      <span className="block text-[10px] uppercase text-muted">Customer intent</span>
                      {audit.customerIntent || "—"}
                    </p>
                    <p>
                      <span className="block text-[10px] uppercase text-muted">Customer sentiment</span>
                      {audit.customerSentiment || "—"}
                    </p>
                  </div>
                  {audit.coaching.length ? (
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-muted">Coaching suggestions</p>
                      <ul className="mt-1 space-y-1 text-[11px] text-ink-soft">
                        {audit.coaching.map((c, i) => (
                          <li key={i} className="flex gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-brand" /> {c}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {audit.tokenUsage ? (
                    <p className="text-[10px] text-muted">
                      Tokens · prompt {audit.tokenUsage.prompt} · output {audit.tokenUsage.candidates} · total {audit.tokenUsage.total}
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="text-[11px] text-muted">No AI audit exists for this call yet.</p>
              )}
              {showFailure ? (
                <div className={`rounded-lg border p-2 text-[11px] ${failureTone}`}>
                  <p className="font-semibold">{failureHeading}</p>
                  <p className="mt-0.5 break-words">{call.failureReason}</p>
                </div>
              ) : null}
            </div>
          </Card>

          <Card>
            <CardHeader title="Call metadata" />
            <dl className="grid grid-cols-2 gap-x-2 gap-y-2 p-4 text-[11px]">
              {[
                ["Client", call.clientName],
                ["Campaign", call.campaignName || "—"],
                ["Agent", call.agentName || "Unknown"],
                ["Call date", call.callDate ? formatDate(call.callDate) : "—"],
                ["Disposition", call.disposition || "—"],
                ["Language", transcription?.language || call.language],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[10px] uppercase text-muted">{k}</dt>
                  <dd className="truncate text-ink-soft" title={String(v)}>
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Parameter-wise audit results"
            subtitle="Scores are calculated from the configured audit parameters."
            action={canReview ? <Button size="sm" variant="secondary" onClick={() => setReviewOpen(true)}><Gavel className="h-3.5 w-3.5" /> Manual review</Button> : null}
          />
          {results.length === 0 ? (
            <p className="p-4 text-[11px] text-muted">No parameter results yet.</p>
          ) : (
            <TableShell head={["Parameter", "Status", "Score", "Evidence", "AI confidence"]}>
              {results.map((r) => (
                <tr key={r.id} className="align-top hover:bg-surface-2/60">
                  <Td>
                    <span className="font-medium text-ink">{r.parameterName}</span>
                    <span className="block text-[10px] text-muted">
                      {r.parameterCode} · {r.category} · w{r.weight}
                      {r.isCritical ? " · critical" : ""}
                      {r.source === "MANUAL" ? " · manual" : ""}
                    </span>
                  </Td>
                  <Td>
                    <StatusBadge status={r.status} />
                    {r.needsReview ? <Badge tone="warn" className="mt-1 block w-fit">review</Badge> : null}
                  </Td>
                  <Td className="font-mono">
                    {r.earnedScore}/{r.maxScore}
                  </Td>
                  <Td className="max-w-[320px]">
                    <p className="text-[11px] text-ink-soft">{r.reason || "—"}</p>
                    {r.evidence.map((e, i) => (
                      <button
                        key={i}
                        onClick={() => e.start_seconds !== undefined && seek(e.start_seconds, true)}
                        className="mt-1 block w-full rounded border-l-2 border-brand/40 bg-surface-2 px-1.5 py-1 text-left text-[10px] italic text-muted hover:bg-surface-3"
                      >
                        “{e.quote}” {e.start_seconds !== undefined ? `· ${formatDuration(e.start_seconds)}` : ""}
                      </button>
                    ))}
                  </Td>
                  <Td className="font-mono text-[11px]">{r.confidence !== null ? `${Math.round((r.confidence || 0) * 100)}%` : "—"}</Td>
                </tr>
              ))}
            </TableShell>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Critical findings" subtitle="Unverified findings require human review." />
            {violations.length === 0 ? (
              <p className="p-4 text-[11px] text-muted">No violations detected for this call.</p>
            ) : (
              <ul className="divide-y divide-line">
                {violations.map((v) => (
                  <li key={v.id} className="p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={v.severity} />
                      <Badge tone="neutral">{v.type.replace(/_/g, " ")}</Badge>
                      {v.needsReview ? <Badge tone="warn">needs review</Badge> : null}
                    </div>
                    <p className="mt-1 text-[11px] text-ink-soft">{v.description}</p>
                    {v.evidence ? (
                      <button onClick={() => v.startSeconds !== null && seek(v.startSeconds, true)} className="mt-1 block text-left text-[10.5px] italic text-muted hover:text-brand">
                        “{v.evidence}” {v.startSeconds !== null ? `· ${formatDuration(v.startSeconds)}` : ""}
                      </button>
                    ) : null}
                    <p className="mt-1 text-[10px] text-muted">
                      Speaker: {v.speaker && v.speaker !== "unknown" ? v.speaker : "Speaker unknown"} · attribution {v.attributionConfidence}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {reviews.length ? (
            <Card>
              <CardHeader title="Manual reviews" />
              <ul className="divide-y divide-line">
                {reviews.map((r) => (
                  <li key={r.id} className="p-3 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={r.decision} />
                      <span className="font-medium text-ink">{r.reviewerName || "Analyst"}</span>
                      <span className="text-muted">{formatDate(r.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-ink-soft">{r.reason}</p>
                    {r.finalScore !== null ? <p className="text-[10px] text-muted">Final score {r.finalScore}</p> : null}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>

      {reviewOpen ? (
        <Card className="border-brand/40">
          <CardHeader
            title="Manual audit review"
            subtitle="Overrides are recorded in the activity log and the original AI results are retained."
            action={<Button variant="ghost" size="sm" onClick={() => setReviewOpen(false)}>Close</Button>}
          />
          <div className="space-y-3 p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Decision">
                <Select value={reviewForm.decision} onChange={(e) => setReviewForm({ ...reviewForm, decision: e.target.value })}>
                  <option value="APPROVED">Approve AI results</option>
                  <option value="OVERRIDDEN">Override results</option>
                  <option value="FLAGGED">Flag for further review</option>
                </Select>
              </Field>
              <Field label="Final score override" hint="Optional — otherwise recalculated deterministically">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={reviewForm.finalScore}
                  onChange={(e) => setReviewForm({ ...reviewForm, finalScore: e.target.value })}
                  className="h-9.5 w-full rounded-lg border border-line bg-surface-2 px-3 text-sm"
                />
              </Field>
              <Field label="Reviewer">
                <input disabled value={`${props.call.clientName} analyst`} className="h-9.5 w-full rounded-lg border border-line bg-surface-2 px-3 text-sm text-muted" />
              </Field>
            </div>
            <Field label="Mandatory reason" required>
              <Textarea
                value={reviewForm.reason}
                onChange={(e) => setReviewForm({ ...reviewForm, reason: e.target.value })}
                placeholder="Explain the evidence reviewed, speaker attribution checks performed and why the AI result was accepted or changed."
              />
            </Field>
            <div className="flex justify-end">
              <Button onClick={submitReview} loading={busy === "review"}>
                <Gavel className="h-3.5 w-3.5" /> Save review
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {canDelete ? (
        <Card className="border-danger/30">
          <CardHeader
            title="Delete call"
            subtitle="Permanently removes this call together with its transcript, audit results, violations and manual reviews."
          />
          <div className="space-y-3 p-4">
            <Field label="Type DELETE to confirm" hint="This action cannot be undone.">
              <input
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder="DELETE"
                className="h-9.5 w-full rounded-lg border border-line bg-surface-2 px-3 text-sm"
              />
            </Field>
            <Button variant="danger" disabled={deleteConfirm !== "DELETE"} loading={busy === "delete"} onClick={removeCall}>
              <Trash2 className="h-3.5 w-3.5" /> Delete call
            </Button>
          </div>
        </Card>
      ) : null}

    </div>
  );
}

