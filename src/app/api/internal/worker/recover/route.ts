import { jsonError, jsonOk, handleApiError } from "@/lib/http";
import { nextWorkerDelay } from "@/lib/pipeline";
import { publishWorkerWake } from "@/lib/worker-trigger";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return jsonError("Worker authentication required", 401);
  }

  try {
    const delay = await nextWorkerDelay();
    if (delay !== null) await publishWorkerWake(delay);
    return jsonOk({ scheduled: delay !== null });
  } catch (error) {
    return handleApiError(error);
  }
}
