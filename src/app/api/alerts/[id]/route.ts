import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { alerts, notificationJobs } from "@/db/schema";
import { assertClientAccess, logActivity, requireApiUser } from "@/lib/auth";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";
import { dispatchNotifications, retryFailedNotificationJobs } from "@/lib/notifications";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"]);
    const { id } = await params;
    const alert = (await db.select().from(alerts).where(eq(alerts.id, id)).limit(1))[0];
    if (!alert) return jsonError("Alert not found", 404);
    assertClientAccess(user, alert.clientId);
    const body = (await request.json()) as { action: string };

    if (body.action === "acknowledge") {
      await db
        .update(alerts)
        .set({ status: "ACKNOWLEDGED", acknowledgedBy: user.id, acknowledgedAt: new Date() })
        .where(eq(alerts.id, id));
      await db.update(notificationJobs).set({ status: "CANCELLED" }).where(and(eq(notificationJobs.alertId, id), eq(notificationJobs.status, "PENDING")));
      await logActivity({ user, clientId: alert.clientId, action: "ALERT_ACKNOWLEDGED", entityType: "alert", entityId: id });
      return jsonOk({ ok: true, status: "ACKNOWLEDGED" });
    }
    if (body.action === "resolve") {
      await db
        .update(alerts)
        .set({ status: "RESOLVED", acknowledgedBy: user.id, acknowledgedAt: alert.acknowledgedAt || new Date(), resolvedAt: new Date() })
        .where(eq(alerts.id, id));
      await db.update(notificationJobs).set({ status: "CANCELLED" }).where(and(eq(notificationJobs.alertId, id), eq(notificationJobs.status, "PENDING")));
      await logActivity({ user, clientId: alert.clientId, action: "ALERT_RESOLVED", entityType: "alert", entityId: id });
      return jsonOk({ ok: true, status: "RESOLVED" });
    }
    if (body.action === "reopen") {
      await db.update(alerts).set({ status: "OPEN", resolvedAt: null }).where(eq(alerts.id, id));
      return jsonOk({ ok: true, status: "OPEN" });
    }
    if (body.action === "approve") {
      await db.update(alerts).set({ status: "OPEN", requiresApproval: false }).where(eq(alerts.id, id));
      await db.update(notificationJobs).set({ status: "PENDING" }).where(and(eq(notificationJobs.alertId, id), eq(notificationJobs.status, "PENDING")));
      const result = await dispatchNotifications(10, alert.clientId, id);
      await logActivity({ user, clientId: alert.clientId, action: "ALERT_APPROVED", entityType: "alert", entityId: id, detail: result });
      return jsonOk({ ok: true, status: "OPEN", ...result });
    }
    if (body.action === "retry-delivery") {
      const jobs = await db.select({ id: notificationJobs.id }).from(notificationJobs).where(and(eq(notificationJobs.alertId, id), eq(notificationJobs.status, "FAILED")));
      const retried = await retryFailedNotificationJobs(jobs.map((j) => j.id));
      const result = await dispatchNotifications(10, alert.clientId, id);
      return jsonOk({ ok: true, retried, ...result });
    }
    return jsonError("Unknown alert action", 400);
  } catch (error) {
    return handleApiError(error);
  }
}
