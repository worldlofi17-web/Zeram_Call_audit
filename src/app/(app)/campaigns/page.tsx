import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { calls, campaigns, clients, promptTemplates } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { CampaignManager } from "@/components/admin";

export const dynamic = "force-dynamic";

export default async function CampaignsPage() {
  const user = await requireMenu("campaigns");
  const scope = user.role === "SUPER_ADMIN" ? undefined : user.clientId || "";
  const rows = await db
    .select({
      id: campaigns.id,
      clientId: campaigns.clientId,
      name: campaigns.name,
      description: campaigns.description,
      language: campaigns.language,
      passingScore: campaigns.passingScore,
      status: campaigns.status,
      promptId: campaigns.promptId,
      clientName: clients.name,
      callCount: sql<number>`CAST((select count(*) from ${calls} where ${calls.campaignId} = ${campaigns.id}) AS integer)`,
    })
    .from(campaigns)
    .innerJoin(clients, eq(campaigns.clientId, clients.id))
    .where(and(isNull(clients.deletedAt), scope ? eq(campaigns.clientId, scope) : undefined))
    .orderBy(clients.name, campaigns.name);

  const [clientRows, promptRows] = await Promise.all([
    db.select({ id: clients.id, name: clients.name }).from(clients).where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined)).orderBy(clients.name),
    db.select({ id: promptTemplates.id, name: promptTemplates.name, clientId: promptTemplates.clientId }).from(promptTemplates).where(scope ? eq(promptTemplates.clientId, scope) : undefined),
  ]);

  return (
    <div className="animate-fade">
      <PageHeader
        title="Campaigns"
        description="Business processes with independent passing thresholds, prompts and critical-violation rules. Client defaults apply where campaigns are silent."
      />
      <CampaignManager
        campaigns={rows}
        clients={clientRows}
        prompts={promptRows}
        role={user.role}
        defaultClientId={user.role === "SUPER_ADMIN" ? undefined : user.clientId || undefined}
      />
    </div>
  );
}
