import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireApiUser, tenantScope } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/http";
import { getWorkerSettings } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

type CallSummaryRow = {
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

type JobCountRow = { stage: string; status: string; count: number };
type RecentTranscriptionRow = { id: string; callRef: string; createdAt: string };
type RecentAuditRow = { id: string; callRef: string; score: number | null; status: string; createdAt: string };

function rows<T>(result: unknown): T[] {
  return result as T[];
}

function num(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function percent(done: number, total: number) {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

export async function GET() {
  try {
    const user = await requireApiUser();
    const scope = tenantScope(user);
    const callScope = scope ? sql`AND c.client_id = ${scope}` : sql``;
    const jobScope = scope ? sql`AND client_id = ${scope}` : sql``;

    const [summaryResult, jobResult, transcriptionResult, auditResult, settings] = await Promise.all([
      db.execute(sql`
        SELECT
          CAST(COUNT(DISTINCT c.id) AS integer) AS total,
          CAST(COUNT(DISTINCT CASE WHEN t.id IS NOT NULL THEN c.id END) AS integer) AS transcribed,
          CAST(COUNT(DISTINCT CASE WHEN c.latest_audit_id IS NOT NULL THEN c.id END) AS integer) AS audited,
          CAST(COUNT(DISTINCT CASE WHEN c.status = 'FAILED' THEN c.id END) AS integer) AS failed,
          CAST(COUNT(DISTINCT CASE WHEN c.status = 'CANCELLED' THEN c.id END) AS integer) AS cancelled,
          CAST(COUNT(DISTINCT CASE WHEN c.status = 'COMPLETED' THEN c.id END) AS integer) AS completed,
          CAST(COUNT(DISTINCT CASE WHEN c.status IN ('UPLOADED', 'VALIDATING', 'QUEUED') THEN c.id END) AS integer) AS queued,
          CAST(COUNT(DISTINCT CASE WHEN c.status = 'TRANSCRIBING' THEN c.id END) AS integer) AS transcribing,
          CAST(COUNT(DISTINCT CASE WHEN c.status = 'TRANSCRIPTION_REVIEW_REQUIRED' THEN c.id END) AS integer) AS "transcriptionReview",
          CAST(COUNT(DISTINCT CASE WHEN c.status IN ('TRANSCRIPTION_COMPLETED', 'AUDIT_QUEUED', 'AUDITING') THEN c.id END) AS integer) AS auditing,
          CAST(COUNT(DISTINCT CASE WHEN c.status = 'AUDIT_REVIEW_REQUIRED' THEN c.id END) AS integer) AS "auditReview"
        FROM calls c
        LEFT JOIN transcriptions t ON t.call_id = c.id
        WHERE c.created_at >= NOW() - interval '24 HOUR' ${callScope}
      `),
      db.execute(sql`
        SELECT stage, status, CAST(COUNT(*) AS integer) AS count
        FROM processing_jobs
        WHERE status IN ('pending', 'running', 'failed') ${jobScope}
        GROUP BY stage, status
      `),
      db.execute(sql`
        SELECT t.id, c.ref AS "callRef", t.created_at AS "createdAt"
        FROM transcriptions t
        INNER JOIN calls c ON c.id = t.call_id
        WHERE t.created_at >= NOW() - interval '30 MINUTE' ${callScope}
        ORDER BY t.created_at DESC
        LIMIT 12
      `),
      db.execute(sql`
        SELECT a.id, c.ref AS "callRef", a.score, a.status, a.created_at AS "createdAt"
        FROM audits a
        INNER JOIN calls c ON c.id = a.call_id
        WHERE a.created_at >= NOW() - interval '30 MINUTE' ${callScope}
        ORDER BY a.created_at DESC
        LIMIT 12
      `),
      getWorkerSettings(),
    ]);

    const summaryRow = rows<CallSummaryRow>(summaryResult)[0];
    const summary = {
      total: num(summaryRow?.total),
      transcribed: num(summaryRow?.transcribed),
      audited: num(summaryRow?.audited),
      failed: num(summaryRow?.failed),
      cancelled: num(summaryRow?.cancelled),
      completed: num(summaryRow?.completed),
      queued: num(summaryRow?.queued),
      transcribing: num(summaryRow?.transcribing),
      transcriptionReview: num(summaryRow?.transcriptionReview),
      auditing: num(summaryRow?.auditing),
      auditReview: num(summaryRow?.auditReview),
    };

    const jobs: Record<string, { pending: number; running: number; failed: number }> = {
      fetch: { pending: 0, running: 0, failed: 0 },
      transcribe: { pending: 0, running: 0, failed: 0 },
      audit: { pending: 0, running: 0, failed: 0 },
    };
    for (const row of rows<JobCountRow>(jobResult)) {
      const stage = jobs[row.stage];
      if (!stage || !(row.status in stage)) continue;
      stage[row.status as "pending" | "running" | "failed"] = num(row.count);
    }

    const transcribeActive = jobs.transcribe.pending + jobs.transcribe.running;
    const auditActive = jobs.audit.pending + jobs.audit.running;
    const transcriptionTotal = Math.max(0, summary.total - summary.cancelled);
    const transcriptionRemaining = Math.max(0, transcriptionTotal - summary.transcribed);
    const auditTotal = summary.transcribed;
    const auditRemaining = Math.max(0, auditTotal - summary.audited);

    return jsonOk({
      paused: settings.paused,
      windowHours: 24,
      calls: summary,
      jobs,
      activeJobs: {
        transcribe: transcribeActive,
        audit: auditActive,
        total: transcribeActive + auditActive,
      },
      progress: {
        transcription: {
          done: summary.transcribed,
          total: transcriptionTotal,
          remaining: transcriptionRemaining,
          percent: percent(summary.transcribed, transcriptionTotal),
        },
        audit: {
          done: summary.audited,
          total: auditTotal,
          remaining: auditRemaining,
          percent: percent(summary.audited, auditTotal),
        },
      },
      recentTranscriptions: rows<RecentTranscriptionRow>(transcriptionResult).map((row) => ({
        id: row.id,
        callRef: row.callRef,
        createdAt: row.createdAt,
      })),
      recentAudits: rows<RecentAuditRow>(auditResult).map((row) => ({
        id: row.id,
        callRef: row.callRef,
        score: row.score === null ? null : num(row.score),
        status: row.status,
        createdAt: row.createdAt,
      })),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
