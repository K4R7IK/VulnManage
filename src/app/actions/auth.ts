"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/ActionForm";
import {
  createSession,
  destroySession,
  hashPassword,
  sha256,
  verifyPassword,
} from "@/lib/auth";
import { db } from "@/lib/db";
import { clearRateLimit, rateLimit } from "@/lib/rate-limit";

const password = z.string().min(12, "Password must be at least 12 characters").max(200);
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address"));
const name = z.string().trim().min(1, "Name is required").max(100);

const firstError = (error: z.ZodError) => error.issues[0]?.message ?? "Invalid input";

// Verified against when the email is unknown, so timing does not reveal accounts.
const DUMMY_HASH = hashPassword("not-a-real-password");

export async function setupAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z
    .object({
      name,
      email,
      password,
      tenant: z.string().trim().min(1, "Organisation name is required").max(100),
      businessUnit: z.string().trim().min(1, "Business unit is required").max(100),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const input = parsed.data;
  const passwordHash = await hashPassword(input.password);

  const userId = await db.$transaction(async (tx) => {
    // Setup is only ever available while the instance has no users.
    if ((await tx.user.count()) > 0) return null;
    const tenant = await tx.tenant.create({ data: { name: input.tenant } });
    await tx.businessUnit.create({ data: { tenantId: tenant.id, name: input.businessUnit } });
    const user = await tx.user.create({
      data: { name: input.name, email: input.email, passwordHash, role: "PLATFORM_ADMIN" },
    });
    return user.id;
  });
  if (!userId) return { error: "This instance is already set up. Sign in instead." };

  await createSession(userId);
  redirect("/dashboard");
}

export async function loginAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z
    .object({ email, password: z.string().min(1).max(200) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter your email and password." };

  const forwarded = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `login:${forwarded}:${parsed.data.email}`;
  if (!rateLimit(key, 10, 15 * 60_000)) {
    return { error: "Too many attempts. Wait 15 minutes and try again." };
  }

  const user = await db.user.findUnique({ where: { email: parsed.data.email } });
  const valid = await verifyPassword(user?.passwordHash ?? (await DUMMY_HASH), parsed.data.password);
  if (!user || !valid || !user.isActive) return { error: "Wrong email or password." };

  clearRateLimit(key);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await createSession(user.id);
  redirect("/dashboard");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function acceptInviteAction(
  _: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = z
    .object({ token: z.string().min(10).max(200), name, password })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };

  const passwordHash = await hashPassword(parsed.data.password);
  const result = await db.$transaction(async (tx) => {
    const invite = await tx.invite.findUnique({ where: { tokenHash: sha256(parsed.data.token) } });
    if (!invite || invite.usedAt || invite.expiresAt < new Date()) return "invalid" as const;
    if (await tx.user.findUnique({ where: { email: invite.email } })) return "exists" as const;
    const user = await tx.user.create({
      data: {
        name: parsed.data.name,
        email: invite.email,
        passwordHash,
        role: invite.role,
        tenantId: invite.tenantId,
      },
    });
    await tx.invite.update({ where: { id: invite.id }, data: { usedAt: new Date() } });
    return user.id;
  });

  if (result === "invalid") return { error: "This invite link is no longer valid." };
  if (result === "exists") return { error: "An account with this email already exists." };
  await createSession(result);
  redirect("/dashboard");
}
