import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { campaigns, clients, generatedReports } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { ReportCenter } from "@/components/report-center";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const user = await requireMenu("reports");
  const scope = user.role === "SUPER_ADMIN" ? null : user.clientId;
  const [reports, clientRows, campaignRows] = await Promise.all([
    db
      .select({
        id: generatedReports.id,
        type: generatedReports.type,
        format: generatedReports.format,
        rows: generatedReports.rows,
        fileName: generatedReports.fileName,
        status: generatedReports.status,
        createdAt: generatedReports.createdAt,
        clientName: clients.name,
      })
      .from(generatedReports)
      .leftJoin(clients, eq(generatedReports.clientId, clients.id))
      .where(scope ? eq(generatedReports.clientId, scope) : undefined)
      .orderBy(desc(generatedReports.createdAt))
      .limit(60),
    db.select({ id: clients.id, name: clients.name }).from(clients).where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined)).orderBy(clients.name),
    db.select({ id: campaigns.id, name: campaigns.name, clientId: campaigns.clientId }).from(campaigns).where(scope ? eq(campaigns.clientId, scope) : undefined),
  ]);

  return (
    <div className="animate-fade">
      <PageHeader
        title="Reports & exports"
        description="Excel, CSV and PDF exports with executive summaries, call-level data, parameter results, violations and recommendations. Every export respects tenant scope."
      />
      <ReportCenter
        clients={clientRows}
        campaigns={campaignRows}
        initialReports={reports.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))}
        role={user.role}
      />
    </div>
  );
}
