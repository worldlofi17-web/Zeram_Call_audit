import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { clients, generatedReports } from "@/db/schema";
import { requireApiMenu, logActivity } from "@/lib/auth";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";
import { buildReport, REPORT_TYPES, type ReportFilters, type ReportType } from "@/lib/reports";

export const maxDuration = 120;

function parseFilters(body: Record<string, unknown>, fallbackClient: string | null): ReportFilters {
  return {
    clientId: fallbackClient || (body.clientId as string) || null,
    campaignId: (body.campaignId as string) || null,
    agentId: (body.agentId as string) || null,
    from: (body.from as string) || null,
    to: (body.to as string) || null,
    severity: (body.severity as string) || null,
  };
}

export async function GET() {
  try {
    const user = await requireApiMenu("reports");
    const rows = await db
      .select({
        id: generatedReports.id,
        type: generatedReports.type,
        format: generatedReports.format,
        rows: generatedReports.rows,
        fileName: generatedReports.fileName,
        status: generatedReports.status,
        filters: generatedReports.filters,
        createdAt: generatedReports.createdAt,
        clientId: generatedReports.clientId,
        clientName: clients.name,
      })
      .from(generatedReports)
      .leftJoin(clients, eq(generatedReports.clientId, clients.id))
      .where(user.role === "SUPER_ADMIN" ? undefined : eq(generatedReports.clientId, user.clientId || ""))
      .orderBy(desc(generatedReports.createdAt))
      .limit(100);
    return jsonOk({ reports: rows, types: REPORT_TYPES });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiMenu("reports", ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"]);
    const body = (await request.json()) as Record<string, unknown> & { type?: ReportType; format?: "XLSX" | "CSV" | "PDF" };
    if (!body.type || !REPORT_TYPES.some((t) => t.value === body.type)) return jsonError("Unknown report type", 400);
    const format = body.format || "XLSX";
    const scoped = user.role === "SUPER_ADMIN" ? null : user.clientId;
    const filters = parseFilters(body, scoped);
    const dataset = await buildReport(body.type, filters, scoped, user.role === "SUPER_ADMIN");
    const stamp = new Date().toISOString().slice(0, 10);
    const fileName = `${dataset.clientName.replace(/\W+/g, "-").toLowerCase()}-${body.type.toLowerCase().replace(/_/g, "-")}-${stamp}.${format.toLowerCase()}`;
    const reportId = randomUUID();
    await db.insert(generatedReports).values({
      id: reportId,
      clientId: filters.clientId || scoped,
      type: body.type,
      format,
      filters: filters as Record<string, unknown>,
      status: "READY",
      rows: dataset.rowCount,
      fileName,
      createdBy: user.id,
    });
    const created = (await db.select().from(generatedReports).where(eq(generatedReports.id, reportId)).limit(1))[0];
    await logActivity({ user, clientId: filters.clientId || scoped, action: "REPORT_GENERATED", entityType: "report", entityId: created.id, detail: { type: body.type, format } });
    return jsonOk({ report: created, dataset: { kpis: dataset.kpis, rowCount: dataset.rowCount, sheets: dataset.sheets.map((s) => ({ name: s.name, rows: s.rows.length })) } }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
