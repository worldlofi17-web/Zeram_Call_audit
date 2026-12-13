"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownRight, ArrowUpRight, Wallet } from "lucide-react";
import { api, TableShell, Td } from "@/components/forms";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, StatCard, Textarea, formatCurrency, formatDate, formatNumber, useToast } from "@/components/ui";

export type WalletLedgerRow = {
  id: string;
  entryType: string;
  amount: string | number;
  currency: string;
  reason: string;
  balanceAfter: string | number;
  createdAt: string | Date;
  callId: string | null;
  callRef: string | null;
  createdByName: string | null;
};

export function WalletManager({
  clientId,
  clientName,
  balance,
  rate,
  currency,
  ledger,
  role,
}: {
  clientId: string;
  clientName: string;
  balance: number;
  rate: number;
  currency: string;
  ledger: WalletLedgerRow[];
  role: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [rateInput, setRateInput] = useState(String(rate));
  const [saving, setSaving] = useState(false);
  const [savingRate, setSavingRate] = useState(false);

  const balanceNum = Number(balance || 0);
  const rateNum = Number(rate || 0);
  const blocked = rateNum > 0 && balanceNum + 0.0001 < rateNum;
  const remaining = rateNum > 0 ? Math.floor((balanceNum + 0.0001) / rateNum) : null;
  const canManage = role === "SUPER_ADMIN";

  const recharge = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Invalid amount", "Enter a recharge amount greater than zero.");
      return;
    }
    setSaving(true);
    try {
      const result = await api<{ balance: number }>(`/api/clients/${clientId}/wallet`, {
        method: "POST",
        body: JSON.stringify({ amount: value, note: note.trim() || undefined }),
      });
      toast.success("Wallet recharged", `${formatCurrency(value, currency)} added. New balance ${formatCurrency(result.balance, currency)}.`);
      setAmount("");
      setNote("");
      router.refresh();
    } catch (err) {
      toast.error("Recharge failed", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const saveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(rateInput);
    if (!Number.isFinite(value) || value < 0) {
      toast.error("Invalid rate", "Per-audit rate must be zero or greater.");
      return;
    }
    setSavingRate(true);
    try {
      await api(`/api/crud/clients/${clientId}`, { method: "PATCH", body: JSON.stringify({ costPerSuccessfulAudit: value }) });
      toast.success("Per-audit rate updated", value > 0 ? `New rate ${formatCurrency(value, currency)} per billable audit.` : "Usage is no longer metered per audit.");
      router.refresh();
    } catch (err) {
      toast.error("Rate update failed", (err as Error).message);
    } finally {
      setSavingRate(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Wallet & billing"
          subtitle={`Prepaid credits for ${clientName}. The per-call charge covers audit processing. New work pauses when the wallet cannot cover the next audit.`}
          action={blocked ? <Badge tone="danger">Recharge required</Badge> : <Badge tone="success">Active</Badge>}
        />
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Available balance"
            value={formatCurrency(balanceNum, currency)}
            tone={blocked ? "danger" : "brand"}
            icon={<Wallet className="h-3.5 w-3.5" />}
            sub={blocked ? "Not enough for the next audit" : "Ready for audits"}
          />
          <StatCard
            label="Per billable audit"
            value={rateNum > 0 ? formatCurrency(rateNum, currency) : "Not set"}
            tone="info"
            sub="Charged once per call after a final score"
          />
          <StatCard
            label="Audits remaining"
            value={remaining === null ? "Unlimited" : formatNumber(remaining)}
            tone={remaining !== null && remaining <= 2 ? "warn" : "success"}
            sub={rateNum > 0 ? "Based on the current balance" : "Set a rate to meter usage"}
          />
          <StatCard
            label="Billing status"
            value={blocked ? "Paused" : "Active"}
            tone={blocked ? "danger" : "success"}
            sub={blocked ? "Recharge to resume uploads and audits" : "Usage is enabled"}
          />
        </div>

        {blocked ? (
          <div className="mx-4 mb-4 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger">
            Wallet exhausted. New uploads, re-audits and API ingestion are paused until you recharge at least {formatCurrency(rateNum - balanceNum, currency)}.
          </div>
        ) : null}

        {canManage ? (
          <div className="grid gap-4 border-t border-line p-4 lg:grid-cols-2">
            <form onSubmit={recharge} className="space-y-3 rounded-xl border border-line bg-surface-2 p-3">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <ArrowUpRight className="h-3.5 w-3.5 text-success" /> Add wallet credit
                </p>
                <p className="text-[10.5px] text-muted">Credit the client wallet. Every recharge is recorded in the ledger below.</p>
              </div>
              <Field label={`Amount (${currency})`} required>
                <Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="5000.00" />
              </Field>
              <Field label="Note">
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Bank transfer reference / invoice number" />
              </Field>
              <Button type="submit" loading={saving} disabled={!amount}>
                <ArrowUpRight className="h-3.5 w-3.5" /> Add credit
              </Button>
            </form>

            <form onSubmit={saveRate} className="space-y-3 rounded-xl border border-line bg-surface-2 p-3">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <ArrowDownRight className="h-3.5 w-3.5 text-brand" /> Per-audit pricing
                </p>
                <p className="text-[10.5px] text-muted">Amount deducted from the wallet once per billable call.</p>
              </div>
              <Field label={`Audit rate (${currency})`} hint="Set to 0 to stop per-audit deductions.">
                <Input type="number" min="0" step="0.01" value={rateInput} onChange={(e) => setRateInput(e.target.value)} />
              </Field>
              <Button type="submit" variant="secondary" loading={savingRate} disabled={rateInput === ""}>
                Save rate
              </Button>
            </form>
          </div>
        ) : (
          <p className="border-t border-line p-4 text-[11px] text-muted">
            This is a prepaid account. Contact your platform administrator to recharge the wallet or change the per-audit rate.
          </p>
        )}
      </Card>

      <Card>
        <CardHeader title="Wallet ledger" subtitle="Most recent 200 credits, debits and adjustments for this client." />
        {ledger.length === 0 ? (
          <EmptyState title="No wallet activity yet" description="Recharges and audit processing charges will appear here." />
        ) : (
          <TableShell head={["Date", "Type", "Reason", "Call", "Amount", "Balance after", "By"]}>
            {ledger.map((row) => {
              const credit = row.entryType === "CREDIT";
              const entryAmount = Number(row.amount || 0);
              return (
                <tr key={row.id} className="hover:bg-surface-2/60">
                  <Td className="whitespace-nowrap text-[10px] text-muted">{formatDate(row.createdAt)}</Td>
                  <Td>
                    <Badge tone={credit ? "success" : row.entryType === "DEBIT" ? "danger" : "neutral"}>{row.entryType}</Badge>
                  </Td>
                  <Td className="max-w-[28rem] text-[11px]">{row.reason.replace(/^Successful audit(?: deduction)?(?=:|$)/i, "Audit processing charge")}</Td>
                  <Td className="text-[10.5px]">
                    {row.callId ? (
                      <Link href={`/calls/${row.callId}`} className="font-mono text-brand hover:underline">
                        {row.callRef || row.callId.slice(0, 8)}
                      </Link>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </Td>
                  <Td className={credit ? "font-medium text-success" : row.entryType === "DEBIT" ? "font-medium text-danger" : "font-medium text-ink"}>
                    {credit ? "+" : row.entryType === "DEBIT" ? "-" : ""}
                    {formatCurrency(entryAmount, row.currency || currency)}
                  </Td>
                  <Td className="text-[11px] text-ink-soft">{formatCurrency(row.balanceAfter, row.currency || currency)}</Td>
                  <Td className="text-[10.5px] text-muted">{row.createdByName || "System"}</Td>
                </tr>
              );
            })}
          </TableShell>
        )}
      </Card>
    </div>
  );
}
