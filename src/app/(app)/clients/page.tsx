import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { calls, clients } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { ClientManager } from "@/components/admin";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const user = await requireMenu("clients", ["SUPER_ADMIN", "CLIENT_ADMIN"]);
  const rows = await db
    .select({
      id: clients.id,
      code: clients.code,
      name: clients.name,
      industry: clients.industry,
      contactName: clients.contactName,
      contactEmail: clients.contactEmail,
      contactPhone: clients.contactPhone,
      address: clients.address,
      timezone: clients.timezone,
      status: clients.status,
      defaultLanguage: clients.defaultLanguage,
      passingScore: clients.passingScore,
      balanceAmount: clients.balanceAmount,
      currency: clients.currency,
      costPerSuccessfulAudit: clients.costPerSuccessfulAudit,
      notes: clients.notes,
      criticalAlertRecipients: clients.criticalAlertRecipients,
      ccRecipients: clients.ccRecipients,
      dailyReportRecipients: clients.dailyReportRecipients,
      weeklyReportRecipients: clients.weeklyReportRecipients,
      callCount: sql<number>`CAST((select count(*) from ${calls} where ${calls.clientId} = ${clients.id}) AS integer)`,
    })
    .from(clients)
    .where(and(isNull(clients.deletedAt), user.role === "SUPER_ADMIN" ? undefined : eq(clients.id, user.clientId || "")))
    .orderBy(clients.name);

  return (
    <div className="animate-fade">
      <PageHeader
        title="Clients"
        description="Multi-tenant onboarding with isolated campaigns, audit parameters, prompts, notification rules and reports."
      />
      <ClientManager clients={rows} role={user.role} />
      <p className="mt-3 text-[11px] text-muted">
        Each new client automatically receives the 20-parameter default QA framework and an active baseline audit prompt. All subsequent configuration is
        client-editable without code changes.
      </p>
    </div>
  );
}
