import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { calls, campaigns, clients, transcriptions } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/http";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const url = new URL(request.url);
    const requestedClient = url.searchParams.get("clientId");
    const scope = user.role === "SUPER_ADMIN" ? requestedClient : user.clientId;
    const onlyTranscribed = url.searchParams.get("transcribed") === "1";
    const limit = Math.min(200, Number(url.searchParams.get("limit") || 50));
    const rows = await db
      .select({
        id: calls.id,
        ref: calls.ref,
        status: calls.status,
        score: calls.score,
        campaignName: campaigns.name,
        clientName: clients.name,
        agentName: calls.agentName,
        callDate: calls.callDate,
        hasTranscription: sql<boolean>`(${transcriptions.id} is not null)`,
        transcriptionQuality: transcriptions.qualityStatus,
      })
      .from(calls)
      .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .leftJoin(transcriptions, eq(transcriptions.callId, calls.id))
      .where(and(scope ? eq(calls.clientId, scope) : undefined, onlyTranscribed ? isNotNull(transcriptions.id) : undefined))
      .orderBy(desc(calls.callDate))
      .limit(limit);
    return jsonOk({ calls: rows });
  } catch (error) {
    return handleApiError(error);
  }
}
