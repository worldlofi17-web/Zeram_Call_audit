import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { calls } from "@/db/schema";
import { jsonError, jsonOk, processingMessage } from "@/lib/http";
import { authenticateApiKey } from "@/lib/public-api";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const api = await authenticateApiKey(request);
  if (api instanceof Response) return api;
  const { id } = await params;
  const call = (await db.select().from(calls).where(and(eq(calls.id, id), eq(calls.clientId, api.clientId))).limit(1))[0];
  if (!call) return jsonError("Call not found for this API key", 404);
  return jsonOk({
    call_id: call.id,
    ref: call.ref,
    external_call_id: call.externalCallId,
    status: call.status,
    score: call.score,
    band: call.band,
    passing_score: call.passingScore,
    agent: call.agentName,
    duration_seconds: call.durationSeconds,
    call_date: call.callDate,
    needs_review: call.needsReview,
    failure_reason: processingMessage(call.failureReason),
    source: call.source,
  });
}
