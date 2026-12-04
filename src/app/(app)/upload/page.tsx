import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { campaigns, clients, uploadBatches } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { UploadWizard } from "@/components/upload-wizard";

export const dynamic = "force-dynamic";

export default async function UploadPage() {
  const user = await requireMenu("upload", ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"]);
  const scope = user.role === "SUPER_ADMIN" ? undefined : user.clientId || "";
  const [clientRows, campaignRows, history] = await Promise.all([
    db.select({ id: clients.id, name: clients.name }).from(clients).where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined, eq(clients.status, "ACTIVE"))).orderBy(clients.name),
    db.select({ id: campaigns.id, name: campaigns.name, clientId: campaigns.clientId }).from(campaigns).where(and(eq(campaigns.status, "ACTIVE"), scope ? eq(campaigns.clientId, scope) : undefined)),
    db
      .select({
        id: uploadBatches.id,
        fileName: uploadBatches.fileName,
        totalRows: uploadBatches.totalRows,
        importedRows: uploadBatches.importedRows,
        duplicateRows: uploadBatches.duplicateRows,
        invalidRows: uploadBatches.invalidRows,
        status: uploadBatches.status,
        createdAt: uploadBatches.createdAt,
        clientName: clients.name,
        campaignName: campaigns.name,
      })
      .from(uploadBatches)
      .innerJoin(clients, eq(uploadBatches.clientId, clients.id))
      .leftJoin(campaigns, eq(uploadBatches.campaignId, campaigns.id))
      .where(scope ? eq(uploadBatches.clientId, scope) : undefined)
      .orderBy(desc(uploadBatches.createdAt))
      .limit(25),
  ]);

  return (
    <div className="animate-fade">
      <PageHeader
        title="Upload calls"
        description="Upload an Excel/CSV file, choose how many calls to audit, and the platform transcribes and audits them automatically."
      />
      <UploadWizard clients={clientRows} campaigns={campaignRows} history={history as any} role={user.role} />
    </div>
  );
}
