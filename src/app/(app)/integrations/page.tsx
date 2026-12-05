import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { clients } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { IntegrationPanel } from "@/components/integrations";

export const dynamic = "force-dynamic";

export default async function IntegrationsPage() {
  const user = await requireMenu("integrations");
  const scope = user.role === "SUPER_ADMIN" ? undefined : user.clientId || "";
  const clientRows = await db
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined))
    .orderBy(clients.name);

  return (
    <div className="animate-fade">
      <PageHeader
        title="API integration"
        description="Submit calls programmatically, manage hashed API keys, and configure signed webhooks."
      />
      <IntegrationPanel clients={clientRows} role={user.role} />
    </div>
  );
}
