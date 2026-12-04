import type { Metadata } from "next";
import { db } from "@/db";
import { systemSettings } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";

export const metadata: Metadata = {
  title: "AuditPulse AI by ZERAM",
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const paused = (await db.select().from(systemSettings).where(eq(systemSettings.key, "queue.paused")).limit(1))[0];
  return (
    <AppShell user={{ id: user.id, name: user.name, email: user.email, role: user.role, clientName: user.clientName, menuAccess: user.menuAccess }} queuePaused={Boolean(paused?.value && (paused.value as { paused?: boolean }).paused)}>
      {children}
    </AppShell>
  );
}
