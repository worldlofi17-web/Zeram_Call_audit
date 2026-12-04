import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { promptTemplates, promptVersions } from "@/db/schema";
import { assertClientAccess, logActivity, requireApiUser } from "@/lib/auth";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await params;
    const prompt = (await db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).limit(1))[0];
    if (!prompt) return jsonError("Prompt not found", 404);
    assertClientAccess(user, prompt.clientId);
    const versions = await db
      .select({
        id: promptVersions.id,
        version: promptVersions.version,
        note: promptVersions.note,
        createdAt: promptVersions.createdAt,
        snapshot: promptVersions.snapshot,
      })
      .from(promptVersions)
      .where(eq(promptVersions.promptId, id))
      .orderBy(desc(promptVersions.version));
    return jsonOk({ prompt, versions });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(["SUPER_ADMIN", "CLIENT_ADMIN"]);
    const { id } = await params;
    const prompt = (await db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).limit(1))[0];
    if (!prompt) return jsonError("Prompt not found", 404);
    assertClientAccess(user, prompt.clientId);
    const body = (await request.json()) as { version: number };
    const target = (
      await db
        .select()
        .from(promptVersions)
        .where(and(eq(promptVersions.promptId, id), eq(promptVersions.version, Number(body.version))))
        .limit(1)
    )[0];
    if (!target) return jsonError("Version not found", 404);
    const snapshot = target.snapshot as Record<string, string>;
    const nextVersion = prompt.version + 1;
    await db
      .update(promptTemplates)
      .set({
        systemInstructions: snapshot.systemInstructions || prompt.systemInstructions,
        businessContext: snapshot.businessContext || prompt.businessContext,
        auditInstructions: snapshot.auditInstructions || prompt.auditInstructions,
        complianceRequirements: snapshot.complianceRequirements || prompt.complianceRequirements,
        outputLanguage: snapshot.outputLanguage || prompt.outputLanguage,
        version: nextVersion,
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(eq(promptTemplates.id, id));
    const restored = (await db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).limit(1))[0];
    await db.insert(promptVersions).values({
      promptId: id,
      version: nextVersion,
      snapshot: {
        name: restored.name,
        systemInstructions: restored.systemInstructions,
        businessContext: restored.businessContext,
        auditInstructions: restored.auditInstructions,
        complianceRequirements: restored.complianceRequirements,
        outputLanguage: restored.outputLanguage,
        version: nextVersion,
        restoredFrom: body.version,
      },
      note: `Restored from version ${body.version} by ${user.name}`,
      createdBy: user.id,
    });
    await logActivity({ user, clientId: prompt.clientId, action: "PROMPT_VERSION_RESTORED", entityType: "prompt", entityId: id, detail: { from: body.version, to: nextVersion } });
    return jsonOk(restored);
  } catch (error) {
    return handleApiError(error);
  }
}
