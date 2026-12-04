import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { systemSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth";

/**
 * First-run bootstrap. This intentionally does NOT create demo tenants, calls,
 * audits or any sample data. It only guarantees that a fresh deployment has a
 * single super-admin account so the platform can be signed into and configured.
 */

const isProduction = process.env.NODE_ENV === "production";

export const BOOTSTRAP_ADMIN = {
  email: (process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@auditpulse.ai").toLowerCase(),
  name: process.env.BOOTSTRAP_ADMIN_NAME || "Platform Administrator",
  password: process.env.BOOTSTRAP_ADMIN_PASSWORD || (isProduction ? "" : "Admin#2026"),
};

const DEFAULT_SETTINGS: { key: string; value: Record<string, unknown> }[] = [
  { key: "worker", value: { paused: false, concurrency: 2, maxRetries: 3, leaseSeconds: 300 } },
  {
    key: "general",
    value: {
      defaultTimezone: "Asia/Kolkata",
      uploadLimitMb: Number(process.env.MAX_UPLOAD_SIZE_MB || 25),
      retentionDays: 365,
      piiRedaction: true,
      reportLogoText: "AuditPulse AI",
      dailyDigestHour: 8,
    },
  },
];

async function bootstrapOnce(): Promise<void> {
  for (const setting of DEFAULT_SETTINGS) {
    await db.insert(systemSettings).values(setting).onConflictDoNothing();
  }
  await db
    .insert(systemSettings)
    .values({ key: "seeded", value: { at: new Date().toISOString(), mode: "bootstrap" } })
    .onConflictDoNothing();

  const existing = await db.select({ id: users.id }).from(users).limit(1);
  if (existing.length) return;

  if (!BOOTSTRAP_ADMIN.password) {
    console.warn(
      "[bootstrap] No users exist and BOOTSTRAP_ADMIN_PASSWORD is not set. " +
        "Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD to create the first super admin.",
    );
    return;
  }

  await db.insert(users).values({
    id: randomUUID(),
    email: BOOTSTRAP_ADMIN.email,
    name: BOOTSTRAP_ADMIN.name,
    passwordHash: hashPassword(BOOTSTRAP_ADMIN.password),
    role: "SUPER_ADMIN",
  });

  console.log(
    `[bootstrap] Created initial super admin ${BOOTSTRAP_ADMIN.email}.` +
      (isProduction ? "" : ` Development password: ${BOOTSTRAP_ADMIN.password}`),
  );
}

let seedPromise: Promise<void> | null = null;

/** Idempotent bootstrap. Safe to call from any server entry point. */
export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = bootstrapOnce().finally(() => {
    seedPromise = null;
  });
  return seedPromise;
}

/**
 * Removes seeded/demo tenant data while keeping the super-admin account.
 * Only deletes the well-known demo tenants; real client data is untouched.
 */
export async function cleanupDemoData(): Promise<{ clients: number; users: number }> {
  const demoCodes = ["NWB-1001", "HLX-2002", "VTX-3003"];
  const demoEmails = [
    "manager@northwind.example",
    "analyst@northwind.example",
    "viewer@northwind.example",
    "manager@helixcare.example",
    "analyst@helixcare.example",
  ];

  const demoUserRows = await db.select({ id: users.id }).from(users).where(sql`${users.email} IN (${sql.join(demoEmails.map((e) => sql`${e}`), sql`, `)})`);
  const demoClientRows = await db.execute<{ id: string }>(
    sql`SELECT id FROM clients WHERE code IN (${sql.join(demoCodes.map((c) => sql`${c}`), sql`, `)})`,
  );
  const clientCount = ((demoClientRows[0] as unknown as { id: string }[]) || []).length;

  if (demoUserRows.length) {
    await db.delete(users).where(sql`${users.email} IN (${sql.join(demoEmails.map((e) => sql`${e}`), sql`, `)})`);
  }
  if (clientCount) {
    await db.execute(sql`DELETE FROM clients WHERE code IN (${sql.join(demoCodes.map((c) => sql`${c}`), sql`, `)})`);
  }

  return { clients: clientCount, users: demoUserRows.length };
}
