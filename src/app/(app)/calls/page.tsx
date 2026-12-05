import Link from "next/link";
import { and, desc, eq, gte, isNull, lte, sql, type SQL } from "drizzle-orm";
import { processingMessage } from "@/lib/http";
import { db } from "@/db";
import { calls, campaigns, clients, transcriptions } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { resolveFilters } from "@/lib/analytics";
import { Badge, PageHeader, Pager, ScoreBadge, StatusBadge } from "@/components/ui";
import { formatDate, formatDuration, formatCurrency } from "@/lib/format";
import { FilterBar, TableShell, Td } from "@/components/forms";
import { CallDeleteButton } from "@/components/call-delete-button";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

export default async function CallsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireMenu("calls");
  const sp = await searchParams;
  const filters = resolveFilters(sp);
  const requestedPage = Number(Array.isArray(sp.page) ? sp.page[0] : sp.page || 1);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const scope = user.role === "SUPER_ADMIN" ? filters.clientId : user.clientId;

  const parts: (SQL | undefined)[] = [isNull(clients.deletedAt)];
  if (scope) parts.push(eq(calls.clientId, scope));
  if (filters.campaignId) parts.push(eq(calls.campaignId, filters.campaignId));
  if (filters.agentId) parts.push(eq(calls.agentId, filters.agentId));
  if (filters.supervisor) parts.push(eq(calls.supervisor, filters.supervisor));
  if (filters.team) parts.push(eq(calls.team, filters.team));
  if (filters.status) parts.push(eq(calls.status, filters.status as never));
  if (filters.scoreMin !== null) parts.push(gte(calls.score, filters.scoreMin));
  if (filters.scoreMax !== null) parts.push(lte(calls.score, filters.scoreMax));
  parts.push(gte(calls.callDate, new Date(`${filters.from}T00:00:00Z`)));
  parts.push(lte(calls.callDate, new Date(`${filters.to}T23:59:59Z`)));
  const where = and(...parts);

  const [rows, countRows, options] = await Promise.all([
    db
      .select({
        id: calls.id,
        ref: calls.ref,
        status: calls.status,
        score: calls.score,
        band: calls.band,
        passingScore: calls.passingScore,
        agentName: calls.agentName,
        agentId: calls.agentId,
        supervisor: calls.supervisor,
        team: calls.team,
        callDate: calls.callDate,
        durationSeconds: calls.durationSeconds,
        language: calls.language,
        critical: calls.criticalViolations,
        needsReview: calls.needsReview,
        retryCount: calls.retryCount,
        failureReason: calls.failureReason,
        costAmount: calls.costAmount,
        clientId: clients.id,
        clientName: clients.name,
        campaignName: campaigns.name,
        transcriptionQuality: transcriptions.qualityStatus,
        simulated: transcriptions.isSimulated,
        source: calls.source,
      })
      .from(calls)
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
      .leftJoin(transcriptions, eq(transcriptions.callId, calls.id))
      .where(where)
      .orderBy(desc(calls.callDate))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db
      .select({ total: sql<number>`CAST(COUNT(*) AS integer)` })
      .from(calls)
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .where(where),
    Promise.all([
      db.select({ id: clients.id, name: clients.name }).from(clients).where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined)).orderBy(clients.name),
      db.select({ id: campaigns.id, name: campaigns.name, clientId: campaigns.clientId }).from(campaigns).where(scope ? eq(campaigns.clientId, scope) : undefined),
      db.selectDistinct({ id: calls.agentId, name: calls.agentName }).from(calls).where(scope ? eq(calls.clientId, scope) : undefined),
      db.selectDistinct({ name: calls.supervisor }).from(calls).where(scope ? eq(calls.clientId, scope) : undefined),
      db.selectDistinct({ name: calls.team }).from(calls).where(scope ? eq(calls.clientId, scope) : undefined),
    ]),
  ]);

  const [clientOpts, campaignOpts, agentOpts, supervisorOpts, teamOpts] = options;
  const total = countRows[0]?.total ?? 0;
  const canDelete = ["SUPER_ADMIN", "CLIENT_ADMIN"].includes(user.role);

  return (
    <div className="animate-fade">
      <PageHeader
        title="All calls"
        description={`${total.toLocaleString()} calls in scope · ${filters.label}. Open any call for the synchronized transcript, evidence and manual review.`}
        actions={<Link href="/upload" className="text-xs font-medium text-brand hover:underline">Upload more calls →</Link>}
      />
      <FilterBar
        options={{ clients: clientOpts, campaigns: campaignOpts, agents: agentOpts, supervisors: supervisorOpts, teams: teamOpts }}
        showScore
      />
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <TableShell head={["Call", "Client / campaign", "Agent", "Date", "Duration", "Score", "Status", ...(user.role === "SUPER_ADMIN" ? ["My cost"] : []), "Flags", ...(canDelete ? ["Actions"] : [])]}>
          {rows.length === 0 ? (
            <tr>
              <Td colSpan={(canDelete ? 9 : 8) + (user.role === "SUPER_ADMIN" ? 1 : 0)} className="py-10 text-center text-muted">
                No calls match these filters. Adjust the date range or upload call metadata.
              </Td>
            </tr>
          ) : (
            rows.map((c) => (
              <tr key={c.id} className="hover:bg-surface-2/60">
                <Td>
                  <Link href={`/calls/${c.id}`} className="font-mono text-[11px] font-medium text-ink hover:text-brand">
                    {c.ref}
                  </Link>
                  <span className="block text-[9.5px] uppercase tracking-wide text-muted">{c.source}</span>
                </Td>
                <Td>
                  <span className="block text-[11px]">{c.clientName}</span>
                  <span className="text-[10px] text-muted">{c.campaignName || "—"}</span>
                </Td>
                <Td>
                  <span className="block text-[11px]">{c.agentName || "Unknown"}</span>
                  <span className="text-[10px] text-muted">
                    {c.team || "—"} · {c.supervisor || "—"}
                  </span>
                </Td>
                <Td className="text-[10.5px] text-muted">{formatDate(c.callDate)}</Td>
                <Td className="font-mono text-[11px]">{formatDuration(c.durationSeconds)}</Td>
                <Td>
                  <ScoreBadge score={c.score} band={c.band} />
                  {c.passingScore ? <span className="block text-[9px] text-muted">pass {c.passingScore}</span> : null}
                </Td>
                <Td>
                  <StatusBadge status={c.status} />
                  {c.transcriptionQuality ? <span className="mt-0.5 block text-[9px] text-muted">STT {c.transcriptionQuality.replace(/_/g, " ").toLowerCase()}</span> : null}
                </Td>
                {user.role === "SUPER_ADMIN" ? <Td className="font-mono text-[11px]">{c.costAmount ? formatCurrency(c.costAmount, "INR") : "?"}</Td> : null}
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {c.needsReview ? <Badge tone="warn">review</Badge> : null}
                    {c.critical ? <Badge tone="danger">{c.critical} critical</Badge> : null}
                    {c.retryCount ? <Badge tone="neutral">{c.retryCount} retries</Badge> : null}
                    {c.simulated ? <Badge tone="neutral">simulated</Badge> : null}
                    {c.language ? <Badge tone="neutral">{c.language}</Badge> : null}
                  </div>
                  {c.failureReason ? <span className="mt-0.5 block max-w-[220px] truncate text-[9.5px] text-danger" title={processingMessage(c.failureReason, user.role === "SUPER_ADMIN") ?? undefined}>{processingMessage(c.failureReason, user.role === "SUPER_ADMIN")}</span> : null}
                </Td>
                {canDelete ? (
                  <Td>
                    <CallDeleteButton id={c.id} reference={c.ref} />
                  </Td>
                ) : null}
              </tr>
            ))
          )}
        </TableShell>
        <Pager page={page} pageSize={PAGE_SIZE} total={total} basePath="/calls" params={{ preset: filters.preset, clientId: filters.clientId || undefined, campaignId: filters.campaignId || undefined, agentId: filters.agentId || undefined, status: filters.status || undefined, scoreMin: filters.scoreMin?.toString(), scoreMax: filters.scoreMax?.toString(), from: filters.from, to: filters.to }} />
      </div>
    </div>
  );
}
