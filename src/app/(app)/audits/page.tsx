import { CallDeleteButton } from "@/components/call-delete-button";
import Link from "next/link";
import { and, desc, eq, gte, isNull, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { audits, calls, campaigns, clients } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { callReportingDateRange, resolveFilters } from "@/lib/analytics";
import { Badge, LinkButton, PageHeader, Pager, ScoreBadge, StatCard, StatusBadge } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { FilterBar, TableShell, Td } from "@/components/forms";
import { ReviewQueue } from "@/components/lists";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

export default async function AuditsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireMenu("audits");
  const sp = await searchParams;
  const filters = resolveFilters(sp);
  const auditStatus = (Array.isArray(sp.auditStatus) ? sp.auditStatus[0] : sp.auditStatus) || "";
  const requestedPage = Number(Array.isArray(sp.page) ? sp.page[0] : sp.page || 1);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const scope = user.role === "SUPER_ADMIN" ? filters.clientId : user.clientId;

  const parts: (SQL | undefined)[] = [isNull(clients.deletedAt), sql`${calls.latestAuditId} is not null`];
  if (scope) parts.push(eq(calls.clientId, scope));
  if (filters.campaignId) parts.push(eq(calls.campaignId, filters.campaignId));
  if (filters.agentId) parts.push(eq(calls.agentId, filters.agentId));
  if (filters.status) parts.push(eq(calls.status, filters.status as never));
  if (auditStatus) parts.push(eq(audits.status, auditStatus as never));
  if (filters.scoreMin !== null) parts.push(gte(audits.score, filters.scoreMin));
  if (filters.scoreMax !== null) parts.push(lte(audits.score, filters.scoreMax));
  parts.push(callReportingDateRange(filters.from, filters.to));
  const where = and(...parts);

  const [rows, countRows, summary, reviewCalls, options] = await Promise.all([
    db
      .select({
        id: calls.id,
        ref: calls.ref,
        clientName: clients.name,
        campaignName: campaigns.name,
        agentName: calls.agentName,
        callDate: calls.callDate,
        score: audits.score,
        band: audits.band,
        coverage: audits.coverage,
        auditStatus: audits.status,
        model: audits.model,
        promptVersion: audits.promptVersion,
        simulated: audits.isSimulated,
        critical: calls.criticalViolations,
        needsReview: calls.needsReview,
        summaryText: audits.summary,
        callStatus: calls.status,
      })
      .from(calls)
      .innerJoin(audits, eq(audits.id, calls.latestAuditId))
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
      .where(where)
      .orderBy(desc(audits.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db
      .select({ total: sql<number>`CAST(COUNT(*) AS integer)` })
      .from(calls)
      .innerJoin(audits, eq(audits.id, calls.latestAuditId))
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .where(where),
    db
      .select({
        audited: sql<number>`CAST(COUNT(*) AS integer)`,
        processed: sql<number>`CAST(COUNT(*) FILTER (WHERE ${audits.status} <> 'NOT_AUDITABLE') AS integer)`,
        scored: sql<number>`CAST(COUNT(${audits.score}) AS integer)`,
        avgScore: sql<number>`CAST(COALESCE(AVG(${audits.score}), 0) AS double precision)`,
        passed: sql<number>`CAST(SUM(CASE WHEN ${audits.score} >= COALESCE(${audits.passingScore}, 80) THEN 1 ELSE 0 END) AS integer)`,
        review: sql<number>`CAST(SUM(CASE WHEN ${calls.needsReview} THEN 1 ELSE 0 END) AS integer)`,
        critical: sql<number>`CAST(COALESCE(SUM(${calls.criticalViolations}), 0) AS integer)`,
      })
      .from(calls)
      .innerJoin(audits, eq(audits.id, calls.latestAuditId))
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .where(where),
    db
      .select({
        id: calls.id,
        ref: calls.ref,
        clientName: clients.name,
        score: audits.score,
        status: calls.status,
        critical: calls.criticalViolations,
        agentName: calls.agentName,
        callDate: calls.callDate,
      })
      .from(calls)
      .innerJoin(audits, eq(audits.id, calls.latestAuditId))
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .where(and(eq(calls.needsReview, true), scope ? eq(calls.clientId, scope) : undefined))
      .orderBy(desc(calls.updatedAt))
      .limit(8),
    Promise.all([
      db.select({ id: clients.id, name: clients.name }).from(clients).where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined)),
      db.select({ id: campaigns.id, name: campaigns.name, clientId: campaigns.clientId }).from(campaigns).where(scope ? eq(campaigns.clientId, scope) : undefined),
      db.selectDistinct({ id: calls.agentId, name: calls.agentName }).from(calls).where(scope ? eq(calls.clientId, scope) : undefined),
      db.selectDistinct({ name: calls.supervisor }).from(calls).where(scope ? eq(calls.clientId, scope) : undefined),
      db.selectDistinct({ name: calls.team }).from(calls).where(scope ? eq(calls.clientId, scope) : undefined),
    ]),
  ]);

  const stats = summary[0];
  const [clientOpts, campaignOpts, agentOpts, supervisorOpts, teamOpts] = options;

  return (
    <div className="animate-fade">
      <PageHeader
        title="Audit results"
        description="Latest audit per call. Scores are computed by the deterministic engine; AI output is validated before persistence."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        <StatCard label="Audits processed" value={stats?.processed ?? 0} sub="AI audit completed" />
        <StatCard label="Scored" value={stats?.scored ?? 0} sub="Final score published" tone="brand" />
        <StatCard label="Needs review" value={stats?.review ?? 0} sub="Human decision required" tone="warn" />
        <StatCard label="Average score" value={stats?.avgScore ? Math.round(stats.avgScore * 10) / 10 : "—"} sub="Scored calls only" tone="brand" />
        <StatCard label="Pass rate" value={`${stats?.scored ? Math.round(((stats.passed || 0) / stats.scored) * 1000) / 10 : 0}%`} sub="Of scored calls" tone="success" />
        <StatCard label="Critical findings" value={stats?.critical ?? 0} tone="danger" />
      </div>
      <FilterBar options={{ clients: clientOpts, campaigns: campaignOpts, agents: agentOpts, supervisors: supervisorOpts, teams: teamOpts }} showScore />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {[
          { value: "", label: "All audits" },
          { value: "COMPLETED", label: "Completed" },
          { value: "REVIEW_REQUIRED", label: "Review required" },
          { value: "OVERRIDDEN", label: "Manually overridden" },
        ].map((s) => (
          <Link
            key={s.value}
            href={`/audits?${new URLSearchParams({ preset: filters.preset, ...(filters.clientId ? { clientId: filters.clientId } : {}), ...(s.value ? { auditStatus: s.value } : {}) }).toString()}`}
            className={`rounded-lg border px-2.5 py-1 text-[11px] ${auditStatus === s.value ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-surface text-muted hover:text-ink"}`}
          >
            {s.label}
          </Link>
        ))}
      </div>
      <div className="mb-4 overflow-hidden rounded-xl border border-line bg-surface">
        <TableShell head={["Call", "Client / campaign", "Agent", "Score", "Coverage", user.role === "SUPER_ADMIN" ? "Model / prompt" : "Prompt", "Audit status", "Call date", "Actions"]}>
          {rows.length === 0 ? (
            <tr>
              <Td colSpan={9} className="py-10 text-center text-muted">No audits match these filters.</Td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.id} className="align-top hover:bg-surface-2/60">
                <Td>
                  <Link href={`/calls/${r.id}`} className="font-mono text-[11px] font-medium text-ink hover:text-brand">{r.ref}</Link>
                  {r.critical ? <Badge tone="danger" className="ml-1">{r.critical} crit</Badge> : null}
                </Td>
                <Td>
                  <span className="block text-[11px]">{r.clientName}</span>
                  <span className="text-[10px] text-muted">{r.campaignName || "—"}</span>
                </Td>
                <Td className="text-[11px]">{r.agentName || "—"}</Td>
                <Td><ScoreBadge score={r.score} band={r.band} /></Td>
                <Td className="font-mono text-[11px]">{r.coverage !== null ? `${Math.round(r.coverage)}%` : "—"}</Td>
                <Td>
                  {user.role === "SUPER_ADMIN" ? <span className="block text-[10px]">{r.model}</span> : null}
                  <span className="text-[9.5px] text-muted">prompt v{r.promptVersion ?? "—"}{r.simulated ? " · simulated" : ""}</span>
                </Td>
                <Td>
                  <StatusBadge status={r.auditStatus} />
                  {r.needsReview ? <Badge tone="warn" className="mt-1 block w-fit">review</Badge> : null}
                </Td>
                <Td className="text-[10px] text-muted">{formatDate(r.callDate)}</Td>
                <Td>
                  <div className="flex items-center gap-1">
                  <LinkButton size="sm" variant="outline" href={`/calls/${r.id}`}>Open</LinkButton>
                  {["SUPER_ADMIN", "CLIENT_ADMIN"].includes(user.role) ? <CallDeleteButton id={r.id} reference={r.ref} /> : null}
                  </div>
                </Td>
              </tr>
            ))
          )}
        </TableShell>
        <Pager page={page} pageSize={PAGE_SIZE} total={countRows[0]?.total ?? 0} basePath="/audits" params={{ preset: filters.preset, clientId: filters.clientId || undefined, campaignId: filters.campaignId || undefined, auditStatus: auditStatus || undefined, scoreMin: filters.scoreMin?.toString(), scoreMax: filters.scoreMax?.toString() }} />
      </div>
      <ReviewQueue calls={reviewCalls} />
      <p className="mt-3 text-[11px] text-muted">
        Deterministic scoring excludes NOT_APPLICABLE parameters from the denominator, never treats UNABLE_TO_EVALUATE as a pass, and requires human review
        when mandatory parameters are unresolved or evidence confidence is low.
      </p>
    </div>
  );
}
