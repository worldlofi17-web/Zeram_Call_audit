import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, logActivity, verifyPassword } from "@/lib/auth";
import { handleApiError, jsonError, jsonOk } from "@/lib/http";
import { ensureSeeded } from "@/lib/seed";

const schema = z.object({ email: z.string().email(), password: z.string().min(1) });

const attempts = new Map<string, { count: number; resetAt: number }>();

export async function POST(request: Request) {
  try {
    await ensureSeeded();
    const ip = request.headers.get("x-forwarded-for") || "local";
    const limit = attempts.get(ip);
    if (limit && limit.count >= 10 && Date.now() < limit.resetAt) {
      return jsonError("Too many sign-in attempts. Please wait a few minutes.", 429);
    }
    const body = schema.parse(await request.json());
    const user = (await db.select().from(users).where(eq(users.email, body.email.toLowerCase())).limit(1))[0];
    if (!user || user.deletedAt || !verifyPassword(body.password, user.passwordHash)) {
      attempts.set(ip, { count: (limit?.count || 0) + 1, resetAt: Date.now() + 5 * 60 * 1000 });
      return jsonError("Invalid email or password", 401);
    }
    if (user.status !== "ACTIVE") return jsonError("This account has been suspended. Contact your administrator.", 403);
    await createSession(user.id);
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
    await logActivity({
      user: { id: user.id, name: user.name, email: user.email, role: user.role, clientId: user.clientId, clientName: null, clientCode: null, menuAccess: (user as any).menuAccess ?? null },
      action: "LOGIN",
      entityType: "user",
      entityId: user.id,
      ip,
    });
    attempts.delete(ip);
    return jsonOk({ ok: true, role: user.role });
  } catch (error) {
    return handleApiError(error);
  }
}
