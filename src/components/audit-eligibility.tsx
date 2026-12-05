"use client";

import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { Button, Card, CardHeader, Checkbox, Field, Input, Select, useToast } from "@/components/ui";
import { api } from "@/components/forms";

type EligibilityClient = {
  id: string;
  name: string;
  minAudioDurationSeconds: number;
  minSpeechDurationSeconds: number;
  minTranscriptWords: number;
  minAuditCoveragePercent: number;
  skipGeminiForIneligible: boolean;
  saveTranscriptionForSkipped: boolean;
};

type EligibilityForm = Omit<EligibilityClient, "id" | "name">;

const EMPTY_FORM: EligibilityForm = {
  minAudioDurationSeconds: 15,
  minSpeechDurationSeconds: 10,
  minTranscriptWords: 15,
  minAuditCoveragePercent: 70,
  skipGeminiForIneligible: true,
  saveTranscriptionForSkipped: true,
};

function formFromClient(client?: EligibilityClient): EligibilityForm {
  if (!client) return EMPTY_FORM;
  return {
    minAudioDurationSeconds: client.minAudioDurationSeconds,
    minSpeechDurationSeconds: client.minSpeechDurationSeconds,
    minTranscriptWords: client.minTranscriptWords,
    minAuditCoveragePercent: client.minAuditCoveragePercent,
    skipGeminiForIneligible: client.skipGeminiForIneligible,
    saveTranscriptionForSkipped: client.saveTranscriptionForSkipped,
  };
}

export function AuditEligibilitySettings({ role }: { role: string }) {
  const toast = useToast();
  const [clients, setClients] = useState<EligibilityClient[]>([]);
  const [clientId, setClientId] = useState("");
  const [form, setForm] = useState<EligibilityForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<EligibilityClient[]>("/api/crud/clients")
      .then((rows) => {
        setClients(rows);
        setClientId(rows[0]?.id || "");
        setForm(formFromClient(rows[0]));
      })
      .catch((err) => toast.error("Could not load audit eligibility settings", (err as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = <K extends keyof EligibilityForm>(key: K, value: EligibilityForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const save = async () => {
    if (!clientId) return;
    setSaving(true);
    try {
      await api(`/api/crud/clients/${clientId}`, { method: "PATCH", body: JSON.stringify(form) });
      toast.success("Audit eligibility saved", "Calls below these thresholds will be marked NOT_AUDITABLE and skipped before auditing.");
    } catch (err) {
      toast.error("Could not save audit eligibility", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="mt-4">
      <CardHeader
        title="Audit eligibility & short-call safeguards"
        subtitle="Detect short or incomplete recordings before auditing. Campaign settings can override these client defaults."
        action={<ShieldAlert className="h-4 w-4 text-warning" />}
      />
      <div className="grid gap-3 p-4 sm:grid-cols-2">
        <Field label="Client" className="sm:col-span-2">
          <Select
            value={clientId}
            onChange={(event) => {
              const nextId = event.target.value;
              setClientId(nextId);
              setForm(formFromClient(clients.find((client) => client.id === nextId)));
            }}
            disabled={role !== "SUPER_ADMIN"}
          >
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Minimum call duration (seconds)" hint="Short recordings filter">
          <Input
            type="number"
            min={0}
            max={3600}
            value={form.minAudioDurationSeconds}
            onChange={(event) => set("minAudioDurationSeconds", Number(event.target.value))}
          />
        </Field>
        <Field label="Minimum speech duration (seconds)" hint="Actual spoken conversation">
          <Input
            type="number"
            min={0}
            max={3600}
            value={form.minSpeechDurationSeconds}
            onChange={(event) => set("minSpeechDurationSeconds", Number(event.target.value))}
          />
        </Field>
        <Field label="Minimum transcript words">
          <Input
            type="number"
            min={0}
            max={10000}
            value={form.minTranscriptWords}
            onChange={(event) => set("minTranscriptWords", Number(event.target.value))}
          />
        </Field>
        <Field label="Minimum audit coverage (%)" hint="Below this, no final score is published and human review is required.">
          <Input
            type="number"
            min={0}
            max={100}
            value={form.minAuditCoveragePercent}
            onChange={(event) => set("minAuditCoveragePercent", Number(event.target.value))}
          />
        </Field>
        <div className="flex flex-wrap gap-4 sm:col-span-2">
          <Checkbox label="Skip auditing for ineligible calls" checked={form.skipGeminiForIneligible} onChange={(value) => set("skipGeminiForIneligible", value)} />
          <Checkbox label="Save transcription of skipped calls" checked={form.saveTranscriptionForSkipped} onChange={(value) => set("saveTranscriptionForSkipped", value)} />
        </div>
        <div className="sm:col-span-2">
          <Button onClick={save} loading={saving} disabled={!clientId}>
            Save audit eligibility
          </Button>
          <p className="mt-1 text-[10px] text-muted">
            Ineligible calls are stored as NOT_AUDITABLE with INSUFFICIENT_CONVERSATION. These calls are excluded from AI auditing, misconduct alerts and wallet charges.
          </p>
        </div>
      </div>
    </Card>
  );
}
