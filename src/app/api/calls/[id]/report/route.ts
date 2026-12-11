import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditParameterResults, audits, calls, campaigns, clients, transcriptions, violations } from "@/db/schema";
import { assertClientAccess, requireApiMenu } from "@/lib/auth";
import { handleApiError, jsonError } from "@/lib/http";
import { buildPdf, type ReportDataset } from "@/lib/reports";

export const maxDuration = 120;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiMenu("calls");
    const { id } = await params;
    const call = (await db.select().from(calls).where(eq(calls.id, id)).limit(1))[0];
    if (!call) return jsonError("Call not found", 404);
    assertClientAccess(user, call.clientId);
    const client = (await db.select().from(clients).where(eq(clients.id, call.clientId)).limit(1))[0];
    const campaign = call.campaignId ? (await db.select().from(campaigns).where(eq(campaigns.id, call.campaignId)).limit(1))[0] : null;
    const transcription = (await db.select().from(transcriptions).where(eq(transcriptions.callId, call.id)).limit(1))[0];
    const audit = call.latestAuditId ? (await db.select().from(audits).where(eq(audits.id, call.latestAuditId)).limit(1))[0] : null;
    const results = audit ? await db.select().from(auditParameterResults).where(eq(auditParameterResults.auditId, audit.id)) : [];
    const callViolations = await db.select().from(violations).where(eq(violations.callId, call.id));

    const dataset: ReportDataset = {
      type: "DAILY_AUDIT",
      title: "Individual Call Audit Report",
      clientName: client?.name || "Client",
      period: call.callDate ? call.callDate.toISOString().slice(0, 19).replace("T", " ") : "unknown",
      kpis: [
        { label: "Call ID", value: call.ref },
        { label: "Agent", value: call.agentName || "Unknown" },
        { label: "Campaign", value: campaign?.name || "General" },
        { label: "Duration", value: `${call.durationSeconds ?? 0}s` },
        { label: "QA score", value: call.score !== null ? String(call.score) : "Not scored" },
        { label: "Band", value: call.band || "Not scored" },
        { label: "Critical findings", value: String(call.criticalViolations) },
        { label: "Status", value: call.status.replace(/_/g, " ") },
      ],
      sheets: [
        {
          name: "AI call summary",
          columns: [
            { header: "Field", key: "field", width: 22 },
            { header: "Value", key: "value", width: 90 },
          ],
          rows: [
            { field: "Summary", value: audit?.summary || "No AI summary available." },
            { field: "Customer intent", value: audit?.customerIntent || "—" },
            { field: "Call outcome", value: audit?.callOutcome || "—" },
            { field: "Customer sentiment", value: audit?.customerSentiment || "—" },
            { field: "Transcription quality", value: transcription?.qualityStatus || "No transcription" },
          ],
        },
        {
          name: "Parameter results",
          columns: [
            { header: "Parameter", key: "parameter", width: 30 },
            { header: "Category", key: "category", width: 18 },
            { header: "Status", key: "status", width: 12 },
            { header: "Earned", key: "earned", width: 10 },
            { header: "Max", key: "max", width: 8 },
            { header: "Source", key: "source", width: 10 },
            { header: "Reason", key: "reason", width: 70 },
          ],
          rows: results.map((r) => ({
            parameter: r.parameterName,
            category: r.category || "—",
            status: r.status,
            earned: r.earnedScore,
            max: r.maxScore,
            source: r.source,
            reason: r.reason || "—",
          })),
        },
        {
          name: "Violations",
          columns: [
            { header: "Type", key: "type", width: 24 },
            { header: "Severity", key: "severity", width: 12 },
            { header: "Speaker", key: "speaker", width: 12 },
            { header: "Timestamp", key: "timestamp", width: 12 },
            { header: "Description", key: "description", width: 60 },
            { header: "Review", key: "review", width: 10 },
          ],
          rows: callViolations.map((v) => ({
            type: v.type,
            severity: v.severity,
            speaker: v.speaker,
            timestamp: v.startSeconds !== null ? `${v.startSeconds}s` : "—",
            description: v.description || "—",
            review: v.needsReview ? "YES" : "NO",
          })),
        },
      ],
      recommendations: audit?.coaching?.length
        ? audit.coaching
        : ["No coaching recommendations recorded for this call."],
      rowCount: results.length + callViolations.length + 6,
    };

    const pdf = await buildPdf(dataset);
    const safeRef = call.ref.replace(/[^\w.-]+/g, "_").slice(0, 80) || call.id;
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeRef}-audit-report.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
