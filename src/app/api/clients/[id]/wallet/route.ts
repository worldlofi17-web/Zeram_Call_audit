import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { callCostLedger, calls, users } from "@/db/schema";
import { assertClientAccess, logActivity, requireApiUser } from "@/lib/auth";
import { creditClientWallet, getWalletInfo } from "@/lib/billing";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await params;
    assertClientAccess(user, id);

    const wallet = await getWalletInfo(id);
    if (!wallet) return jsonError("Client not found", 404);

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
      .where(eq(callCostLedger.clientId, id))
      .orderBy(desc(callCostLedger.createdAt))
      .limit(200);

    return jsonOk({ wallet, ledger });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(["SUPER_ADMIN"]);
    const { id } = await params;
    const body = (await request.json()) as { amount?: number | string; note?: string };
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) return jsonError("Enter a valid recharge amount", 400);
    if (amount > 100000000) return jsonError("Recharge amount is too large", 400);

    const note = String(body.note || "").trim().slice(0, 200);
    const result = await creditClientWallet({
      clientId: id,
      amount,
      reason: note ? `Wallet recharge: ${note}` : "Manual wallet recharge",
      createdBy: user.id,
      metadata: { kind: "manual_recharge" },
    });

    await logActivity({
      user,
      clientId: id,
      action: "WALLET_RECHARGED",
      entityType: "client",
      entityId: id,
      detail: { amount, currency: result.currency, balanceAfter: result.balanceAfter, note },
    });

    return jsonOk({ ledgerId: result.ledgerId, balance: result.balanceAfter, currency: result.currency }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
