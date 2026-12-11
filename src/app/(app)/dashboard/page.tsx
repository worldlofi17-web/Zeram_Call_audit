import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Gauge,
  Users,
} from "lucide-react";
import { canAccessMenu } from "@/lib/navigation";
import { qaOverview, type Metric } from "@/lib/qa-overview";
import { requireMenu } from "@/lib/auth";
import { getDashboardData, resolveFilters } from "@/lib/analytics";
import { FilterBar } from "@/components/forms";
import { HBarChart, PassFailDonut, ScoreTrendChart, SpeechSplitChart, VBarChart, VolumeTrendChart } from "@/components/charts";
import { Badge, Card, CardHeader, EmptyState, LinkButton, PageHeader, ScoreBadge, StatCard, StatusBadge } from "@/components/ui";
import { formatDate, formatNumber } from "@/lib/format";
import { TableShell, Td } from "@/components/forms";

export const dynamic = "force-dynamic";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireMenu("dashboard");
  const query = await searchParams;
  const filters = resolveFilters(query);
  const metric = query.metric === "audited" || query.metric === "scored" || query.metric === "pending" ? query.metric : null;
  const canCoach = canAccessMenu(user.role, user.menuAccess, "coaching");
  const [data, qa] = await Promise.all([getDashboardData(user, filters), qaOverview(user, filters, metric, canCoach)]);
  const metricLink = (value: Metric) => {
    const params = new URLSearchParams();
    for (const [key, entry] of Object.entries(query)) if (typeof entry === "string") params.set(key, entry);
    params.set("metric", value);
    return `/dashboard?${params}#qa-detail`;
  };
  const { kpis, charts, filters: activeFilters } = data;
  const options = data.filterOptions;

  const coachingFilters = new URLSearchParams({ from: filters.from, to: filters.to });
  for (const key of ["campaignId", "agentId", "clientId"] as const) {
    if (filters[key]) coachingFilters.set(key, filters[key]);
  }

  return (
    <div className="animate-fade">
      <PageHeader
        title="Quality overview"
        description={`${user.role === "SUPER_ADMIN" ? "All client tenants" : user.clientName || "Your organisation"} · ${activeFilters.label}`}
        actions={
          <>
            <LinkButton href="/upload" size="sm" variant="secondary">Upload calls</LinkButton>
            <LinkButton href="/reports" size="sm">Generate report</LinkButton>
          </>
        }
      />

      <FilterBar options={options} showClient={user.role === "SUPER_ADMIN"} showTeams={false} showStatus={false} />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Audited calls" value={formatNumber(qa.totals.audited)} icon={<BarChart3 className="h-4 w-4" />} tone="success" href={metricLink("audited")} />
        <StatCard label="Average final QA score" value={qa.totals.avg === null ? "No final scores" : formatNumber(qa.totals.avg, 1)}
          sub={`${formatNumber(qa.totals.scored)} scored calls`} icon={<Gauge className="h-4 w-4" />} tone="brand" href={metricLink("scored")} />
        <StatCard label="Human review pending" value={formatNumber(qa.totals.pending)} icon={<AlertTriangle className="h-4 w-4" />} tone="warn" href={metricLink("pending")} />
        <StatCard label="Open coaching" value={canCoach ? formatNumber(qa.totals.open) : "Restricted"} icon={<Users className="h-4 w-4" />} tone="info" href={canCoach ? `/coaching?${coachingFilters}` : undefined} />
      </div>

      {metric && <section id="qa-detail" className="mb-4"><Card>
        <CardHeader title={metric === "scored" ? "Final scores" : metric === "pending" ? "Human review pending" : "Audited calls"} subtitle="Latest 25 matching calls" />
        {qa.detail.length === 0 ? <EmptyState title="No matching calls" /> : <TableShell head={["Call", "Status", "Final score"]}>
          {qa.detail.map((call) => <tr key={call.id}><Td><Link className="text-brand hover:underline" href={`/calls/${call.id}`}>{call.ref}</Link></Td>
            <Td><StatusBadge status={call.status} /></Td><Td><ScoreBadge score={call.status === "COMPLETED" ? call.score : null} /></Td></tr>)}
        </TableShell>}
      </Card></section>}

      <Card className="mb-4">
        <CardHeader title="Agent QA" subtitle="Calls linked to the agent roster in this date range" />
        {qa.roster.length === 0 ? <EmptyState title="No linked agent calls in this range" /> :
          <TableShell head={["Agent", "Finalized audits", "Average final score", "Most-missed criterion", "Open coaching", "Next due"]}>
            {qa.roster.map((row) => <tr key={row.id}>
              <Td><span className="font-medium">{row.agent}</span>{user.role === "SUPER_ADMIN" && <span className="block text-muted">{row.client}</span>}</Td>
              <Td>{row.finalized}</Td><Td>{row.avg === null ? "No final scores" : `${formatNumber(row.avg, 1)} · ${row.scored} scored`}</Td>
              <Td>{row.missed ?? "—"}</Td><Td>{canCoach ? row.open : "—"}</Td><Td>{row.due ?? "—"}</Td>
            </tr>)}
          </TableShell>}
      </Card>

      {kpis.totalCalls === 0 ? (
        <Card className="mb-4 border-brand/30 bg-brand-soft/30">
          <CardHeader
            title="Get started in three steps"
            subtitle="No call data yet. Create a client, add a campaign, then upload an Excel/CSV file — the dashboard fills in automatically."
            action={<Badge tone="brand">Onboarding</Badge>}
          />
          <div className="grid gap-3 p-4 sm:grid-cols-3">
            {[
              { step: "1", title: kpis.totalClients === 0 ? "Create a client" : "Client ready", text: "Each client gets default audit parameters and a baseline prompt.", href: "/clients", cta: "Open clients" },
              { step: "2", title: "Add a campaign", text: "Campaigns group calls with their own passing threshold.", href: "/campaigns", cta: "Open campaigns" },
              { step: "3", title: "Upload calls", text: "Only a recording URL column is required; other fields are optional.", href: "/upload", cta: "Upload Excel" },
            ].map((s) => (
              <div key={s.step} className="rounded-lg border border-line bg-surface p-3">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-[11px] font-semibold text-white">{s.step}</span>
                <p className="mt-2 text-xs font-semibold text-ink">{s.title}</p>
                <p className="mt-0.5 text-[10.5px] text-muted">{s.text}</p>
                <LinkButton href={s.href} size="sm" variant="outline" className="mt-2">
                  {s.cta}
                </LinkButton>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <details className="mb-4 rounded-xl border border-line bg-surface p-4">
      <summary className="cursor-pointer font-medium text-ink">QA trends</summary>
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Daily call volume" subtitle="Ingested calls, audited calls and failed processing" action={<Badge tone="brand">{activeFilters.label}</Badge>} />
          <div className="h-64 p-3">
            {charts.daily.length ? <VolumeTrendChart data={charts.daily} /> : <EmptyState title="No calls in this range" description="Adjust the filters or upload call metadata." />}
          </div>
        </Card>
        <Card>
          <CardHeader title="Pass vs fail distribution" subtitle="Based on deterministic score vs passing threshold" />
          <div className="h-64 p-3">
            {kpis.totalCalls ? <PassFailDonut data={charts.passFail} /> : <EmptyState title="No audits yet" />}
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Audit score trend" subtitle="Average weighted QA score per day" />
          <div className="h-56 p-3">
            {charts.daily.length ? <ScoreTrendChart data={charts.daily} /> : <EmptyState title="No score trend available" />}
          </div>
        </Card>
        <Card>
          <CardHeader title="Speech vs silence" subtitle="Average speech share from audio metrics" />
          <div className="h-56 p-3">
            {charts.speechSplit[0].value ? <SpeechSplitChart data={charts.speechSplit} /> : <EmptyState title="No audio metrics yet" />}
          </div>
        </Card>

        <Card>
          <CardHeader title="Client-wise QA scores" subtitle="Average score by tenant" />
          <div className="h-56 p-3">
            {charts.byClient.length ? <HBarChart data={charts.byClient} bars={[{ key: "avgScore", name: "Avg score" }]} /> : <EmptyState title="No client scores yet" />}
          </div>
        </Card>
        <Card>
          <CardHeader title="Campaign-wise QA scores" subtitle="Where quality risk concentrates" />
          <div className="h-56 p-3">
            {charts.byCampaign.length ? <HBarChart data={charts.byCampaign} bars={[{ key: "avgScore", name: "Avg score", color: "#0ea5e9" }]} /> : <EmptyState title="No campaign scores yet" />}
          </div>
        </Card>
        <Card>
          <CardHeader title="Agent performance" subtitle="Highest scoring agents in scope" />
          <div className="h-56 p-3">
            {charts.byAgent.length ? <HBarChart data={charts.byAgent} bars={[{ key: "avgScore", name: "Avg score", color: "#10b981" }]} /> : <EmptyState title="No agent data" />}
          </div>
        </Card>

        <Card>
          <CardHeader title="Top failed parameters" subtitle="Failure count in the selected period" />
          <div className="h-56 p-3">
            {charts.topFailedParameters.length ? (
              <VBarChart data={charts.topFailedParameters.map((p) => ({ name: p.name, failures: p.failures, unable: p.unable }))} bars={[{ key: "failures", name: "Failures", color: "#ef4444" }, { key: "unable", name: "Unable to evaluate", color: "#f59e0b" }]} />
            ) : (
              <EmptyState title="No parameter failures" />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Critical violation trend" subtitle="Severity mix per day" />
          <div className="h-56 p-3">
            {charts.violationTrend.length ? (
              <VBarChart data={charts.violationTrend.map((v) => ({ name: v.day, critical: v.critical, high: v.high, other: v.other }))} bars={[{ key: "critical", name: "Critical", color: "#dc2626" }, { key: "high", name: "High", color: "#f59e0b" }, { key: "other", name: "Other", color: "#94a3b8" }]} />
            ) : (
              <EmptyState title="No violations in range" description="A clean period for this filter combination." />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Call outcome distribution" subtitle="AI-classified outcomes, deterministic scoring" />
          <div className="h-56 p-3">
            {charts.outcomes.length ? <HBarChart data={charts.outcomes.map((o) => ({ name: o.name.replace(/_/g, " "), value: o.value }))} bars={[{ key: "value", name: "Calls", color: "#8b5cf6" }]} /> : <EmptyState title="No outcomes yet" />}
          </div>
        </Card>
      </div>

      </details>
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Recent calls"
            subtitle="Newest activity in the selected scope"
            action={<LinkButton size="sm" variant="outline" href="/calls">View all calls</LinkButton>}
          />
          {data.recentCalls.length === 0 ? (
            <EmptyState title="No calls match these filters" description="Try a wider date range or upload new call metadata." action={<LinkButton href="/upload" size="sm">Upload calls</LinkButton>} />
          ) : (
            <TableShell head={["Call", "Client / campaign", "Agent", "Score", "Status", "Date"]}>
              {data.recentCalls.map((c) => (
                <tr key={c.id} className="hover:bg-surface-2/60">
                  <Td>
                    <Link href={`/calls/${c.id}`} className="font-mono text-[11px] font-medium text-ink hover:text-brand">
                      {c.ref}
                    </Link>
                    {c.review ? <Badge tone="warn" className="ml-1">review</Badge> : null}
                  </Td>
                  <Td>
                    <span className="block text-[11px]">{c.client}</span>
                    <span className="text-[10px] text-muted">{c.campaign || "—"}</span>
                  </Td>
                  <Td className="text-[11px]">{c.agent || "Unknown"}</Td>
                  <Td>
                    <ScoreBadge score={c.score} band={c.band} />
                  </Td>
                  <Td>
                    <StatusBadge status={c.status} />
                  </Td>
                  <Td className="text-[10px] text-muted">{formatDate(c.callDate)}</Td>
                </tr>
              ))}
            </TableShell>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Latest critical alerts" action={<LinkButton size="sm" variant="ghost" href="/alerts">Inbox</LinkButton>} />
            {data.recentAlerts.length === 0 ? (
              <EmptyState title="No alerts" description="Critical findings will appear here." />
            ) : (
              <ul className="divide-y divide-line">
                {data.recentAlerts.map((a) => (
                  <li key={a.id} className="p-3">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={a.severity} />
                      <StatusBadge status={a.status} />
                      <span className="ml-auto text-[10px] text-muted">{formatDate(a.createdAt)}</span>
                    </div>
                    <Link href={a.callId ? `/calls/${a.callId}` : "/alerts"} className="mt-1 block text-[11px] font-medium text-ink hover:text-brand">
                      {a.subject}
                    </Link>
                    <p className="text-[10px] text-muted">
                      {a.client} · {a.callRef || "—"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Pipeline health" subtitle="Processing success and status distribution" />
            <div className="space-y-2 p-4">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 text-muted"><CheckCircle2 className="h-3.5 w-3.5 text-success" /> Success rate</span>
                <span className="font-semibold text-ink">{kpis.successRate}%</span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 text-muted"><Users className="h-3.5 w-3.5" /> Audited calls</span>
                <span className="font-semibold text-ink">{formatNumber(qa.totals.audited)}</span>
              </div>
              <div className="mt-2 space-y-1">
                {charts.statuses.slice(0, 7).map((s) => (
                  <div key={s.name} className="flex items-center justify-between text-[10.5px]">
                    <StatusBadge status={s.name} />
                    <span className="font-mono text-muted">{s.value}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <LinkButton size="sm" variant="outline" href="/queue">Queue</LinkButton>
                <LinkButton size="sm" variant="ghost" href="/integrations">Integrations</LinkButton>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
