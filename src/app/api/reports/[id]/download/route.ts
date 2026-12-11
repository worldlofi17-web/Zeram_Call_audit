import { eq } from "drizzle-orm";
import { db } from "@/db";
import { generatedReports } from "@/db/schema";
import { assertClientAccess, requireApiMenu } from "@/lib/auth";
import { handleApiError, jsonError } from "@/lib/http";
import { buildPdf, buildReport, toCsv, toExcel, type ReportFilters, type ReportType } from "@/lib/reports";

export const maxDuration = 120;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiMenu("reports");
    const { id } = await params;
    const report = (await db.select().from(generatedReports).where(eq(generatedReports.id, id)).limit(1))[0];
    if (!report) return jsonError("Report not found", 404);
    if (user.role !== "SUPER_ADMIN" && (!report.clientId || report.clientId !== user.clientId)) {
      return jsonError("Cross-tenant access denied", 403);
    }
    if (report.clientId) assertClientAccess(user, report.clientId);
    const filters = report.filters as ReportFilters;
    const scoped = user.role === "SUPER_ADMIN" ? report.clientId ?? filters.clientId ?? null : user.clientId;
    const dataset = await buildReport(report.type as ReportType, filters, scoped, user.role === "SUPER_ADMIN");

    if (report.format === "CSV") {
      return new Response(toCsv(dataset), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${report.fileName}"`,
        },
      });
    }
    if (report.format === "PDF") {
      const pdf = await buildPdf(dataset);
      return new Response(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${report.fileName}"`,
        },
      });
    }
    const workbook = await toExcel(dataset);
    return new Response(new Uint8Array(workbook), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${report.fileName}"`,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
