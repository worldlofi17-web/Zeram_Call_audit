#!/usr/bin/env node
import "dotenv/config";
/**
 * AuditPulse AI standalone queue worker.
 *
 * Claims jobs transactionally through the same API the UI uses, so it can run
 * alongside UI-triggered ticks without duplicate processing.
 *
 * Usage:
 *   APP_URL=http://localhost:3000 WORKER_TOKEN=... node scripts/worker.mjs
 */
const APP_URL = process.env.APP_URL || "http://localhost:3000";
const WORKER_TOKEN = process.env.WORKER_TOKEN || "";
const POLL_MS = Number(process.env.WORKER_POLL_INTERVAL_SECONDS || 5) * 1000;
const BATCH = Number(process.env.WORKER_BATCH_SIZE || 5);

if (!WORKER_TOKEN) {
  console.warn("[worker] WORKER_TOKEN is not set. Requests will only succeed if a super-admin cookie is forwarded.");
}

let stopping = false;
process.on("SIGINT", () => {
  stopping = true;
  console.log("\n[worker] shutting down after the current iteration…");
});

async function tick() {
  const res = await fetch(`${APP_URL}/api/internal/worker`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-worker-token": WORKER_TOKEN },
    body: JSON.stringify({ limit: BATCH, worker: `cli-${process.pid}` }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`worker tick failed HTTP ${res.status} ${text.slice(0, 200)}`);
  }
  return res.json();
}

async function main() {
  console.log(`[worker] AuditPulse AI queue worker → ${APP_URL} (batch ${BATCH}, poll ${POLL_MS}ms)`);
  while (!stopping) {
    try {
      const result = await tick();
      if (result.paused) {
        console.log("[worker] queue paused by administrator; idling");
      } else if (result.claimed) {
        console.log(`[worker] claimed ${result.claimed} · succeeded ${result.succeeded} · failed ${result.failed} · recovered ${result.recovered}`);
        (result.messages || []).forEach((m) => console.log(`  - ${m}`));
      }
    } catch (error) {
      console.error(`[worker] ${error.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

main();
