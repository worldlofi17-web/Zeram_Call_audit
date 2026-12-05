import { DeleteRecordButton } from "@/components/delete-record-button";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { callCostLedger, calls, clients, users } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { Badge, Button, Card, CardHeader, EmptyState, LinkButton, PageHeader, Select, StatCard, StatusBadge } from "@/components/ui";
import { TableShell, Td } from "@/components/forms";
import { formatCurrency, formatNumber } from "@/lib/format";
import { WalletManager } from "@/components/wallet";

export const dynamic = "force-dynamic";

export default async function WalletPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireMenu("wallet", ["SUPER_ADMIN", "CLIENT_ADMIN"]);
  const sp = await searchParams;
  const requested = (Array.isArray(sp.clientId) ? sp.clientId[0] : sp.clientId) || null;

  const clientRows = await db
    .select({
      id: clients.id,
      code: clients.code,
      name: clients.name,
      status: clients.status,
      balanceAmount: clients.balanceAmount,
      currency: clients.currency,
      costPerSuccessfulAudit: clients.costPerSuccessfulAudit,
    })
    .from(clients)
    .where(and(isNull(clients.deletedAt), user.role === "SUPER_ADMIN" ? undefined : eq(clients.id, user.clientId || "")))
    .orderBy(clients.name);

  if (clientRows.length === 0) {
    return (
      <div className="animate-fade">
        <PageHeader title="Wallet" description="Prepaid audit credits, recharges and debit history." />
        <EmptyState title="No client account found" description="Ask a super admin to link this login to a client before using the wallet." />
      </div>
    );
  }

  if (user.role === "SUPER_ADMIN" && !requested) {
    const totalBalance = clientRows.reduce((sum, c) => sum + Number(c.balanceAmount || 0), 0);
    const needsRecharge = clientRows.filter((c) => Number(c.costPerSuccessfulAudit) > 0 && Number(c.balanceAmount) < Number(c.costPerSuccessfulAudit)).length;
    return (
      <div className="animate-fade space-y-4">
        <PageHeader title="Wallet" description="Prepaid audit credits for every client. Open a client to recharge or review its ledger." />
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Combined balance" value={formatCurrency(totalBalance, "INR")} tone="brand" sub="Across all active clients" />
          <StatCard label="Client wallets" value={formatNumber(clientRows.length)} tone="info" sub="Tenant accounts on the platform" />
          <StatCard label="Need recharge" value={formatNumber(needsRecharge)} tone={needsRecharge ? "danger" : "success"} sub="Balance below one successful audit" />
        </div>
        <Card>
          <CardHeader title="Client wallets" subtitle="Every successful audit deducts the client's per-audit rate once." />
          <TableShell head={["Client", "Status", "Balance", "Per successful audit", "Audits left", "Actions"]}>
            {clientRows.map((client) => {
              const balance = Number(client.balanceAmount || 0);
              const rate = Number(client.costPerSuccessfulAudit || 0);
              const remaining = rate > 0 ? Math.floor((balance + 0.0001) / rate) : null;
              const blocked = rate > 0 && balance + 0.0001 < rate;
              return (
                <tr key={client.id} className="hover:bg-surface-2/60">
                  <Td>
                    <span className="block font-medium text-ink">{client.name}</span>
                    <span className="block text-[10px] text-muted">{client.code}</span>
                  </Td>
                  <Td>
                    <StatusBadge status={client.status} />
                  </Td>
                  <Td>
                    <span className={blocked ? "font-medium text-danger" : "font-medium text-ink"}>{formatCurrency(balance, client.currency || "INR")}</span>
                    {blocked ? (
                      <span className="ml-1">
                        <Badge tone="danger">Low</Badge>
                      </span>
                    ) : null}
                  </Td>
                  <Td className="text-[11px]">{rate > 0 ? formatCurrency(rate, client.currency || "INR") : <span className="text-muted">Not metered</span>}</Td>
                  <Td className="text-[11px]">{remaining === null ? <span className="text-muted">Unlimited</span> : formatNumber(remaining)}</Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-1.5">
                    <LinkButton href={`/wallet?clientId=${client.id}`} size="sm" variant="outline">
                      Manage
                    </LinkButton>
                    <DeleteRecordButton href={`/api/crud/clients/${client.id}`} label="Delete client" name={client.name} showLabel success="Client removed" description="Removes this client from Wallets and Clients and blocks access. The balance and ledger history are retained." />
                    </div>
                  </Td>
                </tr>
              );
            })}
          </TableShell>
        </Card>
      </div>
    );
  }

  const selected = user.role === "SUPER_ADMIN" ? clientRows.find((c) => c.id === requested) || null : clientRows[0];
  if (!selected) {
    return (
      <div className="animate-fade">
        <PageHeader title="Wallet" description="Prepaid audit credits, recharges and debit history." />
        <EmptyState title="Client not found" description="Pick another client to open its wallet." action={<LinkButton href="/wallet" size="sm">Back to wallets</LinkButton>} />
      </div>
    );
  }

  const ledger = await db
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
    .where(eq(callCostLedger.clientId, selected.id))
    .orderBy(desc(callCostLedger.createdAt))
    .limit(200);

  return (
    <div className="animate-fade space-y-4">
      <PageHeader
        title={`${selected.name} wallet`}
        description="Recharge credits, set the per-audit rate and review every wallet movement."
        actions={<>
          <StatusBadge status={selected.status} />
          {user.role === "SUPER_ADMIN" ? <DeleteRecordButton href={`/api/crud/clients/${selected.id}`} label="Delete client" name={selected.name} showLabel redirectTo="/wallet" success="Client removed" description="Removes this client from Wallets and Clients and blocks access. The balance and ledger history are retained." /> : null}
        </>}
      />

      {user.role === "SUPER_ADMIN" ? (
        <Card>
          <CardHeader title="Switch client" subtitle="Each wallet is isolated per tenant." />
          <form action="/wallet" className="flex flex-wrap items-end gap-2 p-4">
            <label className="space-y-1 text-[11px] text-muted">
              <span className="block">Client</span>
              <Select name="clientId" defaultValue={selected.id} className="w-64">
                {clientRows.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name} · {client.code}
                  </option>
                ))}
              </Select>
            </label>
            <Button type="submit" variant="secondary">
              Open wallet
            </Button>
            <LinkButton href="/wallet" size="md" variant="ghost">
              All wallets
            </LinkButton>
          </form>
        </Card>
      ) : null}

      <WalletManager
        clientId={selected.id}
        clientName={selected.name}
        balance={Number(selected.balanceAmount || 0)}
        rate={Number(selected.costPerSuccessfulAudit || 0)}
        currency={selected.currency || "INR"}
        ledger={ledger.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))}
        role={user.role}
      />
    </div>
  );
}
