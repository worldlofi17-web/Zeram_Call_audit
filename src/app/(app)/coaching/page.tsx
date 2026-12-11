import Link from "next/link";
import { and, asc, desc, eq, gt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { agents, audits, calls, campaigns, coachingTasks, type CoachingCriterion } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { callReportingDateRange } from "@/lib/analytics";
import { coachingOwners, coachingRoles, getCoachingRule, isFinalized } from "@/lib/coaching";
import { statusLabels } from "@/lib/coaching-status";
import { CoachingRosterForm, CoachingRuleForm, CoachingTaskForm } from "@/components/coaching-forms";
import { Badge, Card, CardHeader, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { TableShell, Td } from "@/components/forms";

export default async function CoachingPage({ searchParams }: { searchParams: Promise<{ view?: string; task?: string; from?: string; to?: string; campaignId?: string; agentId?: string; clientId?: string }> }) {
  const user = await requireMenu("coaching", [...coachingRoles]);
  const { view, task: selectedId, from, to, campaignId, agentId, clientId } = await searchParams;
  const completed = view === "completed";
  const tenantId = user.role === "SUPER_ADMIN" ? clientId : user.clientId;
  const scope = tenantId ? eq(coachingTasks.clientId, tenantId) : undefined;
  const validDate = (value?: string) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(new Date(value).getTime()) ? value : null;
  const filters = new URLSearchParams();
  for (const [key, value] of Object.entries({ from, to, campaignId, agentId, clientId })) {
    if (typeof value === "string") filters.set(key, value);
  }
  const href = (isCompleted: boolean, id?: string) => {
    const query = new URLSearchParams(filters);
    if (isCompleted) query.set("view", "completed");
    if (id) query.set("task", id);
    return `/coaching${query.size ? `?${query}` : ""}${id ? "#evidence" : ""}`;
  };
  const rows = await db.select({
    task: coachingTasks, agent: agents.name, agentExternalId: agents.externalId, campaign: campaigns.name, callRef: calls.ref,
  }).from(coachingTasks)
    .innerJoin(agents, and(eq(agents.id, coachingTasks.agentId), eq(agents.clientId, coachingTasks.clientId)))
    .innerJoin(calls, and(eq(calls.id, coachingTasks.callId), eq(calls.clientId, coachingTasks.clientId)))
    .leftJoin(campaigns, and(eq(campaigns.id, calls.campaignId), eq(campaigns.clientId, coachingTasks.clientId)))
    .where(and(scope,
      callReportingDateRange(validDate(from), validDate(to)),
      campaignId ? eq(calls.campaignId, campaignId) : undefined,
      agentId ? or(eq(calls.agentId, agentId), eq(agents.id, agentId), eq(agents.externalId, agentId)) : undefined,
      or(selectedId ? eq(coachingTasks.id, selectedId) : undefined,
        completed ? eq(coachingTasks.status, "COMPLETED") : ne(coachingTasks.status, "COMPLETED"))))
    .orderBy(sql`${coachingTasks.dueDate} asc nulls last`, desc(coachingTasks.createdAt));
  const selected = rows.find((row) => row.task.id === selectedId);
  const rule = user.role === "CLIENT_ADMIN" && user.clientId ? await getCoachingRule(user.clientId) : null;
  const task = selected?.task;
  const today = new Date().toISOString().slice(0, 10);
  const followUp = task?.followUpEvidence;
  const [owners, candidates, current] = task ? await Promise.all([
    coachingOwners(task.clientId),
    db.select({ audit: audits, call: calls }).from(calls)
      .innerJoin(audits, and(eq(audits.id, calls.latestAuditId), eq(audits.callId, calls.id), eq(audits.clientId, calls.clientId)))
      .where(and(eq(calls.clientId, task.clientId), ne(calls.id, task.callId), gt(audits.createdAt, task.createdAt),
        or(eq(calls.agentId, task.agentId), selected.agentExternalId ? eq(calls.agentId, selected.agentExternalId) : undefined)))
      .orderBy(asc(audits.createdAt)),
    task.reviewRequired ? db.select({ score: calls.score, status: calls.status }).from(calls)
      .where(and(eq(calls.id, task.callId), eq(calls.clientId, task.clientId))).then(([row]) => row) : null,
  ]) : [[], [], null];

  return <div className="animate-fade space-y-4">
    <PageHeader title="Coaching" description="Review call evidence, plan the next step and compare follow-up results." />
    {rule && <Card><CardHeader title="Coaching rule" subtitle="A final score below the cutoff creates one task for a linked agent." />
      <CoachingRuleForm enabled={rule.enabled} cutoff={rule.cutoff} /><CoachingRosterForm /></Card>}
    <div className="flex gap-2">
      <LinkButton href={href(false)} size="sm" variant={completed ? "outline" : "primary"}>Needs action</LinkButton>
      <LinkButton href={href(true)} size="sm" variant={completed ? "primary" : "outline"}>Completed</LinkButton>
    </div>
    {task && selected && <section id="evidence"><Card>
      <CardHeader title={selected.agent} subtitle={`${selected.campaign || "No campaign"} · ${selected.callRef}`}
        action={<LinkButton size="sm" variant="outline" href={`/calls/${task.callId}${task.auditId ? `?auditId=${task.auditId}` : ""}`}>Source audit</LinkButton>} />
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">Original {task.score}/100</Badge><Badge>Cutoff {task.cutoff}/100</Badge>
          {followUp && <Badge tone="success">Follow-up {followUp.score}/100</Badge>}
          {task.reviewRequired && <Badge tone="warn">Score changed · review needed</Badge>}
        </div>
        {current && <p className="text-sm">Current source score {current.status === "COMPLETED" ? current.score ?? "Unscored" : "Pending"}.</p>}
        {followUp && <Link className="text-brand underline" href={`/calls/${followUp.callId}${task.followUpAuditId ? `?auditId=${task.followUpAuditId}` : ""}`}>Follow-up audit {followUp.ref}</Link>}
        <Criteria original={task.criteria} followUp={followUp?.criteria} />
      </div>
      <CoachingTaskForm key={JSON.stringify(task)} task={task} owners={owners}
        candidates={candidates.filter(({ call, audit }) => isFinalized(call, audit)).map(({ call, audit }) => ({ id: audit.id, label: `${call.ref} · ${audit.score}/100` }))} />
    </Card></section>}
    <Card>
      <CardHeader title={completed ? "Completed tasks" : "Needs action"} subtitle={completed ? undefined : "Tasks with the earliest due dates appear first."} />
      {rows.filter(({ task }) => (task.status === "COMPLETED") === completed).length === 0
        ? <EmptyState title={completed ? "No completed coaching yet" : "No coaching tasks need action"} />
        : <TableShell head={["Agent", "Campaign", "Score", "Status", "Due"]}>
          {rows.filter(({ task }) => (task.status === "COMPLETED") === completed).map(({ task, agent, campaign }) => <tr key={task.id}>
            <Td><Link className="font-semibold text-brand hover:underline" href={href(completed, task.id)}>{agent}</Link></Td>
            <Td>{campaign || "—"}</Td><Td>{task.score}/100</Td>
            <Td>{statusLabels[task.status]} {task.reviewRequired && <Badge tone="warn">Review score</Badge>}</Td>
            <Td>{task.dueDate || "—"} {task.status !== "COMPLETED" && task.dueDate && task.dueDate < today && <Badge tone="danger">Overdue</Badge>}</Td>
          </tr>)}
        </TableShell>}
    </Card>
  </div>;
}

function Criteria({ original, followUp }: { original: CoachingCriterion[]; followUp?: CoachingCriterion[] }) {
  const missed = original.filter((criterion) => criterion.status === "FAIL" || criterion.status === "PARTIAL");
  const codes = new Set([...original, ...(followUp ?? [])].map((criterion) => criterion.code));
  const describe = (criterion?: CoachingCriterion) => criterion ? `${criterion.status.replaceAll("_", " ")} · ${criterion.earned}/${criterion.max}` : "—";
  return <>
    <h2 className="font-semibold">Missed criteria and transcript evidence</h2>
    {missed.length === 0 && <p className="text-sm text-muted">No failed or partial criteria were recorded.</p>}
    {missed.map((criterion) => <div key={criterion.code} className="rounded-md border border-line p-3">
      <p className="font-medium">{criterion.name} · {describe(criterion)}</p>
      {criterion.evidence.length ? criterion.evidence.map((entry, index) => <blockquote key={index} className="mt-1 text-sm">
        <span className="mr-2 font-mono text-muted">{entry.start_seconds === undefined ? "Time unavailable" : `${entry.start_seconds}s${entry.end_seconds === undefined ? "" : `–${entry.end_seconds}s`}`}</span>{entry.quote}
      </blockquote>) : <p className="text-sm text-muted">No transcript excerpt was recorded.</p>}
    </div>)}
    {followUp && <TableShell head={["Criterion", "Original", "Follow-up"]}>{[...codes].map((code) => {
      const before = original.find((criterion) => criterion.code === code);
      const after = followUp.find((criterion) => criterion.code === code);
      return <tr key={code}><Td>{before?.name ?? after?.name}</Td><Td>{describe(before)}</Td><Td>{describe(after)}</Td></tr>;
    })}</TableShell>}
  </>;
}
