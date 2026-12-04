"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, PauseCircle, X } from "lucide-react";
import { ProgressBar, useToast } from "@/components/ui";
import { api } from "@/components/forms";

type ProgressResponse = {
  paused: boolean;
  windowHours: number;
  calls: {
    total: number;
    transcribed: number;
    audited: number;
    failed: number;
    cancelled: number;
    completed: number;
    queued: number;
    transcribing: number;
    transcriptionReview: number;
    auditing: number;
    auditReview: number;
  };
  jobs: Record<string, { pending: number; running: number; failed: number }>;
  activeJobs: { transcribe: number; audit: number; total: number };
  progress: {
    transcription: { done: number; total: number; remaining: number; percent: number };
    audit: { done: number; total: number; remaining: number; percent: number };
  };
  recentTranscriptions: { id: string; callRef: string; createdAt: string }[];
  recentAudits: { id: string; callRef: string; score: number | null; status: string; createdAt: string }[];
  updatedAt: string;
};

export function PipelineMonitor() {
  const toast = useToast();
  const toastRef = useRef(toast);
  const [data, setData] = useState<ProgressResponse | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const initialised = useRef(false);
  const seenTranscriptions = useRef(new Set<string>());
  const seenAudits = useRef(new Set<string>());
  const previousActive = useRef(0);

  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      try {
        if (document.hidden) return;
        const next = await api<ProgressResponse>("/api/pipeline/progress");
        if (stopped) return;
        if (previousActive.current === 0 && next.activeJobs.total > 0) setDismissed(false);
        previousActive.current = next.activeJobs.total;
        setData(next);

        const freshTranscriptions = next.recentTranscriptions.filter((item) => !seenTranscriptions.current.has(item.id));
        const freshAudits = next.recentAudits.filter((item) => !seenAudits.current.has(item.id));
        for (const item of next.recentTranscriptions) seenTranscriptions.current.add(item.id);
        for (const item of next.recentAudits) seenAudits.current.add(item.id);

        if (initialised.current) {
          if (freshTranscriptions.length === 1) {
            const remaining = next.progress.transcription.remaining;
            toastRef.current.success(
              "Transcription complete",
              `${freshTranscriptions[0].callRef} is ready. ${remaining > 0 ? `${remaining} call${remaining === 1 ? "" : "s"} still processing.` : "All recent calls are transcribed."}`,
            );
          } else if (freshTranscriptions.length > 1) {
            const remaining = next.progress.transcription.remaining;
            toastRef.current.success(
              `${freshTranscriptions.length} transcriptions completed`,
              `${next.progress.transcription.done} of ${next.progress.transcription.total} recent calls transcribed.${remaining > 0 ? ` ${remaining} remaining.` : ""}`,
            );
          }

          if (freshAudits.length === 1) {
            const audit = freshAudits[0];
            toastRef.current.success(
              "Audit complete",
              `${audit.callRef} scored ${audit.score ?? "n/a"}${audit.status === "REVIEW_REQUIRED" ? " and needs human review." : "."}`,
            );
          } else if (freshAudits.length > 1) {
            toastRef.current.success(`${freshAudits.length} audits completed`, "Open Audit Results to review the scores.");
          }
        } else {
          initialised.current = true;
        }
      } catch {
        // Keep the panel quiet when the worker/session is unavailable.
      } finally {
        if (!stopped) timer = setTimeout(poll, previousActive.current > 0 ? 5000 : 15000);
      }
    };

    void poll();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  const active = data?.activeJobs.total ?? 0;
  const transcription = data?.progress.transcription;
  const audit = data?.progress.audit;
  const show = Boolean(data && !dismissed && active > 0);
  if (!show || !data || !transcription || !audit) return null;

  const transcriptionDone = transcription.remaining === 0 && transcription.total > 0;
  const auditDone = audit.remaining === 0 && audit.total > 0;

  return (
    <div className="fixed bottom-4 left-4 z-[55] w-[min(360px,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-3 shadow-[var(--shadow-lg)]">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
          {data.paused ? <PauseCircle className="h-3.5 w-3.5" /> : active > 0 ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-ink">{data.paused ? "Processing paused" : active > 0 ? "Processing calls" : "Processing status"}</p>
          <p className="mt-0.5 text-[10.5px] text-muted">
            {data.paused ? "A super admin paused the worker. Queued calls will wait." : "You can leave this page. The worker keeps processing in the background."}
          </p>
        </div>
        <button onClick={() => setDismissed(true)} className="rounded p-0.5 text-muted hover:text-ink" aria-label="Dismiss progress">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-3 space-y-2.5">
        <div>
          <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px]">
            <span className="font-medium text-ink-soft">Transcription</span>
            <span className="text-muted">
              {transcription.done}/{transcription.total} done · {transcription.remaining} left
            </span>
          </div>
          <ProgressBar value={transcription.percent} tone={transcriptionDone ? "success" : "brand"} />
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px]">
            <span className="font-medium text-ink-soft">AI audit</span>
            <span className="text-muted">
              {audit.done}/{audit.total} done · {audit.remaining} left
            </span>
          </div>
          <ProgressBar value={audit.percent} tone={auditDone ? "success" : "brand"} />
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2 text-[10px] text-muted">
        <span>
          {data.calls.failed > 0 ? `${data.calls.failed} failed · ` : ""}
          {active > 0 ? `${active} job${active === 1 ? "" : "s"} running or waiting` : "Waiting for new uploads"}
        </span>
        <Link href="/queue" className="font-medium text-brand hover:underline">
          Open queue
        </Link>
      </div>
    </div>
  );
}
