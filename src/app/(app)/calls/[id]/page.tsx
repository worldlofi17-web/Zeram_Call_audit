import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { processingMessage } from "@/lib/http";
import { db } from "@/db";
import {
  agents,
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
import { canAccessMenu } from "@/lib/navigation";
import { isFinalized, resolveAgent } from "@/lib/coaching";
import { CoachingCallForm } from "@/components/coaching-forms";
import { CallDetail } from "@/components/call-detail";

export const dynamic = "force-dynamic";

export default async function CallPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ auditId?: string }>;
}) {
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
  const { auditId } = await searchParams;
  const selectedAuditId = auditId || call.latestAuditId;
  const historical = Boolean(selectedAuditId && selectedAuditId !== call.latestAuditId);
  const [transcription, audit] = await Promise.all([
    db.select().from(transcriptions).where(eq(transcriptions.callId, id)).limit(1).then((r) => r[0]),
    selectedAuditId ? db.select().from(audits).where(and(eq(audits.id, selectedAuditId), eq(audits.callId, id),
      eq(audits.clientId, call.clientId))).limit(1).then((r) => r[0]) : Promise.resolve(undefined),
  ]);
  if (auditId && !audit) notFound();
  const displayStatus = historical && audit?.status === "REVIEW_REQUIRED" ? "AUDIT_REVIEW_REQUIRED"
    : historical ? audit?.status === "NOT_AUDITABLE" ? "NOT_AUDITABLE" : "COMPLETED" : call.status;
  const [results, callViolations, reviews] = await Promise.all([
    audit ? db.select().from(auditParameterResults).where(eq(auditParameterResults.auditId, audit.id)).orderBy(asc(auditParameterResults.parameterCode)) : Promise.resolve([]),
    db.select().from(violations).where(and(eq(violations.callId, id), historical && audit ? eq(violations.auditId, audit.id) : undefined)).orderBy(asc(violations.severity)),
    db.select().from(manualAuditReviews).where(and(eq(manualAuditReviews.callId, id), historical && audit ? eq(manualAuditReviews.auditId, audit.id) : undefined)).orderBy(desc(manualAuditReviews.createdAt)),
  ]);
  const canCoach = !historical && canAccessMenu(user.role, user.menuAccess, "coaching");
  const agent = canCoach ? await resolveAgent(call.clientId, call.agentId) : null;
  const roster = canCoach && !agent ? await db.select({ id: agents.id, name: agents.name }).from(agents)
    .where(eq(agents.clientId, call.clientId)).orderBy(agents.name) : [];
  const auditSnapshot = (audit?.configSnapshot || {}) as {
    scoring?: { minCoverage?: number };
    eligibility?: { thresholds?: { minAuditCoveragePercent?: number } };
  };
  const coverageMin = auditSnapshot.scoring?.minCoverage ?? auditSnapshot.eligibility?.thresholds?.minAuditCoveragePercent ?? null;

  return (
    <div className="animate-fade">
      <PageHeader
        breadcrumb={[{ label: "Calls", href: "/calls" }, { label: call.ref }]}
        title={call.ref}
        description={`${row.clientName} · ${row.campaignName || "General"} · ${call.agentName || "Unknown agent"} · ${call.callDate ? formatDate(call.callDate) : "date unknown"}`}
        actions={
          <>
            <StatusBadge status={displayStatus} />
            {historical && <Badge tone="neutral">Previous audit</Badge>}
            {!historical && call.needsReview ? <Badge tone="warn">Human review required</Badge> : null}
            <Badge tone="neutral">{call.language}</Badge>
          </>
        }
      />
      {canCoach && <CoachingCallForm callId={call.id} mapped={Boolean(agent)} roster={roster} finalized={Boolean(audit && isFinalized(call, audit))} />}
      <CallDetail
        role={user.role}
        historical={historical}
        call={{
          id: call.id,
          ref: call.ref,
          status: displayStatus,
          score: historical ? audit?.score ?? null : call.score,
          band: historical ? audit?.band ?? null : call.band,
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
          needsReview: historical ? Boolean(audit?.needsHumanReview) : call.needsReview,
          criticalViolations: call.criticalViolations,
          failureReason: historical ? null : processingMessage(call.failureReason, user.role === "SUPER_ADMIN"),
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
                coverageMin,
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
