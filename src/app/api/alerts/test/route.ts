import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { clients, notificationJobs } from "@/db/schema";
import { logActivity, requireApiUser, tenantScope } from "@/lib/auth";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";
import { createSimpleAlert, dispatchNotifications } from "@/lib/notifications";

export const maxDuration = 60;

export async function POST() {
  try {
    const user = await requireApiUser(["SUPER_ADMIN", "CLIENT_ADMIN"]);
    const scope = tenantScope(user);
    const [client] = await db.select().from(clients).where(and(
      eq(clients.code, "CL-C0A3"),
      eq(clients.status, "ACTIVE"),
      isNull(clients.deletedAt),
      scope ? eq(clients.id, scope) : undefined,
    )).limit(1);
    if (!client) return jsonError("Test client unavailable for this account.", 404);

    const recipient = client.contactEmail?.trim();
    if (!recipient || !/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(recipient)) {
      return jsonError("Set a valid contact email for the Test client.", 400);
    }

    const alertId = await createSimpleAlert({
      clientId: client.id,
      callId: null,
      type: "TEST_CRITICAL_ALERT",
      severity: "CRITICAL",
      subject: "[TEST][CRITICAL] AuditPulse AI email delivery check",
      message: "This is a test of critical alert email delivery for the Test client. No call or customer data is associated with this alert.",
      testRecipient: recipient,
    });
    if (!alertId) return jsonError("Could not create the test alert.", 500);

    await logActivity({ user, clientId: client.id, action: "CRITICAL_ALERT_TEST", entityType: "alert", entityId: alertId });
    await dispatchNotifications(1, client.id, alertId);
    const [job] = await db.select({
      status: notificationJobs.status,
      provider: notificationJobs.provider,
    }).from(notificationJobs).where(eq(notificationJobs.alertId, alertId)).limit(1);

    return jsonOk({ alertId, recipient, status: job?.status ?? "PENDING", simulated: job?.provider === "simulated" });
  } catch (error) {
    return handleApiError(error);
  }
}
