import { CallDeleteButton } from "@/components/call-delete-button";
import Link from "next/link";
import { and, desc, eq, gte, isNull, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { calls, campaigns, clients, transcriptions } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { resolveFilters } from "@/lib/analytics";
import { Badge, PageHeader, Pager, StatCard, StatusBadge } from "@/components/ui";
import { formatDate, formatDuration } from "@/lib/format";
import { FilterBar, TableShell, Td } from "@/components/forms";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

export default async function TranscriptionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireMenu("transcriptions");
  const sp = await searchParams;
  const filters = resolveFilters(sp);
  const requestedPage = Number(Array.isArray(sp.page) ? sp.page[0] : sp.page || 1);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const quality = (Array.isArray(sp.quality) ? sp.quality[0] : sp.quality) || "";
  const scope = user.role === "SUPER_ADMIN" ? filters.clientId : user.clientId;

  const parts: (SQL | undefined)[] = [isNull(clients.deletedAt)];
  if (scope) parts.push(eq(calls.clientId, scope));
  if (filters.campaignId) parts.push(eq(calls.campaignId, filters.campaignId));
  if (quality) parts.push(eq(transcriptions.qualityStatus, quality as never));
  parts.push(gte(calls.callDate, new Date(`${filters.from}T00:00:00Z`)));
  parts.push(lte(calls.callDate, new Date(`${filters.to}T23:59:59Z`)));
  const where = and(...parts);

  const [rows, countRows, summary, options] = await Promise.all([
    db
      .select({
        id: transcriptions.id,
        callId: calls.id,
        ref: calls.ref,
        clientName: clients.name,
        campaignName: campaigns.name,
        language: transcriptions.language,
        words: transcriptions.wordCount,
        duration: transcriptions.durationSeconds,
        speechPct: transcriptions.speechPercentage,
        wpm: transcriptions.wordsPerMinute,
        quality: transcriptions.qualityStatus,
        flags: transcriptions.qualityFlags,
        simulated: transcriptions.isSimulated,
        createdAt: transcriptions.createdAt,
        transcript: sql<string>`left(${transcriptions.transcript}, 180)`,
        score: calls.score,
      })
      .from(transcriptions)
      .innerJoin(calls, eq(transcriptions.callId, calls.id))
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
      .where(where)
      .orderBy(desc(transcriptions.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ total: sql<number>`CAST(COUNT(*) AS integer)` }).from(transcriptions).innerJoin(calls, eq(transcriptions.callId, calls.id)).innerJoin(clients, eq(calls.clientId, clients.id)).where(where),
    db
      .select({
        total: sql<number>`CAST(COUNT(*) AS integer)`,
        review: sql<number>`CAST(SUM(CASE WHEN ${transcriptions.qualityStatus} = 'REVIEW_REQUIRED' THEN 1 ELSE 0 END) AS integer)`,
        words: sql<number>`CAST(COALESCE(SUM(${transcriptions.wordCount}), 0) AS integer)`,
        hours: sql<number>`CAST(COALESCE(SUM(${transcriptions.durationSeconds}), 0) AS double precision) / 3600`,
        avgSpeech: sql<number>`CAST(COALESCE(AVG(${transcriptions.speechPercentage}), 0) AS double precision)`,
      })
      .from(transcriptions)
      .innerJoin(calls, eq(transcriptions.callId, calls.id))
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .where(where),
    Promise.all([
      db.select({ id: clients.id, name: clients.name }).from(clients).where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined)),
      db.select({ id: campaigns.id, name: campaigns.name, clientId: campaigns.clientId }).from(campaigns).where(scope ? eq(campaigns.clientId, scope) : undefined),
      db.selectDistinct({ id: calls.agentId, name: calls.agentName }).from(calls).where(scope ? eq(calls.clientId, scope) : undefined),
      db.selectDistinct({ name: calls.supervisor }).from(calls).where(scope ? eq(calls.clientId, scope) : undefined),
      db.selectDistinct({ name: calls.team }).from(calls).where(scope ? eq(calls.clientId, scope) : undefined),
    ]),
  ]);

  const stats = summary[0];
  const canDelete = ["SUPER_ADMIN", "CLIENT_ADMIN"].includes(user.role);
  const [clientOpts, campaignOpts, agentOpts, supervisorOpts, teamOpts] = options;

  return (
    <div className="animate-fade">
      <PageHeader
        title="Transcriptions"
        description="Verbatim STT output with quality-gate flags. Unreliable transcripts are blocked from AI auditing and flagged for human review."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Transcribed calls" value={stats?.total ?? 0} sub={`${Math.round((stats?.hours ?? 0) * 10) / 10} audio hours`} />
        <StatCard label="Review required" value={stats?.review ?? 0} tone="warn" sub="Blocked from AI auditing" />
        <StatCard label="Total words" value={(stats?.words ?? 0).toLocaleString()} tone="info" sub="Across transcripts in scope" />
        <StatCard label="Avg speech share" value={`${Math.round((stats?.avgSpeech ?? 0) * 10) / 10}%`} tone="brand" sub="From provider audio metrics" />
      </div>
      <FilterBar options={{ clients: clientOpts, campaigns: campaignOpts, agents: agentOpts, supervisors: supervisorOpts, teams: teamOpts }} showStatus={false} />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {[
          { value: "", label: "All quality states" },
          { value: "RELIABLE", label: "Reliable" },
          { value: "REVIEW_REQUIRED", label: "Review required" },
        ].map((q) => (
          <Link
            key={q.value}
            href={`/transcriptions?${new URLSearchParams({ ...(filters.clientId ? { clientId: filters.clientId } : {}), preset: filters.preset, ...(q.value ? { quality: q.value } : {}) }).toString()}`}
            className={`rounded-lg border px-2.5 py-1 text-[11px] ${quality === q.value ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-surface text-muted hover:text-ink"}`}
          >
            {q.label}
          </Link>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <TableShell head={["Call", "Client / campaign", "Language", "Words", "Duration", "Speech", "Quality", "Transcript preview", ...(canDelete ? ["Actions"] : [])]}>
          {rows.length === 0 ? (
            <tr>
              <Td colSpan={canDelete ? 9 : 8} className="py-10 text-center text-muted">No transcriptions match these filters.</Td>
            </tr>
          ) : (
            rows.map((t) => (
              <tr key={t.id} className="align-top hover:bg-surface-2/60">
                <Td>
                  <Link href={`/calls/${t.callId}`} className="font-mono text-[11px] font-medium text-ink hover:text-brand">{t.ref}</Link>
                  <span className="block text-[9.5px] text-muted">{formatDate(t.createdAt)}</span>
                </Td>
                <Td>
                  <span className="block text-[11px]">{t.clientName}</span>
                  <span className="text-[10px] text-muted">{t.campaignName || "—"}</span>
                </Td>
                <Td><Badge tone="neutral">{t.language || "auto"}</Badge></Td>
                <Td className="font-mono">{t.words}</Td>
                <Td className="font-mono text-[11px]">{formatDuration(t.duration)}</Td>
                <Td className="font-mono text-[11px]">{t.speechPct !== null ? `${Math.round(t.speechPct)}%` : "—"}</Td>
                <Td>
                  <StatusBadge status={t.quality} />
                  {t.simulated ? <Badge tone="neutral" className="mt-1 block w-fit">simulated</Badge> : null}
                  {t.flags?.length ? <span className="mt-1 block text-[9px] text-warn">{t.flags.map((f) => f.code).join(", ")}</span> : null}
                </Td>
                <Td className="max-w-[280px]">
                  <span className="line-clamp-2 text-[10.5px] text-muted">{t.transcript}…</span>
                </Td>
                {canDelete ? <Td><CallDeleteButton id={t.callId} reference={t.ref} /></Td> : null}
              </tr>
            ))
          )}
        </TableShell>
        <Pager page={page} pageSize={PAGE_SIZE} total={countRows[0]?.total ?? 0} basePath="/transcriptions" params={{ preset: filters.preset, clientId: filters.clientId || undefined, campaignId: filters.campaignId || undefined, quality: quality || undefined }} />
      </div>
    </div>
  );
}
