import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  alertRules,
  alerts,
  auditParameters,
  callCostLedger,
  calls,
  campaigns,
  clients,
  generatedReports,
  notificationJobs,
  promptTemplates,
  users,
} from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { Badge, Card, CardHeader, EmptyState, LinkButton, PageHeader, ScoreBadge, StatCard, StatusBadge, TabsNav } from "@/components/ui";
import { formatDate, formatNumber, formatCurrency } from "@/lib/format";
import { TableShell, Td } from "@/components/forms";
import { AlertRuleBuilder, CampaignManager, ClientSettingsForm, DangerZone, ParameterBuilder, UserManager } from "@/components/admin";
import { PromptStudio } from "@/components/prompt-studio";
import { AlertsTable } from "@/components/lists";
import { WalletManager } from "@/components/wallet";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "wallet", label: "Wallet" },
  { key: "campaigns", label: "Campaigns" },
  { key: "calls", label: "Calls" },
  { key: "configuration", label: "Audit Configuration" },
  { key: "prompts", label: "Prompts" },
  { key: "users", label: "Users" },
  { key: "alerts", label: "Alerts" },
  { key: "reports", label: "Reports" },
  { key: "settings", label: "Settings" },
];

export default async function ClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireMenu("clients", ["SUPER_ADMIN", "CLIENT_ADMIN"]);
  const { id } = await params;
  const sp = await searchParams;
  const tab = (Array.isArray(sp.tab) ? sp.tab[0] : sp.tab) || "overview";
  if (user.role !== "SUPER_ADMIN" && user.clientId !== id) notFound();

  const client = (await db.select().from(clients).where(and(eq(clients.id, id), isNull(clients.deletedAt))).limit(1))[0];
  if (!client) notFound();
  if (client.status === "SUSPENDED" && user.role !== "SUPER_ADMIN") redirect("/dashboard?denied=1");

  const [clientCampaigns, parameters, prompts, clientUsers, rules, clientAlerts, reports, recentCalls, stats, notes, walletLedger] = await Promise.all([
    db.select().from(campaigns).where(eq(campaigns.clientId, id)).orderBy(campaigns.name),
    db.select().from(auditParameters).where(eq(auditParameters.clientId, id)).orderBy(auditParameters.displayOrder),
    db.select().from(promptTemplates).where(eq(promptTemplates.clientId, id)).orderBy(promptTemplates.name),
    db
      .select({ id: users.id, name: users.name, email: users.email, phone: users.phone, designation: users.designation, role: users.role, clientId: users.clientId, status: users.status, menuAccess: users.menuAccess, lastLoginAt: users.lastLoginAt })
      .from(users)
      .where(and(eq(users.clientId, id), isNull(users.deletedAt))),
    db.select().from(alertRules).where(eq(alertRules.clientId, id)),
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
      .where(eq(alerts.clientId, id))
      .orderBy(desc(alerts.createdAt))
      .limit(40),
    db.select().from(generatedReports).where(eq(generatedReports.clientId, id)).orderBy(desc(generatedReports.createdAt)).limit(20),
    db
      .select({
        id: calls.id,
        ref: calls.ref,
        status: calls.status,
        score: calls.score,
        band: calls.band,
        agentName: calls.agentName,
        campaignName: campaigns.name,
        callDate: calls.callDate,
        critical: calls.criticalViolations,
        costAmount: calls.costAmount,
      })
      .from(calls)
      .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
      .where(eq(calls.clientId, id))
      .orderBy(desc(calls.callDate))
      .limit(12),
    db
      .select({
        total: sql<number>`CAST(COUNT(*) AS integer)`,
        audited: sql<number>`CAST(COUNT(${calls.latestAuditId}) AS integer)`,
        avgScore: sql<number>`CAST(COALESCE(AVG(${calls.score}), 0) AS double precision)`,
        failed: sql<number>`CAST(SUM(CASE WHEN ${calls.status} = 'FAILED' THEN 1 ELSE 0 END) AS integer)`,
        review: sql<number>`CAST(SUM(CASE WHEN ${calls.needsReview} THEN 1 ELSE 0 END) AS integer)`,
        critical: sql<number>`CAST(COALESCE(SUM(${calls.criticalViolations}), 0) AS integer)`,
      })
      .from(calls)
      .where(eq(calls.clientId, id)),
    db
      .select({ count: sql<number>`CAST(COUNT(*) AS integer)`, pending: sql<number>`CAST(SUM(CASE WHEN ${notificationJobs.status} = 'PENDING' THEN 1 ELSE 0 END) AS integer)` })
      .from(notificationJobs)
      .where(eq(notificationJobs.clientId, id)),
    db
      .select({
        id: callCostLedger.id,
        entryType: callCostLedger.entryType,
        amount: callCostLedger.amount,
        currency: callCostLedger.currency,
        reason: callCostLedger.reason,
        balanceAfter: callCostLedger.balanceAfter,
        createdAt: callCostLedger.createdAt,
        callId: callCostLedger.callId,
        callRef: calls.ref,
        createdByName: users.name,
      })
      .from(callCostLedger)
      .leftJoin(calls, eq(callCostLedger.callId, calls.id))
      .leftJoin(users, eq(callCostLedger.createdBy, users.id))
      .where(eq(callCostLedger.clientId, id))
      .orderBy(desc(callCostLedger.createdAt))
      .limit(200),
  ]);

  const notificationMap = new Map<string, { status: string; recipient: string }[]>();
  const notificationRows = await db
    .select({ alertId: notificationJobs.alertId, status: notificationJobs.status, recipient: notificationJobs.recipient })
    .from(notificationJobs)
    .innerJoin(alerts, eq(notificationJobs.alertId, alerts.id))
    .where(eq(alerts.clientId, id));
  for (const n of notificationRows) {
    if (!n.alertId) continue;
    notificationMap.set(n.alertId, [...(notificationMap.get(n.alertId) || []), { status: n.status, recipient: n.recipient }]);
  }
  const alertsWithNotifications = clientAlerts.map((a) => ({ ...a, notifications: notificationMap.get(a.id) || [] }));

  const campaignOptions = clientCampaigns.map((c) => ({ id: c.id, name: c.name, clientId: c.clientId }));
  const clientOption = [{ id: client.id, name: client.name }];
  const summary = stats[0];
  const notifications = notes[0];

  return (
    <div className="animate-fade">
      <PageHeader
        breadcrumb={[{ label: "Clients", href: "/clients" }, { label: client.name }]}
        title={client.name}
        description={`${client.code} · ${client.industry || "Industry not set"} · ${client.timezone} · passing score ${client.passingScore}`}
        actions={
          <>
            <StatusBadge status={client.status} />
            <LinkButton href={`/calls?clientId=${client.id}`} size="sm" variant="secondary">View calls</LinkButton>
            <LinkButton href={`/reports`} size="sm">Reports</LinkButton>
          </>
        }
      />

      <TabsNav tabs={TABS} active={tab} basePath={`/clients/${client.id}`} />

      {tab === "overview" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Total calls" value={formatNumber(summary?.total ?? 0)} sub={`${summary?.audited ?? 0} audited`} />
            <StatCard label="Average QA score" value={summary?.avgScore ? Math.round(summary.avgScore * 10) / 10 : "—"} tone="brand" sub="Weighted deterministic score" />
            <StatCard label="Critical findings" value={formatNumber(summary?.critical ?? 0)} tone="danger" sub={`${summary?.review ?? 0} calls need review`} />
            <StatCard label="Failed calls" value={formatNumber(summary?.failed ?? 0)} tone="warn" sub={`${notifications?.pending ?? 0} pending notifications`} />
            <StatCard label="Active parameters" value={parameters.filter((p) => p.active).length} tone="info" sub={`${prompts.filter((p) => p.active).length} active prompt`} />
            <StatCard
              label="Wallet balance"
              value={formatCurrency(client.balanceAmount, client.currency || "INR")}
              tone={Number(client.costPerSuccessfulAudit) > 0 && Number(client.balanceAmount) < Number(client.costPerSuccessfulAudit) ? "danger" : "success"}
              sub={Number(client.costPerSuccessfulAudit) > 0 ? `${formatCurrency(client.costPerSuccessfulAudit, client.currency || "INR")} per successful audit` : "No per-audit rate set"}
              href={`/clients/${client.id}?tab=wallet`}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title="Recent calls" action={<LinkButton size="sm" variant="outline" href={`/calls?clientId=${client.id}`}>All calls</LinkButton>} />
              {recentCalls.length ? (
                <TableShell head={["Call", "Agent", "Campaign", "Score", "Status", "Date"]} dense>
                  {recentCalls.map((c) => (
                    <tr key={c.id} className="hover:bg-surface-2/60">
                      <Td>
                        <Link href={`/calls/${c.id}`} className="font-mono text-[10.5px] font-medium text-ink hover:text-brand">
                          {c.ref}
                        </Link>
                      </Td>
                      <Td className="text-[11px]">{c.agentName || "—"}</Td>
                      <Td className="text-[11px]">{c.campaignName || "—"}</Td>
                      <Td><ScoreBadge score={c.score} band={c.band} /></Td>
                      <Td><StatusBadge status={c.status} /></Td>
                      <Td className="text-[10px] text-muted">{formatDate(c.callDate)}</Td>
                    </tr>
                  ))}
                </TableShell>
              ) : (
                <EmptyState title="No calls yet" description="Upload call metadata to start auditing this tenant." action={<LinkButton href="/upload" size="sm">Upload calls</LinkButton>} />
              )}
            </Card>
            <Card>
              <CardHeader title="Tenant profile" />
              <dl className="space-y-2 p-4 text-[11px]">
                {[
                  ["Client ID", client.code],
                  ["Contact", `${client.contactName || "—"}`],
                  ["Email", client.contactEmail || "—"],
                  ["Phone", client.contactPhone || "—"],
                  ["Address", client.address || "—"],
                  ["Default language", client.defaultLanguage],
                  ["Daily reports", (client.dailyReportRecipients || []).join(", ") || "—"],
                  ["Weekly reports", (client.weeklyReportRecipients || []).join(", ") || "—"],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2 border-b border-line pb-1.5 last:border-0">
                    <dt className="shrink-0 text-muted">{k}</dt>
                    <dd className="truncate text-right text-ink-soft" title={v}>{v}</dd>
                  </div>
                ))}
              </dl>
              {client.notes ? <p className="border-t border-line p-4 text-[11px] text-muted">{client.notes}</p> : null}
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "wallet" ? (
        <WalletManager
          clientId={client.id}
          clientName={client.name}
          balance={Number(client.balanceAmount || 0)}
          rate={Number(client.costPerSuccessfulAudit || 0)}
          currency={client.currency || "INR"}
          ledger={walletLedger.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))}
          role={user.role}
        />
      ) : null}

      {tab === "campaigns" ? (
        <CampaignManager
          campaigns={clientCampaigns}
          clients={clientOption}
          prompts={prompts.map((p) => ({ id: p.id, name: p.name, clientId: p.clientId }))}
          role={user.role}
          defaultClientId={client.id}
        />
      ) : null}

      {tab === "calls" ? (
        <Card>
          <CardHeader title="Calls" subtitle="Full call history for this tenant" action={<LinkButton size="sm" href={`/calls?clientId=${client.id}`}>Open filtered call list</LinkButton>} />
          <TableShell head={["Call", "Agent", "Campaign", "Score", "Status", "Date"]}>
            {recentCalls.map((c) => (
              <tr key={c.id}>
                <Td><Link href={`/calls/${c.id}`} className="font-mono text-[10.5px] text-brand">{c.ref}</Link></Td>
                <Td>{c.agentName || "—"}</Td>
                <Td>{c.campaignName || "—"}</Td>
                <Td><ScoreBadge score={c.score} band={c.band} /></Td>
                <Td><StatusBadge status={c.status} /></Td>
                <Td className="text-[10px] text-muted">{formatDate(c.callDate)}</Td>
              </tr>
            ))}
          </TableShell>
        </Card>
      ) : null}

      {tab === "configuration" ? (
        <div className="space-y-4">
          <ParameterBuilder parameters={parameters} clientId={client.id} role={user.role} />
          <AlertRuleBuilder rules={rules as any} clients={clientOption} campaigns={campaignOptions} defaultClientId={client.id} role={user.role} />
        </div>
      ) : null}

      {tab === "prompts" ? (
        <PromptStudio
          prompts={prompts.map((p) => ({ ...p, updatedAt: p.updatedAt.toISOString() }))}
          clients={clientOption}
          campaigns={campaignOptions}
          role={user.role}
        />
      ) : null}

      {tab === "users" ? <UserManager users={clientUsers} clients={clientOption} role={user.role} currentUserId={user.id} /> : null}

      {tab === "alerts" ? (
        <div className="space-y-4">
          <AlertsTable alerts={alertsWithNotifications as any} canAct={user.role !== "VIEWER"} />
          <AlertRuleBuilder rules={rules as any} clients={clientOption} campaigns={campaignOptions} defaultClientId={client.id} role={user.role} />
        </div>
      ) : null}

      {tab === "reports" ? (
        <Card>
          <CardHeader title="Generated reports" subtitle="Every export is tenant-scoped and honours the stored filters." action={<LinkButton size="sm" href="/reports">Report centre</LinkButton>} />
          {reports.length === 0 ? (
            <EmptyState title="No reports generated yet" />
          ) : (
            <TableShell head={["Type", "Format", "Rows", "Status", "Created", "Download"]}>
              {reports.map((r) => (
                <tr key={r.id}>
                  <Td>{r.type.replace(/_/g, " ")}</Td>
                  <Td><Badge tone="neutral">{r.format}</Badge></Td>
                  <Td>{r.rows}</Td>
                  <Td><StatusBadge status={r.status} /></Td>
                  <Td className="text-[10px] text-muted">{formatDate(r.createdAt)}</Td>
                  <Td><LinkButton size="sm" variant="outline" href={`/api/reports/${r.id}/download`}>Download</LinkButton></Td>
                </tr>
              ))}
            </TableShell>
          )}
        </Card>
      ) : null}

      {tab === "settings" ? (
        <div className="space-y-4">
          <ClientSettingsForm
            client={{
              id: client.id,
              code: client.code,
              name: client.name,
              industry: client.industry,
              contactName: client.contactName,
              contactEmail: client.contactEmail,
              contactPhone: client.contactPhone,
              address: client.address,
              timezone: client.timezone,
              status: client.status,
              defaultLanguage: client.defaultLanguage,
              passingScore: client.passingScore,
              balanceAmount: client.balanceAmount,
              currency: client.currency,
              costPerSuccessfulAudit: client.costPerSuccessfulAudit,
              notes: client.notes,
              criticalAlertRecipients: client.criticalAlertRecipients,
              ccRecipients: client.ccRecipients,
              dailyReportRecipients: client.dailyReportRecipients,
              weeklyReportRecipients: client.weeklyReportRecipients,
            }}
            role={user.role}
          />
          {user.role === "SUPER_ADMIN" ? <DangerZone clientId={client.id} /> : null}
        </div>
      ) : null}
    </div>
  );
}
