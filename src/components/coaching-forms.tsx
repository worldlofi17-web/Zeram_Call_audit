"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import type { CoachingStatus } from "@/db/schema";

import { statusLabels } from "@/lib/coaching-status";
const next: Partial<Record<CoachingStatus, CoachingStatus>> = { OPEN: "IN_PROGRESS", IN_PROGRESS: "FOLLOW_UP_DUE", FOLLOW_UP_DUE: "COMPLETED" };

function useCoachingForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const submit = async (body: Record<string, unknown>, goToTask = false) => {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/coaching", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Changes could not be saved.");
      if (goToTask && result.id) router.push("/coaching?task=" + result.id);
      else setMessage("Saved.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Changes could not be saved.");
    } finally {
      setBusy(false);
    }
  };
  return { submit, busy, message };
}

export function CoachingRuleForm({ enabled, cutoff }: { enabled: boolean; cutoff: number }) {
  const { submit, busy, message } = useCoachingForm();
  return <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void submit({ action: "rule", enabled: data.has("enabled"), cutoff: Number(data.get("cutoff")) });
  }}>
    <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={enabled} /> Automatically assign coaching after reviewer finalization</label>
    <Field label="Score cutoff / 100"><Input className="w-24" name="cutoff" type="number" required min="0" max="100" step="any" defaultValue={cutoff} /></Field>
    <Button type="submit" size="sm" disabled={busy}>Save rule</Button>
    <span role="status" className="text-sm">{message}</span>
  </form>;
}

export function CoachingRosterForm() {
  const { submit, busy, message } = useCoachingForm();
  return <details className="mx-4 mb-4 rounded-md border border-line p-3">
    <summary className="cursor-pointer text-sm font-medium">Add an agent to the roster</summary>
    <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void submit({ action: "agent", name: data.get("name"), externalId: data.get("externalId") });
    }}>
      <Field label="Agent name"><Input name="name" required maxLength={255} /></Field>
      <Field label="Agent ID from uploads"><Input name="externalId" required maxLength={60} /></Field>
      <Button type="submit" size="sm" disabled={busy}>Add agent</Button>
      <span role="status" className="text-sm">{message}</span>
    </form>
  </details>;
}

export function CoachingCallForm({ callId, mapped, roster, finalized }: {
  callId: string; mapped: boolean; roster: { id: string; name: string }[]; finalized: boolean;
}) {
  const { submit, busy, message } = useCoachingForm();
  if (mapped && !finalized) return null;
  return <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void submit(mapped ? { action: "create", callId } : { action: "link", callId, agentId: data.get("agent") }, mapped);
  }}>
    {!mapped && <Field label="Link agent to enable coaching">
      <Select name="agent" defaultValue="" required><option value="" disabled>Select a roster agent</option>
        {roster.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
      </Select>
    </Field>}
    {!mapped && roster.length === 0 && <p className="text-sm text-muted">This client has no roster agents.</p>}
    <Button type="submit" size="sm" disabled={busy || (!mapped && !roster.length)}>{mapped ? "Create coaching task" : "Link agent"}</Button>
    <span role="status" className="text-sm">{message}</span>
  </form>;
}

type TaskFields = {
  id: string; plan: string; ownerId: string | null; dueDate: string | null; status: CoachingStatus;
  followUpAuditId: string | null; completionReason: string | null; reviewRequired: boolean;
};

export function CoachingTaskForm({ task, owners, candidates }: {
  task: TaskFields; owners: { id: string; name: string }[]; candidates: { id: string; label: string }[];
}) {
  const { submit, busy, message } = useCoachingForm();
  const [status, setStatus] = useState(task.status);
  const [followUp, setFollowUp] = useState(task.followUpAuditId ?? "");
  const nextStep = next[task.status];
  const complete = task.status === "COMPLETED";
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void submit({
      action: "update", id: task.id, status, plan: data.get("plan") ?? task.plan,
      ownerId: complete ? task.ownerId : data.get("owner") || null,
      dueDate: data.get("dueDate") || null, followUpAuditId: followUp || null,
      completionReason: data.get("reason") || "", acknowledgeReview: data.has("reviewed"),
    });
  };
  return <form onSubmit={onSubmit} className="space-y-3 p-4">
    <Field label="Action plan">
      <textarea className="min-h-24 w-full rounded-md border border-line bg-surface p-2 text-sm" name="plan" defaultValue={task.plan} required maxLength={12000} readOnly={complete} />
    </Field>
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="Owner"><Select name="owner" defaultValue={task.ownerId ?? ""} disabled={complete}>
        <option value="">Unassigned</option>
        {task.ownerId && !owners.some((owner) => owner.id === task.ownerId) && <option value={task.ownerId}>Previous owner</option>}
        {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
      </Select></Field>
      <Field label="Due date"><Input name="dueDate" type="date" defaultValue={task.dueDate ?? ""} readOnly={complete} /></Field>
      <Field label="Status"><Select value={status} onChange={(event) => setStatus(event.target.value as CoachingStatus)} disabled={complete}>
        <option value={task.status}>{statusLabels[task.status]}</option>
        {nextStep && <option value={nextStep}>{statusLabels[nextStep]}</option>}
      </Select></Field>
    </div>
    {!complete && <Field label="Follow-up audit"><Select value={followUp} onChange={(event) => setFollowUp(event.target.value)}>
      <option value="">{candidates.length ? "Select a later finalized audit" : "No later finalized audits for this agent"}</option>
      {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label}</option>)}
    </Select></Field>}
    {status === "COMPLETED" && !followUp && <Field label="Reason for completing without a follow-up">
      <Input name="reason" required readOnly={complete} maxLength={2000} defaultValue={task.completionReason ?? ""} />
    </Field>}
    {task.reviewRequired && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="reviewed" required={complete} /> Mark score correction reviewed</label>}
    {(!complete || task.reviewRequired) && <Button type="submit" size="sm" disabled={busy}>Save task</Button>}
    <span role="status" className="ml-2 text-sm">{message}</span>
  </form>;
}
