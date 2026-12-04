import { getCurrentUser } from "@/lib/auth";
import { runtimeConfig } from "@/lib/config";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";
import { queueStats, runWorker } from "@/lib/pipeline";

export const maxDuration = 300;

async function authorize(request: Request) {
  const token = request.headers.get("x-worker-token") || "";
  if (runtimeConfig.worker.authToken && token === runtimeConfig.worker.authToken) return true;
  const user = await getCurrentUser();
  return user?.role === "SUPER_ADMIN";
}

export async function GET(request: Request) {
  try {
    if (!(await authorize(request))) return jsonError("Worker authentication required", 401);
    return jsonOk({ stats: await queueStats(null), pollIntervalSeconds: runtimeConfig.worker.pollIntervalSeconds });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    if (!(await authorize(request))) return jsonError("Worker authentication required", 401);
    const body = (await request.json().catch(() => ({}))) as { limit?: number; worker?: string };
    const result = await runWorker(Math.min(25, body.limit || 5), body.worker || `cron-${Date.now()}`);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
