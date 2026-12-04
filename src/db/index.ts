import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL || "postgres://localhost/auditpulse_ai";
const globalForDb = globalThis as typeof globalThis & {
  __auditpulsePostgres?: ReturnType<typeof postgres>;
  __auditpulsePostgresUrl?: string;
};
const cachedPool = globalForDb.__auditpulsePostgres;

export const pool =
  cachedPool && globalForDb.__auditpulsePostgresUrl === databaseUrl
    ? cachedPool
    : postgres(databaseUrl, { prepare: false, max: 3, max_pipeline: 1, connect_timeout: 10, idle_timeout: 20 });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__auditpulsePostgres = pool;
  globalForDb.__auditpulsePostgresUrl = databaseUrl;
  if (cachedPool && cachedPool !== pool) void cachedPool.end();
}

export const db = drizzle(pool);
