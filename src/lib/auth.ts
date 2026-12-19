import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hash, verify } from "@node-rs/argon2";
import { db } from "@/lib/db";
import type { Role, Tenant } from "@/generated/prisma/client";
import { slaPolicy, type SlaPolicy } from "@/lib/sla";

const SESSION_COOKIE = "vm_session";
const TENANT_COOKIE = "vm_tenant";
const SESSION_HOURS = 12;

const ROLE_RANK: Record<Role, number> = {
  VIEWER: 0,
  ANALYST: 1,
  TENANT_ADMIN: 2,
  PLATFORM_ADMIN: 3,
};

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  tenantId: string | null;
};

export type Ctx = {
  user: SessionUser;
  tenantId: string;
  tenantName: string;
  sla: SlaPolicy;
};

const ctxFor = (user: SessionUser, tenant: Tenant): Ctx => ({
  user,
  tenantId: tenant.id,
  tenantName: tenant.name,
  sla: slaPolicy(tenant),
});

export function hasRole(user: { role: Role }, min: Role) {
  return ROLE_RANK[user.role] >= ROLE_RANK[min];
}

export const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

export const newToken = () => randomBytes(32).toString("base64url");

export const hashPassword = (password: string) => hash(password);

export async function verifyPassword(passwordHash: string, password: string) {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function createSession(userId: string) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3600_000);
  await db.session.create({
    data: { tokenHash: sha256(token), userId, expiresAt },
  });
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(SESSION_HOURS * 3600));
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  store.delete(SESSION_COOKIE);
  store.delete(TENANT_COOKIE);
}

/** The signed-in user, or null. Cached for the duration of one request. */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date() || !session.user.isActive) return null;
  const { id, email, name, role, tenantId } = session.user;
  return { id, email, name, role, tenantId };
});

/**
 * Resolves the tenant the request works in. Tenant users are pinned to their
 * own tenant. A platform admin picks one with the tenant switcher.
 */
export const getCtx = cache(async (): Promise<Ctx | null> => {
  const user = await getUser();
  if (!user) return null;
  if (user.role !== "PLATFORM_ADMIN") {
    if (!user.tenantId) return null;
    const tenant = await db.tenant.findUnique({ where: { id: user.tenantId } });
    return tenant ? ctxFor(user, tenant) : null;
  }
  const chosen = (await cookies()).get(TENANT_COOKIE)?.value;
  const tenant =
    (chosen && (await db.tenant.findUnique({ where: { id: chosen } }))) ||
    (await db.tenant.findFirst({ orderBy: { createdAt: "asc" } }));
  return tenant ? ctxFor(user, tenant) : null;
});

/** For pages and server actions: redirects to login when not allowed. */
export async function requireCtx(min: Role = "VIEWER"): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  if (!hasRole(ctx.user, min)) redirect("/dashboard?denied=1");
  return ctx;
}

export async function setActiveTenant(tenantId: string) {
  (await cookies()).set(TENANT_COOKIE, tenantId, cookieOptions(365 * 24 * 3600));
}
