import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { calls, campaigns, clientApiKeys, clients } from "@/db/schema";
import { enqueueJob } from "@/lib/pipeline";
import { isHttpUrl, jsonError } from "@/lib/http";
import { recordingUrlHash } from "@/lib/excel";

export const publicCallSchema = z.object({
  external_call_id: z.string().min(1).max(120),
  recording_url: z.string().url(),
  agent_id: z.string().max(60).optional(),
  agent_name: z.string().max(120).optional(),
  campaign_id: z.string().uuid().optional(),
  campaign: z.string().max(120).optional(),
  language: z.string().max(10).optional(),
  call_date: z.string().optional(),
  duration: z.coerce.number().min(0).max(36000).optional(),
  customer_phone: z.string().max(40).optional(),
  supervisor: z.string().max(120).optional(),
  team: z.string().max(60).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export type ApiContext = { clientId: string; keyId: string; clientName: string };

export async function authenticateApiKey(request: Request): Promise<ApiContext | Response> {
  const header = request.headers.get("x-api-key") || request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!header) return jsonError("Missing API key. Send the x-api-key header.", 401);
  const hash = createHash("sha256").update(header).digest("hex");
  const rows = await db
    .select({
      id: clientApiKeys.id,
      clientId: clientApiKeys.clientId,
      revokedAt: clientApiKeys.revokedAt,
      status: clients.status,
      name: clients.name,
    })
    .from(clientApiKeys)
    .innerJoin(clients, eq(clientApiKeys.clientId, clients.id))
    .where(and(eq(clientApiKeys.keyHash, hash), isNull(clients.deletedAt)))
    .limit(1);
  const key = rows[0];
  if (!key) return jsonError("Invalid API key", 401);
  if (key.revokedAt) return jsonError("This API key has been revoked", 401);
  if (key.status !== "ACTIVE") return jsonError("Client account is not active", 403);
  await db.update(clientApiKeys).set({ lastUsedAt: new Date() }).where(eq(clientApiKeys.id, key.id));
  return { clientId: key.clientId, keyId: key.id, clientName: key.name };
}

export async function createCallFromApi(api: ApiContext, input: z.infer<typeof publicCallSchema>) {
  if (!isHttpUrl(input.recording_url)) return { error: "recording_url must be a publicly reachable http(s) URL" };
  const client = (await db.select().from(clients).where(eq(clients.id, api.clientId)).limit(1))[0];
  if (!client) return { error: "Client account not found" };

  let campaign = input.campaign_id
    ? (await db.select().from(campaigns).where(and(eq(campaigns.id, input.campaign_id), eq(campaigns.clientId, api.clientId))).limit(1))[0] || null
    : null;
  if (input.campaign_id && !campaign) return { error: "campaign_id does not belong to this client" };
  if (!campaign && input.campaign) {
    campaign = (await db.select().from(campaigns).where(and(eq(campaigns.name, input.campaign), eq(campaigns.clientId, api.clientId))).limit(1))[0] || null;
  }
  if (!campaign) {
    campaign = (await db.select().from(campaigns).where(and(eq(campaigns.clientId, api.clientId), eq(campaigns.status, "ACTIVE"))).limit(1))[0] || null;
  }
  if (!campaign) return { error: "No active campaign available for this client. Create a campaign first." };

  const urlHash = recordingUrlHash(input.recording_url);
  const existing = (
    await db
      .select({ id: calls.id, ref: calls.ref, status: calls.status })
      .from(calls)
      .where(
        and(
          eq(calls.clientId, api.clientId),
          or(eq(calls.externalCallId, input.external_call_id), eq(calls.recordingUrlHash, urlHash)),
        ),
      )
      .limit(1)
  )[0];
  if (existing) return { duplicate: true, call: existing };

  const language = input.language && input.language !== "string" && input.language !== "auto" ? input.language : client.defaultLanguage;
  const parsedDate = input.call_date ? new Date(input.call_date) : null;
  const callDate = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
  const ref = `API-${randomBytes(4).toString("hex").toUpperCase()}`;
  const callId = randomUUID();
  await db
    .insert(calls)
    .values({
      id: callId,
      ref,
      clientId: api.clientId,
      campaignId: campaign.id,
      externalCallId: input.external_call_id,
      agentId: input.agent_id,
      agentName: input.agent_name,
      supervisor: input.supervisor,
      team: input.team,
      customerPhone: input.customer_phone,
      callDate,
      durationSeconds: input.duration ? Math.round(input.duration) : null,
      language,
      recordingUrl: input.recording_url,
      recordingUrlHash: urlHash,
      status: "QUEUED",
      passingScore: campaign.passingScore ?? client.passingScore,
      metadata: (input.metadata || {}) as Record<string, unknown>,
      source: "API",
    });
  const created = (await db.select().from(calls).where(eq(calls.id, callId)).limit(1))[0];
  if (!created) return { error: "Failed to create call" };
  await enqueueJob({ callId: created.id, clientId: api.clientId, stage: "fetch", priority: 2 });
  return { call: created };
}
