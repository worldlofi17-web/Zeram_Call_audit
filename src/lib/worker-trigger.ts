import { send } from "@vercel/queue";
import { after } from "next/server";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";

const WORKER_TOPIC = "auditpulse-processing";

export function publishWorkerWake(delaySeconds = 0, idempotencyKey?: string) {
  return send(WORKER_TOPIC, {}, { delaySeconds, idempotencyKey });
}

export function wakeWorkerAfterResponse() {
  if (process.env.VERCEL !== "1") return;
  after(async () => {
    const key = randomUUID();
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await publishWorkerWake(0, key);
        return;
      } catch (error) {
        if (attempt === 2) console.error("[worker] Could not publish queue wake-up", error);
        else await setTimeout(500 * (attempt + 1));
      }
    }
  });
}
