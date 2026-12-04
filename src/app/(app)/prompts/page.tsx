import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { campaigns, clients, promptTemplates } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { PromptStudio } from "@/components/prompt-studio";

export const dynamic = "force-dynamic";

export default async function PromptsPage() {
  const user = await requireMenu("prompts");
  const scope = user.role === "SUPER_ADMIN" ? undefined : user.clientId || "";
  const [promptRows, clientRows, campaignRows] = await Promise.all([
    db
      .select()
      .from(promptTemplates)
      .where(scope ? eq(promptTemplates.clientId, scope) : undefined)
      .orderBy(promptTemplates.name),
    db.select({ id: clients.id, name: clients.name }).from(clients).where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined)).orderBy(clients.name),
    db.select({ id: campaigns.id, name: campaigns.name, clientId: campaigns.clientId }).from(campaigns).where(scope ? eq(campaigns.clientId, scope) : undefined),
  ]);

  return (
    <div className="animate-fade">
      <PageHeader
        title="Prompt Studio"
        description="Versioned, client-specific Gemini audit prompts with safe variable substitution, preview, testing and version comparison. Backend safety rules are immutable."
      />
      <PromptStudio
        prompts={promptRows.map((p) => ({ ...p, updatedAt: p.updatedAt.toISOString() }))}
        clients={clientRows}
        campaigns={campaignRows}
        role={user.role}
      />
    </div>
  );
}
