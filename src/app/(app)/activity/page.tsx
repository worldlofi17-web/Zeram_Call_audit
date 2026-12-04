import { and, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { activityLogs, clients, users } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { Badge, PageHeader, Pager } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { TableShell, Td } from "@/components/forms";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 30;

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireMenu("activity");
  const sp = await searchParams;
  const action = (Array.isArray(sp.action) ? sp.action[0] : sp.action) || "";
  const page = Math.max(1, Number(Array.isArray(sp.page) ? sp.page[0] : sp.page || 1));
  const scope = user.role === "SUPER_ADMIN" ? null : user.clientId;

  const parts: (SQL | undefined)[] = [];
  if (scope) parts.push(eq(activityLogs.clientId, scope));
  if (action) parts.push(eq(activityLogs.action, action));
  const where = parts.length ? and(...parts) : undefined;

  const [rows, countRows, actionTypes] = await Promise.all([
    db
      .select({
        id: activityLogs.id,
        action: activityLogs.action,
        entityType: activityLogs.entityType,
        entityId: activityLogs.entityId,
        detail: activityLogs.detail,
        actorName: activityLogs.actorName,
        createdAt: activityLogs.createdAt,
        ip: activityLogs.ip,
        clientName: clients.name,
        userName: users.name,
      })
      .from(activityLogs)
      .leftJoin(clients, eq(activityLogs.clientId, clients.id))
      .leftJoin(users, eq(activityLogs.userId, users.id))
      .where(where)
      .orderBy(desc(activityLogs.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ total: sql<number>`CAST(COUNT(*) AS integer)` }).from(activityLogs).where(where),
    db.selectDistinct({ action: activityLogs.action }).from(activityLogs).where(scope ? eq(activityLogs.clientId, scope) : undefined).orderBy(activityLogs.action),
  ]);

  return (
    <div className="animate-fade">
      <PageHeader
        title="Activity logs"
        description="Immutable audit trail of logins, configuration changes, uploads, manual reviews, alerts and exports."
        actions={
          action ? (
            <a href="/activity" className="text-xs font-medium text-brand hover:underline">
              Clear filter
            </a>
          ) : null
        }
      />
      <div className="mb-3 flex flex-wrap gap-1.5">
        <a href="/activity" className={`rounded-lg border px-2.5 py-1 text-[11px] ${!action ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-surface text-muted hover:text-ink"}`}>
          All actions
        </a>
        {actionTypes.slice(0, 12).map((a) => (
          <a
            key={a.action}
            href={`/activity?action=${encodeURIComponent(a.action)}`}
            className={`rounded-lg border px-2.5 py-1 text-[11px] ${action === a.action ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-surface text-muted hover:text-ink"}`}
          >
            {a.action.replace(/_/g, " ")}
          </a>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <TableShell head={["Actor", "Action", "Entity", "Tenant", "Detail", "IP", "When"]}>
          {rows.length === 0 ? (
            <tr>
              <Td colSpan={7} className="py-8 text-center text-muted">No activity recorded for this filter.</Td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.id} className="align-top hover:bg-surface-2/60">
                <Td>
                  <span className="text-[11px] font-medium text-ink">{r.userName || r.actorName || "system"}</span>
                </Td>
                <Td>
                  <Badge tone="neutral">{r.action.replace(/_/g, " ")}</Badge>
                </Td>
                <Td className="text-[10.5px] text-muted">
                  {r.entityType || "—"}
                  {r.entityId ? <span className="block font-mono text-[9px]">{r.entityId.slice(0, 8)}…</span> : null}
                </Td>
                <Td className="text-[11px]">{r.clientName || "Platform"}</Td>
                <Td className="max-w-[300px]">
                  <span className="line-clamp-2 font-mono text-[9.5px] text-muted">{r.detail ? JSON.stringify(r.detail) : "—"}</span>
                </Td>
                <Td className="font-mono text-[9.5px] text-muted">{r.ip || "—"}</Td>
                <Td className="text-[10px] text-muted">{formatDate(r.createdAt)}</Td>
              </tr>
            ))
          )}
        </TableShell>
        <Pager page={page} pageSize={PAGE_SIZE} total={countRows[0]?.total ?? 0} basePath="/activity" params={{ action: action || undefined }} />
      </div>
      <p className="mt-3 text-[11px] text-muted">
        Activity logs never store transcript contents or credentials. Sensitive values are redacted before logging.
      </p>
    </div>
  );
}
