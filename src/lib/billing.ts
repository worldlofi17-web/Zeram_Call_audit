import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { callCostLedger, clients } from "@/db/schema";

const EPSILON = 0.0001;

export class BillingError extends Error {
  status: number;
  code: string;
  meta: Record<string, unknown>;

  constructor(message: string, meta: Record<string, unknown> = {}, status = 402, code = "INSUFFICIENT_BALANCE") {
    super(message);
    this.name = "BillingError";
    this.status = status;
    this.code = code;
    this.meta = meta;
  }
}

export type WalletInfo = {
  clientId: string;
  clientName: string;
  balance: number;
  currency: string;
  rate: number;
  blockedReason: string | null;
};

function formatAmount(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export function insufficientFundsMessage(balance: number, rate: number, currency = "INR") {
  return `Insufficient wallet balance. Available ${formatAmount(balance, currency)}, but each successful audit costs ${formatAmount(rate, currency)}. Please recharge to continue.`;
}

export async function getWalletInfo(clientId: string): Promise<WalletInfo | null> {
  const client = (
    await db
      .select({
        id: clients.id,
        name: clients.name,
        balanceAmount: clients.balanceAmount,
        currency: clients.currency,
        costPerSuccessfulAudit: clients.costPerSuccessfulAudit,
      })
      .from(clients)
      .where(and(eq(clients.id, clientId), isNull(clients.deletedAt)))
      .limit(1)
  )[0];
  if (!client) return null;
  const balance = Number(client.balanceAmount || 0);
  const rate = Number(client.costPerSuccessfulAudit || 0);
  const currency = client.currency || "INR";
  return {
    clientId: client.id,
    clientName: client.name,
    balance,
    currency,
    rate,
    blockedReason: rate > 0 && balance + EPSILON < rate ? insufficientFundsMessage(balance, rate, currency) : null,
  };
}

export async function creditClientWallet(input: {
  clientId: string;
  amount: number;
  reason: string;
  createdBy?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new BillingError("Recharge amount must be greater than zero", {}, 400, "INVALID_AMOUNT");

  return db.transaction(async (tx) => {
    const client = (await tx.select().from(clients).where(and(eq(clients.id, input.clientId), isNull(clients.deletedAt))).for("update").limit(1))[0];
    if (!client) throw new BillingError("Client not found", {}, 404, "CLIENT_NOT_FOUND");

    const currency = client.currency || "INR";
    const balanceAfter = (Number(client.balanceAmount || 0) + amount).toFixed(2);
    const ledgerId = randomUUID();

    await tx.update(clients).set({ balanceAmount: balanceAfter, updatedAt: new Date() }).where(eq(clients.id, input.clientId));
    await tx.insert(callCostLedger).values({
      id: ledgerId,
      clientId: input.clientId,
      amount: amount.toFixed(2),
      currency,
      entryType: "CREDIT",
      reason: input.reason.slice(0, 255),
      balanceAfter,
      createdBy: input.createdBy ?? null,
      metadata: input.metadata ?? {},
    });

    return { ledgerId, balanceAfter: Number(balanceAfter), currency };
  });
}

export async function debitClientWallet(input: {
  clientId: string;
  amount: number;
  reason: string;
  callId?: string | null;
  auditId?: string | null;
  createdBy?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false as const, reason: "Invalid wallet debit amount", balance: 0, rate: 0, currency: "INR" };
  }

  return db.transaction(async (tx) => {
    const client = (await tx.select().from(clients).where(eq(clients.id, input.clientId)).for("update").limit(1))[0];
    if (!client) return { ok: false as const, reason: "Client account not found", balance: 0, rate: amount, currency: "INR" };

    const currency = client.currency || "INR";
    const balance = Number(client.balanceAmount || 0);
    if (balance + EPSILON < amount) {
      return { ok: false as const, reason: insufficientFundsMessage(balance, amount, currency), balance, rate: amount, currency };
    }

    const balanceAfter = (balance - amount).toFixed(2);
    const ledgerId = randomUUID();
    await tx.update(clients).set({ balanceAmount: balanceAfter, updatedAt: new Date() }).where(eq(clients.id, input.clientId));
    await tx.insert(callCostLedger).values({
      id: ledgerId,
      clientId: input.clientId,
      callId: input.callId ?? null,
      auditId: input.auditId ?? null,
      amount: amount.toFixed(2),
      currency,
      entryType: "DEBIT",
      reason: input.reason.slice(0, 255),
      balanceAfter,
      createdBy: input.createdBy ?? null,
      metadata: input.metadata ?? {},
    });

    return { ok: true as const, ledgerId, balanceAfter: Number(balanceAfter), currency };
  });
}
