import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { calls, processingJobs } from "@/db/schema";
import { assertClientAccess, logActivity, requireApiMenu, requireApiUser } from "@/lib/auth";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";
import { cancelJobs } from "@/lib/pipeline";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiMenu("calls");
    const { id } = await params;
    const [call] = await db.select({ status: calls.status, clientId: calls.clientId }).from(calls).where(eq(calls.id, id));
    if (!call) return jsonError("Call not found", 404);
    assertClientAccess(user, call.clientId);
    return jsonOk({ status: call.status }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(["SUPER_ADMIN", "CLIENT_ADMIN"]);
    const { id } = await params;
    const call = (await db.select().from(calls).where(eq(calls.id, id)).limit(1))[0];
    if (!call) return jsonError("Call not found", 404);
    assertClientAccess(user, call.clientId);

    const jobs = await db
      .select({ id: processingJobs.id })
      .from(processingJobs)
      .where(and(eq(processingJobs.callId, id), inArray(processingJobs.status, ["pending", "running"])));
    await cancelJobs(jobs.map((job) => job.id));

    await db.delete(calls).where(eq(calls.id, id));
    await logActivity({
      user,
      clientId: call.clientId,
      action: "CALL_DELETED",
      entityType: "call",
      entityId: id,
      detail: { ref: call.ref, recordingUrl: call.recordingUrl },
    });

    return jsonOk({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
