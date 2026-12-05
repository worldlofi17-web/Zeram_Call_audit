import { wakeWorkerAfterResponse } from "@/lib/worker-trigger";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { calls } from "@/db/schema";
import { jsonError, jsonOk } from "@/lib/http";
import { authenticateApiKey, createCallFromApi, publicCallSchema } from "@/lib/public-api";
import { getWalletInfo } from "@/lib/billing";

export const maxDuration = 60;

export async function POST(request: Request) {
  const api = await authenticateApiKey(request);
  if (api instanceof Response) return api;
  const wallet = await getWalletInfo(api.clientId);
  if (wallet?.blockedReason) {
    return jsonError(wallet.blockedReason, 402, { code: "INSUFFICIENT_BALANCE", balance: wallet.balance, rate: wallet.rate, currency: wallet.currency });
  }
  try {
    const body = await request.json();
    if (Array.isArray((body as { calls?: unknown[] }).calls)) {
      const parsed = z.object({ calls: z.array(publicCallSchema).min(1).max(100) }).parse(body);
      const results = [];
      for (const item of parsed.calls) results.push(await createCallFromApi(api, item));
      if (results.some((result) => result.call && !result.duplicate)) wakeWorkerAfterResponse();
      return jsonOk(
        {
          accepted: results.filter((r) => r.call && !r.duplicate).length,
          duplicates: results.filter((r) => r.duplicate).length,
          errors: results.filter((r) => r.error).length,
          results,
        },
        { status: 202 },
      );
    }
    const parsed = publicCallSchema.parse(body);
    const result = await createCallFromApi(api, parsed);
    if (result.error) return jsonError(result.error, 422);
    if (result.duplicate) return jsonOk({ duplicate: true, call_id: result.call!.id, ref: result.call!.ref, status: result.call!.status }, { status: 200 });
    wakeWorkerAfterResponse();
    return jsonOk(
      {
        call_id: result.call!.id,
        ref: result.call!.ref,
        status: "QUEUED",
        links: {
          status: `/api/v1/calls/${result.call!.id}/status`,
          transcription: `/api/v1/calls/${result.call!.id}/transcription`,
          audit: `/api/v1/calls/${result.call!.id}/audit`,
        },
      },
      { status: 202 },
    );
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Invalid request", 400);
  }
}

export async function GET(request: Request) {
  const api = await authenticateApiKey(request);
  if (api instanceof Response) return api;
  const rows = await db
    .select({ id: calls.id, ref: calls.ref, status: calls.status, score: calls.score, created_at: calls.createdAt })
    .from(calls)
    .where(eq(calls.clientId, api.clientId))
    .orderBy(desc(calls.createdAt))
    .limit(50);
  return jsonOk({ data: rows });
}
