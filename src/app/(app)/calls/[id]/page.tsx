import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { processingMessage } from "@/lib/http";
import { db } from "@/db";
import {
  auditParameterResults,
  audits,
  calls,
  campaigns,
  clients,
  manualAuditReviews,
  transcriptions,
  violations,
} from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { Badge, PageHeader, StatusBadge } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { CallDetail } from "@/components/call-detail";

export const dynamic = "force-dynamic";

export default async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireMenu("calls");
  const { id } = await params;
  const row = (
    await db
      .select({
        call: calls,
        clientName: clients.name,
        clientId: clients.id,
        campaignName: campaigns.name,
      })
      .from(calls)
      .innerJoin(clients, eq(calls.clientId, clients.id))
      .leftJoin(campaigns, eq(calls.campaignId, campaigns.id))
      .where(eq(calls.id, id))
      .limit(1)
  )[0];
  if (!row) notFound();
  if (user.role !== "SUPER_ADMIN" && user.clientId !== row.clientId) notFound();

  const call = row.call;
  const [transcription, audit] = await Promise.all([
    db.select().from(transcriptions).where(eq(transcriptions.callId, id)).limit(1).then((r) => r[0]),
    call.latestAuditId ? db.select().from(audits).where(eq(audits.id, call.latestAuditId)).limit(1).then((r) => r[0]) : Promise.resolve(undefined),
  ]);
  const [results, callViolations, reviews] = await Promise.all([
    audit ? db.select().from(auditParameterResults).where(eq(auditParameterResults.auditId, audit.id)).orderBy(asc(auditParameterResults.parameterCode)) : Promise.resolve([]),
    db.select().from(violations).where(eq(violations.callId, id)).orderBy(asc(violations.severity)),
    db.select().from(manualAuditReviews).where(eq(manualAuditReviews.callId, id)).orderBy(desc(manualAuditReviews.createdAt)),
  ]);

  return (
    <div className="animate-fade">
      <PageHeader
        breadcrumb={[{ label: "Calls", href: "/calls" }, { label: call.ref }]}
        title={call.ref}
        description={`${row.clientName} · ${row.campaignName || "General"} · ${call.agentName || "Unknown agent"} · ${call.callDate ? formatDate(call.callDate) : "date unknown"}`}
        actions={
          <>
            <StatusBadge status={call.status} />
            {call.needsReview ? <Badge tone="warn">Human review required</Badge> : null}
            <Badge tone="neutral">{call.language}</Badge>
          </>
        }
      />
      <CallDetail
        role={user.role}
        call={{
          id: call.id,
          ref: call.ref,
          status: call.status,
          score: call.score,
          band: call.band,
          passingScore: call.passingScore,
          agentName: call.agentName,
          agentId: call.agentId,
          supervisor: call.supervisor,
          team: call.team,
          campaignName: row.campaignName,
          clientName: row.clientName,
          recordingUrl: call.recordingUrl,
          callDate: call.callDate?.toISOString() || null,
          durationSeconds: call.durationSeconds,
          language: call.language,
          disposition: call.disposition,
          needsReview: call.needsReview,
          criticalViolations: call.criticalViolations,
          failureReason: processingMessage(call.failureReason, user.role === "SUPER_ADMIN"),
          retryCount: call.retryCount,
        }}
        transcription={
          transcription
            ? {
                transcript: transcription.transcript,
                segments: (transcription.segments as never) || [],
                qualityStatus: transcription.qualityStatus,
                qualityFlags: transcription.qualityFlags,
                audioMetrics: (transcription.audioMetrics || {}) as Record<string, number | undefined>,
                language: transcription.language,
                isSimulated: transcription.isSimulated,
                model: user.role === "SUPER_ADMIN" ? transcription.model : null,
                sttCallId: user.role === "SUPER_ADMIN" ? transcription.sttCallId : null,
                createdAt: transcription.createdAt.toISOString(),
              }
            : null
        }
        audit={
          audit
            ? {
                id: audit.id,
                summary: audit.summary,
                customerIntent: audit.customerIntent,
                callOutcome: audit.callOutcome,
                customerSentiment: audit.customerSentiment,
                agentSentiment: audit.agentSentiment,
                score: audit.score,
                coverage: audit.coverage,
                band: audit.band,
                status: audit.status,
                model: user.role === "SUPER_ADMIN" ? audit.model : null,
                promptVersion: audit.promptVersion,
                isSimulated: audit.isSimulated,
                strengths: audit.strengths,
                improvements: audit.improvements,
                coaching: audit.coaching,
                complianceRisks: audit.complianceRisks,
                warnings: audit.warnings,
                tokenUsage: user.role === "SUPER_ADMIN" ? audit.tokenUsage : null,
                createdAt: audit.createdAt.toISOString(),
              }
            : null
        }
        results={results.map((r) => ({
          id: r.id,
          parameterCode: r.parameterCode,
          parameterName: r.parameterName,
          category: r.category,
          status: r.status,
          earnedScore: r.earnedScore,
          maxScore: r.maxScore,
          weight: r.weight,
          reason: r.reason,
          evidence: (r.evidence as never) || [],
          confidence: r.confidence,
          needsReview: r.needsReview,
          isCritical: r.isCritical,
          source: r.source,
        }))}
        violations={callViolations.map((v) => ({
          id: v.id,
          type: v.type,
          severity: v.severity,
          description: v.description,
          evidence: v.evidence,
          startSeconds: v.startSeconds,
          speaker: v.speaker,
          attributionConfidence: v.attributionConfidence,
          needsReview: v.needsReview,
          status: v.status,
        })) as any}
        reviews={reviews.map((r) => ({ id: r.id, reviewerName: r.reviewerName, decision: r.decision, finalScore: r.finalScore, reason: r.reason, createdAt: r.createdAt.toISOString() }))}
      />
    </div>
  );
}
