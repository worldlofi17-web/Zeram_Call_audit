import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { clients } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { Badge, LinkButton, PageHeader } from "@/components/ui";
import { QueueConsole } from "@/components/queue-console";

export const dynamic = "force-dynamic";

export default async function QueuePage() {
  const user = await requireMenu("queue");
  const scope = user.role === "SUPER_ADMIN" ? undefined : user.clientId || "";
  const clientRows = await db
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined))
    .orderBy(clients.name);

  return (
    <div className="animate-fade">
      <PageHeader
        title="Processing queue"
        description="Persistent, lease-based job queue. Workers continue independently of browser sessions, recover stale leases and never duplicate processing."
        actions={
          <>
            <Badge tone="neutral">stages: fetch → transcribe → audit</Badge>
            <LinkButton size="sm" variant="outline" href="/upload">Upload calls</LinkButton>
          </>
        }
      />
      <QueueConsole role={user.role} clients={clientRows} />
      <p className="mt-3 text-[11px] text-muted">
        Processing runs automatically through the worker window started with <code className="font-mono">start.bat</code>. Keep that terminal window open. You can also open
        this page and tick “Auto-process while this page is open”, or use “Run worker now”. Completed calls show a popup and appear under All Calls / Transcriptions.
      </p>
    </div>
  );
}
