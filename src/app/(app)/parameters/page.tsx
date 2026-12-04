import Link from "next/link";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { auditParameters, clients } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { cn } from "@/lib/format";
import { ParameterBuilder } from "@/components/admin";

export const dynamic = "force-dynamic";

export default async function ParametersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireMenu("parameters");
  const sp = await searchParams;
  const requested = Array.isArray(sp.clientId) ? sp.clientId[0] : sp.clientId;
  const clientRows = await db
    .select({ id: clients.id, name: clients.name, passingScore: clients.passingScore })
    .from(clients)
    .where(and(isNull(clients.deletedAt), user.role === "SUPER_ADMIN" ? undefined : eq(clients.id, user.clientId || "")))
    .orderBy(clients.name);
  const activeClientId = user.role === "SUPER_ADMIN" ? requested || clientRows[0]?.id : user.clientId || "";
  const activeClient = clientRows.find((c) => c.id === activeClientId);

  const parameters = activeClientId
    ? await db.select().from(auditParameters).where(eq(auditParameters.clientId, activeClientId)).orderBy(auditParameters.displayOrder)
    : [];

  return (
    <div className="animate-fade">
      <PageHeader
        title="Audit parameters"
        description="Fully configurable quality framework per client: evaluation instructions, weights, critical toggles and alert severities. Historical audits retain a configuration snapshot."
      />
      {user.role === "SUPER_ADMIN" && clientRows.length > 1 ? (
        <div className="mb-4 flex flex-wrap gap-1.5">
          {clientRows.map((c) => (
            <Link
              key={c.id}
              href={`/parameters?clientId=${c.id}`}
              className={cn(
                "rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition",
                c.id === activeClientId ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-surface text-muted hover:text-ink",
              )}
            >
              {c.name}
            </Link>
          ))}
        </div>
      ) : null}
      {activeClientId ? (
        <ParameterBuilder parameters={parameters} clientId={activeClientId} role={user.role} />
      ) : (
        <Card>
          <EmptyState title="No client available" description="Create a client first to configure audit parameters." />
        </Card>
      )}
      <p className="mt-3 text-[11px] text-muted">
        Scoring formula: Σ(weight × earned/max) ÷ Σ(weight × applicable) × 100. NOT_APPLICABLE parameters are excluded from the denominator, and
        UNABLE_TO_EVALUATE never counts as a pass. Mandatory failures force a human review.
        {activeClient ? ` ${activeClient.name} passes at ${activeClient.passingScore}.` : ""}
      </p>
    </div>
  );
}
