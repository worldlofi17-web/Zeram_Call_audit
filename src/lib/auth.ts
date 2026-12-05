import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { activityLogs, clients, users, type MenuKey, type Role, type User } from "@/db/schema";
import { runtimeConfig } from "@/lib/config";
import { canAccessMenu } from "@/lib/navigation";

const COOKIE = "ap_session";
const secretKey = new TextEncoder().encode(runtimeConfig.jwtSecret);

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  CLIENT_ADMIN: "Client Admin",
  QUALITY_ANALYST: "Quality Analyst",
  VIEWER: "Viewer",
};

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  clientId: string | null;
  clientName: string | null;
  clientCode: string | null;
  menuAccess: MenuKey[] | null;
};

export async function createSession(userId: string) {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("8h")
    .sign(secretKey);
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
}

export async function destroySession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey);
    if (!payload.sub) return null;
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        clientId: users.clientId,
        status: users.status,
        menuAccess: users.menuAccess,
        clientName: clients.name,
        clientCode: clients.code,
        clientStatus: clients.status,
      })
      .from(users)
      .leftJoin(clients, and(eq(users.clientId, clients.id), isNull(clients.deletedAt)))
      .where(and(eq(users.id, payload.sub), isNull(users.deletedAt)))
      .limit(1);
    const row = rows[0];
    if (!row || row.status !== "ACTIVE") return null;
    if (row.role !== "SUPER_ADMIN" && !row.clientId) return null;
    if (row.clientId && row.clientStatus !== "ACTIVE") return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      clientId: row.clientId,
      clientName: row.clientName,
      clientCode: row.clientCode,
      menuAccess: row.menuAccess ?? null,
    };
  } catch {
    return null;
  }
});

export async function requireUser(roles?: Role[]): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (roles && !roles.includes(user.role)) redirect("/dashboard?denied=1");
  return user;
}

export async function requireMenu(key: MenuKey, roles?: Role[]): Promise<SessionUser> {
  const user = await requireUser(roles);
  if (!canAccessMenu(user.role, user.menuAccess, key)) redirect("/dashboard?denied=1");
  return user;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

export async function requireApiUser(roles?: Role[]): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError("Authentication required", 401);
  if (roles && !roles.includes(user.role)) throw new AuthError("You do not have permission for this action", 403);
  return user;
}

export async function requireApiMenu(key: MenuKey, roles?: Role[]): Promise<SessionUser> {
  const user = await requireApiUser(roles);
  if (!canAccessMenu(user.role, user.menuAccess, key)) throw new AuthError("You do not have permission for this menu", 403);
  return user;
}

export function assertClientAccess(user: SessionUser, clientId: string | null | undefined) {
  if (!clientId) throw new AuthError("Client scope is required", 400);
  if (user.role === "SUPER_ADMIN") return clientId;
  if (user.clientId !== clientId) throw new AuthError("Cross-tenant access denied", 403);
  return clientId;
}

export function visibleClientId(user: SessionUser): string | null {
  return user.role === "SUPER_ADMIN" ? null : user.clientId;
}

export function tenantScope(user: SessionUser, requested?: string | null): string | null {
  if (user.role === "SUPER_ADMIN") return requested || null;
  if (!user.clientId) {
    throw new AuthError("Your account is not assigned to a client. Ask a super admin to fix this.", 403);
  }
  if (requested && requested !== user.clientId) throw new AuthError("Cross-tenant access denied", 403);
  return user.clientId;
}

export async function logActivity(input: {
  user?: SessionUser | null;
  clientId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  detail?: Record<string, unknown>;
  ip?: string | null;
}) {
  try {
    await db.insert(activityLogs).values({
      userId: input.user?.id ?? null,
      clientId: input.clientId ?? input.user?.clientId ?? null,
      actorName: input.user?.name ?? "system",
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      detail: input.detail,
      ip: input.ip,
    });
  } catch (error) {
    console.error("[activity-log] failed", (error as Error).message);
  }
}

export async function findUserByEmail(email: string): Promise<User | undefined> {
  const rows = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
  return rows[0];
}
