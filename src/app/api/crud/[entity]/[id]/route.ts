import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  alertRules,
  auditParameters,
  campaigns,
  clientApiKeys,
  clients,
  generatedReports,
  promptTemplates,
  promptVersions,
  uploadBatches,
  users,
  webhookEndpoints,
} from "@/db/schema";
import { assertClientAccess, hashPassword, logActivity, requireApiUser } from "@/lib/auth";
import { handleApiError, isHttpUrl, jsonError, jsonOk } from "@/lib/http";

type AnyRow = Record<string, unknown> & { clientId?: string | null };

async function loadEntity(entity: string, id: string): Promise<AnyRow | undefined> {
  switch (entity) {
    case "clients":
      return (await db.select().from(clients).where(eq(clients.id, id)).limit(1))[0];
    case "campaigns":
      return (await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1))[0];
    case "audit-parameters":
      return (await db.select().from(auditParameters).where(eq(auditParameters.id, id)).limit(1))[0];
    case "prompts":
      return (await db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).limit(1))[0];
    case "alert-rules":
      return (await db.select().from(alertRules).where(eq(alertRules.id, id)).limit(1))[0];
    case "users":
      return (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
    case "api-keys":
      return (await db.select().from(clientApiKeys).where(eq(clientApiKeys.id, id)).limit(1))[0];
    case "reports":
      return (await db.select({ id: generatedReports.id, clientId: generatedReports.clientId }).from(generatedReports).where(eq(generatedReports.id, id)).limit(1))[0];
    case "upload-batches":
      return (await db.select({ id: uploadBatches.id, clientId: uploadBatches.clientId }).from(uploadBatches).where(eq(uploadBatches.id, id)).limit(1))[0];
    case "webhooks":
      return (await db.select().from(webhookEndpoints).where(eq(webhookEndpoints.id, id)).limit(1))[0];
    default:
      return undefined;
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ entity: string; id: string }> }) {
  try {
    const user = await requireApiUser();
    const { entity, id } = await params;
    const before = await loadEntity(entity, id);
    if (!before) return jsonError("Record not found", 404);
    if (entity !== "clients" && before.clientId) assertClientAccess(user, before.clientId as string);
    const body = (await request.json()) as Record<string, unknown>;

    const allowClientAdmin = ["campaigns", "audit-parameters", "prompts", "alert-rules", "users", "api-keys", "webhooks", "clients"].includes(entity);
    if (!["SUPER_ADMIN", "CLIENT_ADMIN"].includes(user.role) && !allowClientAdmin) return jsonError("Not permitted", 403);
    if (user.role === "QUALITY_ANALYST" || user.role === "VIEWER") return jsonError("Not permitted", 403);

    switch (entity) {
      case "clients": {
        if (user.role !== "SUPER_ADMIN" && before.id !== user.clientId) return jsonError("Cross-tenant access denied", 403);
        const patch: Record<string, unknown> = {};
        for (const key of [
          "name",
          "industry",
          "contactName",
          "contactEmail",
          "contactPhone",
          "address",
          "timezone",
          "status",
          "defaultLanguage",
          "notes",
          "logoUrl",
          "criticalAlertRecipients",
          "ccRecipients",
          "dailyReportRecipients",
          "weeklyReportRecipients",
          "currency",
        ]) {
          if (key in body) patch[key] = body[key];
        }
        if ("passingScore" in body) {
          const n = Number(body.passingScore);
          if (!Number.isFinite(n) || n < 0 || n > 100) return jsonError("Passing score must be 0-100", 400);
          patch.passingScore = n;
        }
        for (const key of ["minAudioDurationSeconds", "minSpeechDurationSeconds", "minTranscriptWords", "minAuditCoveragePercent"] as const) {
          if (key in body) {
            const n = Number(body[key]);
            const max = key === "minAuditCoveragePercent" ? 100 : 10000;
            if (!Number.isFinite(n) || n < 0 || n > max) return jsonError(`${key} is out of range`, 400);
            patch[key] = Math.round(n);
          }
        }
        for (const key of ["skipGeminiForIneligible", "saveTranscriptionForSkipped"] as const) {
          if (key in body) patch[key] = Boolean(body[key]);
        }
        if (user.role === "SUPER_ADMIN") {
          if ("costPerSuccessfulAudit" in body) {
            const n = Number(body.costPerSuccessfulAudit);
            if (!Number.isFinite(n) || n < 0) return jsonError("Cost per audit must be >= 0", 400);
            patch.costPerSuccessfulAudit = n.toFixed(2);
          }
        }
        if (user.role !== "SUPER_ADMIN") {
          delete patch.status;
          delete patch.name;
          delete patch.logoUrl;
          delete patch.balanceAmount;
          delete patch.costPerSuccessfulAudit;
          delete patch.currency;
        }
        const [updated] = await db.update(clients).set({ ...patch, updatedAt: new Date() })
          .where(and(eq(clients.id, id), isNull(clients.deletedAt))).returning();
        if (!updated) return jsonError("Client not found", 404);
        await logActivity({ user, clientId: id, action: "CLIENT_UPDATED", entityType: "client", entityId: id, detail: { fields: Object.keys(patch) } });
        return jsonOk(updated);
      }
      case "campaigns": {
        const patch: Record<string, unknown> = {};
        for (const key of ["name", "description", "language", "passingScore", "promptId", "status"]) {
          if (key in body) patch[key] = body[key];
        }
        for (const key of ["minAudioDurationSeconds", "minSpeechDurationSeconds", "minTranscriptWords", "minAuditCoveragePercent"] as const) {
          if (key in body) {
            if (body[key] === null || body[key] === "") patch[key] = null;
            else {
              const n = Number(body[key]);
              const max = key === "minAuditCoveragePercent" ? 100 : 10000;
              if (!Number.isFinite(n) || n < 0 || n > max) return jsonError(`${key} is out of range`, 400);
              patch[key] = Math.round(n);
            }
          }
        }
        for (const key of ["skipGeminiForIneligible", "saveTranscriptionForSkipped"] as const) {
          if (key in body) patch[key] = body[key] === null ? null : Boolean(body[key]);
        }
        await db.update(campaigns).set({ ...patch, updatedAt: new Date() }).where(eq(campaigns.id, id));
        const updated = (await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1))[0];
        await logActivity({ user, clientId: updated.clientId, action: "CAMPAIGN_UPDATED", entityType: "campaign", entityId: id });
        return jsonOk(updated);
      }
      case "audit-parameters": {
        const patch: Record<string, unknown> = {};
        for (const key of [
          "name",
          "category",
          "description",
          "instructions",
          "positiveExamples",
          "negativeExamples",
          "evaluationType",
          "criticalViolation",
          "mandatory",
          "alertSeverity",
          "alertEnabled",
          "displayOrder",
          "active",
        ]) {
          if (key in body) patch[key] = body[key];
        }
        if ("maxScore" in body) patch.maxScore = Math.max(1, Math.min(100, Number(body.maxScore)));
        if ("weight" in body) patch.weight = Math.max(0.1, Math.min(50, Number(body.weight)));
        await db.update(auditParameters).set({ ...patch, updatedAt: new Date() }).where(eq(auditParameters.id, id));
        const updated = (await db.select().from(auditParameters).where(eq(auditParameters.id, id)).limit(1))[0];
        await logActivity({ user, clientId: updated.clientId, action: "PARAMETER_UPDATED", entityType: "audit_parameter", entityId: id, detail: { fields: Object.keys(patch) } });
        return jsonOk(updated);
      }
      case "prompts": {
        const patch: Record<string, unknown> = {};
        for (const key of [
          "name",
          "campaignId",
          "systemInstructions",
          "businessContext",
          "auditInstructions",
          "complianceRequirements",
          "outputLanguage",
          "status",
        ]) {
          if (key in body) patch[key] = body[key];
        }
        const activate = body.active === true;
        if (activate) patch.active = true;
        if (body.active === false) patch.active = false;
        const current = (await db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).limit(1))[0];
        const contentChanged = ["systemInstructions", "businessContext", "auditInstructions", "complianceRequirements", "outputLanguage"].some(
          (k) => k in patch && patch[k] !== (current as unknown as Record<string, unknown>)[k],
        );
        const nextVersion = contentChanged ? current.version + 1 : current.version;
        if (contentChanged) {
          patch.version = nextVersion;
          patch.status = "DRAFT";
        }
        await db
          .update(promptTemplates)
          .set({ ...patch, updatedBy: user.id, updatedAt: new Date() })
          .where(eq(promptTemplates.id, id));
        const updated = (await db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).limit(1))[0];
        if (activate) {
          await db
            .update(promptTemplates)
            .set({ active: false, updatedAt: new Date() })
            .where(and(eq(promptTemplates.clientId, current.clientId), ne(promptTemplates.id, id)));
          await db.update(promptTemplates).set({ active: true, status: "ACTIVE" }).where(eq(promptTemplates.id, id));
        }
        if (contentChanged) {
          await db.insert(promptVersions).values({
            promptId: id,
            version: nextVersion,
            snapshot: {
              name: updated.name,
              systemInstructions: updated.systemInstructions,
              businessContext: updated.businessContext,
              auditInstructions: updated.auditInstructions,
              complianceRequirements: updated.complianceRequirements,
              outputLanguage: updated.outputLanguage,
              version: nextVersion,
            },
            note: `Updated by ${user.name}`,
            createdBy: user.id,
          });
        }
        await logActivity({
          user,
          clientId: updated.clientId,
          action: activate ? "PROMPT_ACTIVATED" : "PROMPT_UPDATED",
          entityType: "prompt",
          entityId: id,
          detail: { version: nextVersion },
        });
        return jsonOk(await db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).limit(1).then((r) => r[0]));
      }
      case "alert-rules": {
        const patch: Record<string, unknown> = {};
        for (const key of [
          "name",
          "campaignId",
          "triggerType",
          "parameterId",
          "operator",
          "threshold",
          "severity",
          "recipients",
          "cc",
          "enabled",
          "mode",
          "cooldownMinutes",
          "requiresApproval",
        ]) {
          if (key in body) patch[key] = body[key];
        }
        await db.update(alertRules).set({ ...patch, updatedAt: new Date() }).where(eq(alertRules.id, id));
        const updated = (await db.select().from(alertRules).where(eq(alertRules.id, id)).limit(1))[0];
        await logActivity({ user, clientId: updated.clientId, action: "ALERT_RULE_UPDATED", entityType: "alert_rule", entityId: id });
        return jsonOk(updated);
      }
      case "users": {
        const target = (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
        if (!target) return jsonError("User not found", 404);
        if (user.role !== "SUPER_ADMIN" && (target.clientId !== user.clientId || target.role === "SUPER_ADMIN")) {
          return jsonError("Cross-tenant access denied", 403);
        }
        const patch: Record<string, unknown> = {};
        for (const key of ["name", "phone", "designation", "role", "clientId", "status", "menuAccess"]) {
          if (key in body) patch[key] = body[key];
        }
        if (user.role !== "SUPER_ADMIN") {
          delete patch.role;
          delete patch.clientId;
        } else if (patch.role === "SUPER_ADMIN") {
          patch.clientId = null;
          patch.menuAccess = null;
        }
        if ("menuAccess" in patch) {
          const allowed = new Set(["dashboard","coaching","upload","calls","queue","reports","clients","settings","users","alerts","campaigns","prompts","parameters","integrations","activity","audits","transcriptions"]);
          if (patch.menuAccess !== null && (!Array.isArray(patch.menuAccess) || !patch.menuAccess.every((k) => allowed.has(String(k))))) {
            return jsonError("Invalid menu access", 400);
          }
          if ((patch.role ?? target.role) === "SUPER_ADMIN") patch.menuAccess = null;
        }
        if (body.password) {
          const pwd = String(body.password);
          if (pwd.length < 8) return jsonError("Password must be at least 8 characters", 400);
          patch.passwordHash = hashPassword(pwd);
        }
        if (Object.keys(patch).length === 0) return jsonError("No valid fields to update", 400);
        await db.update(users).set({ ...patch, updatedAt: new Date() }).where(eq(users.id, id));
        const updated = (await db.select({ id: users.id, email: users.email, name: users.name, phone: users.phone, designation: users.designation, role: users.role, clientId: users.clientId, status: users.status, menuAccess: users.menuAccess }).from(users).where(eq(users.id, id)).limit(1))[0];
        await logActivity({ user, clientId: updated.clientId, action: "USER_UPDATED", entityType: "user", entityId: id, detail: { fields: Object.keys(patch) } });
        return jsonOk(updated);
      }
      case "api-keys": {
        await db.update(clientApiKeys).set({ revokedAt: new Date() }).where(eq(clientApiKeys.id, id));
        const updated = (
          await db
            .select({ id: clientApiKeys.id, revokedAt: clientApiKeys.revokedAt })
            .from(clientApiKeys)
            .where(eq(clientApiKeys.id, id))
            .limit(1)
        )[0];
        await logActivity({ user, clientId: before.clientId as string, action: "API_KEY_REVOKED", entityType: "client_api_key", entityId: id });
        return jsonOk(updated);
      }
      case "webhooks": {
        if (body.url && !isHttpUrl(String(body.url))) return jsonError("Webhook URL must be a valid public endpoint", 400);
        const patch: Record<string, unknown> = {};
        for (const key of ["url", "events", "enabled"]) if (key in body) patch[key] = body[key];
        await db.update(webhookEndpoints).set(patch).where(eq(webhookEndpoints.id, id));
        const updated = (await db.select().from(webhookEndpoints).where(eq(webhookEndpoints.id, id)).limit(1))[0];
        return jsonOk(updated);
      }
      default:
        return jsonError("Unknown entity", 404);
    }
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ entity: string; id: string }> }) {
  try {
    const user = await requireApiUser();
    if (!["SUPER_ADMIN", "CLIENT_ADMIN"].includes(user.role)) return jsonError("Not permitted", 403);
    const { entity, id } = await params;
    const before = await loadEntity(entity, id);
    if (!before) return jsonError("Record not found", 404);
    if (entity === "users" && id === user.id) return jsonError("You cannot delete your own login.", 409);
    if (entity === "reports" && !before.clientId && user.role !== "SUPER_ADMIN") return jsonError("Not permitted", 403);
    if (entity === "users" && user.role !== "SUPER_ADMIN") {
      const targetRole = String(before.role || "");
      if (before.clientId !== user.clientId || targetRole === "SUPER_ADMIN") return jsonError("Cross-tenant access denied", 403);
    }
    if (entity !== "clients" && before.clientId) assertClientAccess(user, before.clientId as string);

    switch (entity) {
      case "clients": {
        if (user.role !== "SUPER_ADMIN") return jsonError("Only super admins can delete clients", 403);
        const deletedAt = new Date();
        const [removed] = await db.update(clients).set({ deletedAt, status: "INACTIVE", updatedAt: deletedAt })
          .where(and(eq(clients.id, id), isNull(clients.deletedAt))).returning({ id: clients.id });
        if (removed) await logActivity({ user, clientId: id, action: "CLIENT_DELETED", entityType: "client", entityId: id });
        return jsonOk({ ok: true });
      }
      case "campaigns":
        await db.update(campaigns).set({ status: "ARCHIVED", updatedAt: new Date() }).where(eq(campaigns.id, id));
        break;
      case "audit-parameters":
        await db.update(auditParameters).set({ active: false, updatedAt: new Date() }).where(eq(auditParameters.id, id));
        break;
      case "prompts": {
        await db.transaction(async (tx) => {
          const updatedAt = new Date();
          await tx.update(promptTemplates).set({ status: "ARCHIVED", active: false, updatedAt }).where(eq(promptTemplates.id, id));
          await tx.update(campaigns).set({ promptId: null, updatedAt }).where(and(eq(campaigns.clientId, String(before.clientId)), eq(campaigns.promptId, id)));
        });
        break;
      }
      case "alert-rules":
        await db.delete(alertRules).where(eq(alertRules.id, id));
        break;
      case "users": {
        const deleted = await db.transaction(async (tx) => {
          const accounts = await tx.select().from(users).where(inArray(users.id, [user.id, id])).orderBy(users.id).for("update");
          const actor = accounts.find((account) => account.id === user.id);
          const target = accounts.find((account) => account.id === id);
          if (!actor || actor.deletedAt || actor.status !== "ACTIVE" || (actor.role !== "SUPER_ADMIN" && (
            actor.role !== "CLIENT_ADMIN" || !actor.clientId || target?.clientId !== actor.clientId || target.role === "SUPER_ADMIN"
          ))) return false;
          if (target && !target.deletedAt) {
            const deletedAt = new Date();
            await tx.update(users).set({ deletedAt, status: "SUSPENDED", updatedAt: deletedAt }).where(eq(users.id, id));
          }
          return true;
        });
        if (!deleted) return jsonError("Not permitted", 403);
        break;
      }
      case "api-keys":
        await db.update(clientApiKeys).set({ revokedAt: new Date() }).where(eq(clientApiKeys.id, id));
        break;
      case "reports":
        await db.delete(generatedReports).where(eq(generatedReports.id, id));
        break;
      case "upload-batches":
        await db.delete(uploadBatches).where(eq(uploadBatches.id, id));
        break;
      case "webhooks":
        await db.delete(webhookEndpoints).where(eq(webhookEndpoints.id, id));
        break;
      default:
        return jsonError("Unknown entity", 404);
    }
    await logActivity({ user, clientId: before.clientId as string | undefined, action: `${entity.toUpperCase()}_DELETED`, entityType: entity, entityId: id });
    return jsonOk({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
