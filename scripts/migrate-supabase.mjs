import "dotenv/config";
import mysql from "mysql2/promise";
import postgres from "postgres";
import { readFile } from "node:fs/promises";

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) throw new Error("Set MIGRATION_DATABASE_URL to the Supabase Session pooler URI.");

const migration = await readFile(new URL("../supabase/migrations/0000_initial.sql", import.meta.url), "utf8");
const spreadsheetMigration = await readFile(new URL("../supabase/migrations/0001_allow_repeated_spreadsheet_calls.sql", import.meta.url), "utf8");
const coachingMigration = await readFile(new URL("../supabase/migrations/0002_coaching.sql", import.meta.url), "utf8");
const tables = [...migration.matchAll(/^CREATE TABLE "(\w+)"/gm)].map((match) => match[1]);
const dependencies = [...migration.matchAll(/^ALTER TABLE "(\w+)" ADD CONSTRAINT .* REFERENCES "public"\."(\w+)"/gm)];
const pending = new Set(tables);
const ordered = [];
while (pending.size) {
  const next = [...pending].find((table) => !dependencies.some(([, child, parent]) => child === table && pending.has(parent)));
  if (!next) throw new Error("Cannot determine foreign key import order.");
  ordered.push(next);
  pending.delete(next);
}

const local = ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
const target = postgres(url, { max: 1, prepare: false, ssl: local ? false : "require" });
const withData = process.argv.includes("--with-data");
let source;
let currentTable;
const legacyConfidence = new Map([["high", 0.9], ["medium", 0.6], ["low", 0.3]]);
try {
  if (withData) {
    source = await mysql.createConnection({
      host: process.env.MYSQL_HOST || "127.0.0.1",
      port: Number(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER || "root",
      password: process.env.MYSQL_PASSWORD || "",
      database: process.env.MYSQL_DATABASE || "auditpulse_ai",
      ssl: process.env.MYSQL_SSL === "true" ? { rejectUnauthorized: true } : undefined,
      dateStrings: true,
      jsonStrings: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
      allowPublicKeyRetrieval: true,
    });
    await source.query("SET time_zone = '+00:00'");
    await source.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await source.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
  }

  await target.begin(async (tx) => {
    await tx`set local time zone 'UTC'`;
    await tx.unsafe(migration).simple();
    await tx.unsafe(spreadsheetMigration).simple();
    await tx.unsafe(coachingMigration).simple();
    if (!source) return;

    const columns = await tx`
      SELECT table_name, column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name IN ${tx(tables)}
      ORDER BY ordinal_position
    `;
    for (const table of ordered) {
      currentTable = table;
      const fields = columns.filter((column) => column.table_name === table);
      const names = fields.map((field) => field.column_name);
      const key = table === "system_settings" ? "key" : "id";
      const [countRows] = await source.query("SELECT COUNT(*) AS count FROM ??", [table]);
      const expected = Number(countRows[0].count);
      let lastKey = null;
      let copied = 0;
      while (copied < expected) {
        const [rows] = lastKey === null
          ? await source.query("SELECT ?? FROM ?? ORDER BY ?? LIMIT 100", [names, table, key])
          : await source.query("SELECT ?? FROM ?? WHERE ?? > ? ORDER BY ?? LIMIT 100", [names, table, key, lastKey, key]);
        if (!rows.length) throw new Error(`Unexpected end of source rows for ${table}`);
        const data = rows.map((row) => Object.fromEntries(fields.map(({ column_name: name, data_type: type }) => {
          const value = row[name];
          if (value == null) return [name, null];
          if (type === "boolean") return [name, Number(value) !== 0];
          if (type === "jsonb") return [name, JSON.parse(value)];
          if (table === "violations" && name === "attribution_confidence" && typeof value === "string") {
            return [name, legacyConfidence.get(value.trim().toLowerCase()) ?? value];
          }
          return [name, value];
        })));
        const result = await tx`
          INSERT INTO public.${tx(table)} (${tx(names)})
          SELECT ${tx(names)} FROM jsonb_populate_recordset(NULL::public.${tx(table)}, ${tx.json(data)})
        `;
        copied += result.count;
        lastKey = rows.at(-1)[key];
      }
      const [{ count }] = await tx`SELECT count(*)::integer AS count FROM public.${tx(table)}`;
      if (count !== expected) throw new Error(`Row count mismatch for ${table}: expected ${expected}, got ${count}`);
      console.log(`${table}: ${count} rows verified`);
    }
  });
  console.log(withData ? "Schema and MySQL data committed." : "Schema committed.");
} catch (error) {
  console.error("Migration rolled back.", { code: error.code, reason: error.message?.split(":")[0], table: error.table_name || currentTable, column: error.column_name, constraint: error.constraint_name });
  process.exitCode = 1;
} finally {
  await Promise.all([target.end(), source?.end()]);
}
