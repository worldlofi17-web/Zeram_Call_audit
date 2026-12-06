import Link from "next/link";
import { and, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { alertRules, alerts, calls, campaigns, clients, notificationJobs, notificationLogs } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { PageHeader, StatCard, StatusBadge, TabsNav } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { TableShell, Td } from "@/components/forms";
import { AlertRuleBuilder } from "@/components/admin";
import { AlertsTable, TestCriticalAlertButton } from "@/components/lists";

export const dynamic = "force-dynamic";

export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireMenu("alerts");
  const sp = await searchParams;
  const tab = (Array.isArray(sp.tab) ? sp.tab[0] : sp.tab) || "inbox";
  const severity = (Array.isArray(sp.severity) ? sp.severity[0] : sp.severity) || "";
  const scope = user.role === "SUPER_ADMIN" ? null : user.clientId;

  const parts: (SQL | undefined)[] = [isNull(clients.deletedAt)];
  if (scope) parts.push(eq(alerts.clientId, scope));
  if (severity) parts.push(eq(alerts.severity, severity as never));
  const where = and(...parts);

  const [alertRows, stats, notificationRows, rules, clientRows, campaignRows] = await Promise.all([
    db
      .select({
        id: alerts.id,
        type: alerts.type,
        severity: alerts.severity,
        subject: alerts.subject,
        message: alerts.message,
        status: alerts.status,
        requiresApproval: alerts.requiresApproval,
        createdAt: alerts.createdAt,
        callId: alerts.callId,
        callRef: calls.ref,
        clientName: clients.name,
      })
      .from(alerts)
      .innerJoin(clients, eq(alerts.clientId, clients.id))
      .leftJoin(calls, eq(alerts.callId, calls.id))
      .where(where)
      .orderBy(desc(alerts.createdAt))
      .limit(120),
    db
      .select({
        total: sql<number>`CAST(COUNT(*) AS integer)`,
        open: sql<number>`CAST(SUM(CASE WHEN ${alerts.status} = 'OPEN' THEN 1 ELSE 0 END) AS integer)`,
        approval: sql<number>`CAST(SUM(CASE WHEN ${alerts.status} = 'PENDING_APPROVAL' THEN 1 ELSE 0 END) AS integer)`,
        acknowledged: sql<number>`CAST(SUM(CASE WHEN ${alerts.status} = 'ACKNOWLEDGED' THEN 1 ELSE 0 END) AS integer)`,
        resolved: sql<number>`CAST(SUM(CASE WHEN ${alerts.status} = 'RESOLVED' THEN 1 ELSE 0 END) AS integer)`,
        critical: sql<number>`CAST(SUM(CASE WHEN ${alerts.severity} = 'CRITICAL' THEN 1 ELSE 0 END) AS integer)`,
      })
      .from(alerts)
      .innerJoin(clients, eq(alerts.clientId, clients.id))
      .where(scope ? eq(alerts.clientId, scope) : undefined),
    db
      .select({
        id: notificationJobs.id,
        alertId: notificationJobs.alertId,
        recipient: notificationJobs.recipient,
        subject: notificationJobs.subject,
        status: notificationJobs.status,
        attempts: notificationJobs.attempts,
        lastError: notificationJobs.lastError,
        provider: notificationJobs.provider,
        createdAt: notificationJobs.createdAt,
        sentAt: notificationJobs.sentAt,
        callRef: calls.ref,
        clientName: clients.name,
        logs: sql<number>`CAST((select count(*) from ${notificationLogs} where ${notificationLogs.notificationId} = ${notificationJobs.id}) AS integer)`,
      })
      .from(notificationJobs)
      .leftJoin(clients, eq(notificationJobs.clientId, clients.id))
      .leftJoin(alerts, eq(notificationJobs.alertId, alerts.id))
      .leftJoin(calls, eq(alerts.callId, calls.id))
      .where(scope ? eq(notificationJobs.clientId, scope) : undefined)
      .orderBy(desc(notificationJobs.createdAt))
      .limit(80),
    db.select().from(alertRules).where(scope ? eq(alertRules.clientId, scope) : undefined),
    db.select({ id: clients.id, name: clients.name, code: clients.code, status: clients.status }).from(clients).where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined)).orderBy(clients.name),
    db.select({ id: campaigns.id, name: campaigns.name, clientId: campaigns.clientId }).from(campaigns).where(scope ? eq(campaigns.clientId, scope) : undefined),
  ]);

  const notificationMap = new Map<string, { status: string; recipient: string }[]>();
  for (const n of notificationRows) {
    const alertId = n.alertId;
    if (!alertId) continue;
    notificationMap.set(alertId, [...(notificationMap.get(alertId) || []), { status: n.status, recipient: n.recipient }]);
  }
  const withNotifications = alertRows.map((a) => ({ ...a, notifications: notificationMap.get(a.id) || [] }));
  const s = stats[0];

  return (
    <div className="animate-fade">
      <PageHeader
        title="Critical alerts"
        description="Evidence-aware notifications with de-duplication, cooldowns and human approval. Uncertain attribution produces review-required notifications, never confirmed accusations."
        actions={<><Link href="/alerts?tab=delivery" className="text-xs font-medium text-brand hover:underline">View notification delivery →</Link>{(["SUPER_ADMIN", "CLIENT_ADMIN"].includes(user.role) && clientRows.some((client) => client.code === "CL-C0A3" && client.status === "ACTIVE")) && <TestCriticalAlertButton />}</>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Open alerts" value={s?.open ?? 0} tone="danger" sub={`${s?.critical ?? 0} critical severity`} />
        <StatCard label="Awaiting approval" value={s?.approval ?? 0} tone="warn" sub="Human approval before sending" />
        <StatCard label="Acknowledged" value={s?.acknowledged ?? 0} tone="info" />
        <StatCard label="Resolved" value={s?.resolved ?? 0} tone="success" />
        <StatCard label="Total alerts" value={s?.total ?? 0} tone="neutral" />
      </div>

      <TabsNav tabs={[{ key: "inbox", label: "Alert inbox" }, { key: "delivery", label: "Notification delivery" }, { key: "rules", label: "Alert rules" }]} active={tab} basePath="/alerts" />

      {tab === "inbox" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { value: "", label: "All severities" },
              { value: "CRITICAL", label: "Critical" },
              { value: "HIGH", label: "High" },
              { value: "MEDIUM", label: "Medium" },
              { value: "LOW", label: "Low" },
            ].map((sev) => (
              <Link
                key={sev.value}
                href={`/alerts?${new URLSearchParams({ ...(sev.value ? { severity: sev.value } : {}) }).toString()}`}
                className={`rounded-lg border px-2.5 py-1 text-[11px] ${severity === sev.value ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-surface text-muted hover:text-ink"}`}
              >
                {sev.label}
              </Link>
            ))}
          </div>
          <AlertsTable alerts={withNotifications} canAct={user.role !== "VIEWER"} />
        </div>
      ) : null}

      {tab === "delivery" ? (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <TableShell head={["Recipient", "Subject", "Call", "Provider", "Attempts", "Status", "Sent", "Error"]}>
            {notificationRows.length === 0 ? (
              <tr>
                <Td colSpan={8} className="py-8 text-center text-muted">No notification jobs yet.</Td>
              </tr>
            ) : (
              notificationRows.map((n) => (
                <tr key={n.id} className="hover:bg-surface-2/60">
                  <Td className="font-mono text-[10.5px]">{n.recipient}</Td>
                  <Td className="max-w-[280px] truncate text-[11px]">{n.subject}</Td>
                  <Td className="text-[10.5px] text-muted">{n.callRef || "—"}</Td>
                  <Td>
                    <StatusBadge status={n.provider === "simulated" ? "SIMULATED" : n.status} />
                    <span className="ml-1 text-[9.5px] text-muted">{n.provider || "—"}</span>
                  </Td>
                  <Td className="font-mono">{n.attempts}</Td>
                  <Td><StatusBadge status={n.status} /></Td>
                  <Td className="text-[10px] text-muted">{n.sentAt ? formatDate(n.sentAt) : "—"}</Td>
                  <Td className="max-w-[200px] text-[10px] text-danger">{n.lastError || <span className="text-muted">—</span>}</Td>
                </tr>
              ))
            )}
          </TableShell>
        </div>
      ) : null}

      {tab === "rules" ? (
        <AlertRuleBuilder
          rules={rules as any}
          clients={clientRows}
          campaigns={campaignRows}
          defaultClientId={user.role === "SUPER_ADMIN" ? undefined : user.clientId || undefined}
          role={user.role}
        />
      ) : null}
    </div>
  );
}
