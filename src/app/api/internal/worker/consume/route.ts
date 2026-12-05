import { handleCallback } from "@vercel/queue";
import { nextWorkerDelay, runWorker } from "@/lib/pipeline";
import { publishWorkerWake } from "@/lib/worker-trigger";

export const maxDuration = 300;

export const POST = handleCallback(async (_message, { messageId }) => {
  const result = await runWorker(1, "vercel-queue", null, maxDuration);
  if (result.paused) return;

  const delay = await nextWorkerDelay();
  if (delay !== null) await publishWorkerWake(delay, messageId);
});
