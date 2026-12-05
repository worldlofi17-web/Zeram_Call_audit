import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import mysql from "mysql2/promise";

/**
 * Cleans up call data:
 *  - removes duplicate calls (same client + same normalised recording URL)
 *  - backfills recording_url_hash used for duplicate prevention
 *  - removes simulated transcripts/audits so they can be re-run with the real STT
 *
 * Usage:
 *   node scripts/cleanup-data.mjs              # clean only
 *   node scripts/cleanup-data.mjs --requeue    # clean + queue real re-processing
 */

const requeue = process.argv.includes("--requeue");
const dryRun = process.argv.includes("--dry-run");

const normalize = (url) => url.trim().toLowerCase().replace(/\/+$/, "");
const hashUrl = (url) => createHash("sha256").update(normalize(url)).digest("hex");

const connection = await mysql.createConnection({
  host: process.env.MYSQL_HOST || "127.0.0.1",
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || "root",
  password: process.env.MYSQL_PASSWORD || "",
  database: process.env.MYSQL_DATABASE || "auditpulse_ai",
  allowPublicKeyRetrieval: true,
});

const [calls] = await connection.query(
  "SELECT id, client_id, recording_url, created_at FROM calls ORDER BY created_at ASC, id ASC",
);

console.log(`Found ${calls.length} call(s).${dryRun ? " (dry run)" : ""}`);

// 1. Find duplicates, keep the oldest record per (client, normalised URL).
const seen = new Map();
const duplicateIds = [];
for (const call of calls) {
  const key = `${call.client_id}::${hashUrl(call.recording_url || "")}`;
  if (seen.has(key)) duplicateIds.push(call.id);
  else seen.set(key, call.id);
}

if (duplicateIds.length) {
  console.log(`Duplicate calls to remove: ${duplicateIds.length}`);
  if (!dryRun) {
    for (let i = 0; i < duplicateIds.length; i += 500) {
      const chunk = duplicateIds.slice(i, i + 500);
      await connection.query(`DELETE FROM calls WHERE id IN (${chunk.map(() => "?").join(",")})`, chunk);
    }
  }
} else {
  console.log("No duplicate calls found.");
}

// 2. Backfill recording_url_hash for the remaining calls.
const remaining = calls.filter((call) => !duplicateIds.includes(call.id));
let backfilled = 0;
if (!dryRun) {
  for (const call of remaining) {
    const hash = hashUrl(call.recording_url || "");
    const [result] = await connection.query(
      "UPDATE calls SET recording_url_hash = ? WHERE id = ? AND (recording_url_hash IS NULL OR recording_url_hash <> ?)",
      [hash, call.id, hash],
    );
    backfilled += result.affectedRows;
  }
}
console.log(`Backfilled recording_url_hash on ${backfilled} call(s).`);

// 3. Find calls that lack a valid real transcript (simulated, empty or missing)
//    or still carry a simulated audit. These are reset so the live providers can
//    process the real audio again.
const [reprocess] = await connection.query(
  `SELECT c.id, c.client_id
     FROM calls c
    WHERE NOT EXISTS (
            SELECT 1 FROM transcriptions t
             WHERE t.call_id = c.id
               AND t.is_simulated = 0
               AND t.word_count > 0
               AND TRIM(t.transcript) <> ''
          )
       OR EXISTS (SELECT 1 FROM audits a WHERE a.call_id = c.id AND a.is_simulated = 1)`,
);

console.log(`Calls needing real transcription/audit: ${reprocess.length}`);

if (reprocess.length && !dryRun) {
  const ids = reprocess.map((r) => r.id);
  const byId = new Map(reprocess.map((r) => [r.id, r]));
  for (let i = 0; i < ids.length; i += 250) {
    const chunk = ids.slice(i, i + 250);
    const placeholders = chunk.map(() => "?").join(",");
    await connection.query(`DELETE FROM transcriptions WHERE call_id IN (${placeholders})`, chunk);
    await connection.query(`DELETE FROM manual_audit_reviews WHERE call_id IN (${placeholders})`, chunk);
    await connection.query(`DELETE FROM audit_parameter_results WHERE call_id IN (${placeholders})`, chunk);
    await connection.query(`DELETE FROM violations WHERE call_id IN (${placeholders})`, chunk);
    await connection.query(`DELETE FROM audits WHERE call_id IN (${placeholders})`, chunk);
    await connection.query(
      `UPDATE calls
          SET status = ?, score = NULL, band = NULL, needs_review = 0, critical_violations = 0,
              latest_audit_id = NULL, failure_reason = NULL, retry_count = 0, updated_at = NOW()
        WHERE id IN (${placeholders})`,
      [requeue ? "QUEUED" : "UPLOADED", ...chunk],
    );
    if (requeue) {
      for (const id of chunk) {
        const call = byId.get(id);
        const [existing] = await connection.query(
          "SELECT id FROM processing_jobs WHERE call_id = ? AND status IN ('pending','running') LIMIT 1",
          [id],
        );
        if (existing.length) continue;
        await connection.query(
          `INSERT INTO processing_jobs
             (id, call_id, client_id, stage, status, priority, attempts, max_attempts, available_at, payload, created_at, updated_at)
           VALUES (?, ?, ?, 'fetch', 'pending', 2, 0, 3, NOW(), '{}', NOW(), NOW())`,
          [randomUUID(), id, call.client_id],
        );
      }
    }
  }
}

console.log(
  [
    "Done.",
    `  duplicate calls removed: ${duplicateIds.length}`,
    `  calls reset for real processing: ${reprocess.length}`,
    `  re-queued for real STT: ${requeue ? "yes" : "no (run with --requeue once GROQ_API_KEY is set)"}`,
  ].join("\n"),
);

await connection.end();
