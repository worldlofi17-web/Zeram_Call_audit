import { runtimeConfig } from "@/lib/config";
import { runWorker } from "@/lib/pipeline";

const local = globalThis as typeof globalThis & { auditPulseWorkerStarted?: boolean };

export function startLocalWorker() {
  if (local.auditPulseWorkerStarted) return;
  local.auditPulseWorkerStarted = true;

  const pollSeconds = Math.max(1, runtimeConfig.worker.pollIntervalSeconds || 3);
  const minimumLease = Math.max(420, runtimeConfig.stt.timeoutSeconds * 2 + 60);
  async function tick() {
    let delayMs = pollSeconds * 1000;
    try {
      const result = await runWorker(1, "local-server", null, minimumLease);
      if (result.claimed) delayMs = 0;
    } catch (error) {
      console.error("[worker] Local processing failed", error);
    } finally {
      setTimeout(tick, delayMs).unref();
    }
  }

  setTimeout(tick, pollSeconds * 1000).unref();
}
