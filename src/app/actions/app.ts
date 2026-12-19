"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import type { ActionState } from "@/components/ActionForm";
import { hasRole, newToken, requireCtx, setActiveTenant, sha256 } from "@/lib/auth";
import { db } from "@/lib/db";
import { ROLES, STATUSES } from "@/lib/labels";

const INVITE_DAYS = 7;

export async function switchTenantAction(formData: FormData) {
  const ctx = await requireCtx("PLATFORM_ADMIN");
  const tenantId = String(formData.get("tenantId") ?? "");
  if (ctx && (await db.tenant.findUnique({ where: { id: tenantId } }))) {
    await setActiveTenant(tenantId);
  }
  revalidatePath("/", "layout");
}

export async function createTenantAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireCtx("PLATFORM_ADMIN");
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(100),
      businessUnit: z.string().trim().min(1).max(100),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter a tenant name and a first business unit." };
  if (await db.tenant.findUnique({ where: { name: parsed.data.name } })) {
    return { error: "A tenant with this name already exists." };
  }
  await db.tenant.create({
    data: { name: parsed.data.name, businessUnits: { create: { name: parsed.data.businessUnit } } },
  });
  revalidatePath("/", "layout");
  return { ok: `Tenant ${parsed.data.name} created.` };
}

export async function createBusinessUnitAction(
  _: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ctx = await requireCtx("TENANT_ADMIN");
  const parsed = z.string().trim().min(1).max(100).safeParse(formData.get("name"));
  if (!parsed.success) return { error: "Enter a business unit name." };
  const exists = await db.businessUnit.findUnique({
    where: { tenantId_name: { tenantId: ctx.tenantId, name: parsed.data } },
  });
  if (exists) return { error: "This business unit already exists." };
  await db.businessUnit.create({ data: { tenantId: ctx.tenantId, name: parsed.data } });
  revalidatePath("/settings");
  return { ok: "Business unit created." };
}

export async function createInviteAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireCtx("TENANT_ADMIN");
  const parsed = z
    .object({
      email: z.string().trim().toLowerCase().pipe(z.email()),
      role: z.enum(ROLES),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter a valid email address and role." };
  if (await db.user.findUnique({ where: { email: parsed.data.email } })) {
    return { error: "A user with this email already exists." };
  }

  const token = newToken();
  await db.invite.deleteMany({
    where: { tenantId: ctx.tenantId, email: parsed.data.email, usedAt: null },
  });
  await db.invite.create({
    data: {
      tokenHash: sha256(token),
      email: parsed.data.email,
      role: parsed.data.role,
      tenantId: ctx.tenantId,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    },
  });
  revalidatePath("/settings");
  // The token is shown once and only its hash is stored.
  const requestHeaders = await headers();
  const origin =
    requestHeaders.get("origin") ??
    `${requestHeaders.get("x-forwarded-proto") ?? "http"}://${requestHeaders.get("host")}`;
  return {
    ok: `Send this link to ${parsed.data.email}. It works once, for ${INVITE_DAYS} days: ${origin}/invite/${token}`,
  };
}

export async function setUserActiveAction(formData: FormData) {
  const ctx = await requireCtx("TENANT_ADMIN");
  const userId = String(formData.get("userId") ?? "");
  const isActive = formData.get("isActive") === "true";
  if (userId === ctx.user.id) return;
  // Scoped to the active tenant, so an admin cannot touch another tenant's users.
  const { count } = await db.user.updateMany({
    where: { id: userId, tenantId: ctx.tenantId },
    data: { isActive },
  });
  if (count && !isActive) await db.session.deleteMany({ where: { userId } });
  revalidatePath("/settings");
}

export async function updateFindingAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireCtx("ANALYST");
  const parsed = z
    .object({
      findingId: z.string().min(1),
      status: z.enum(STATUSES).or(z.literal("")),
      note: z.string().trim().max(2000),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Invalid input." };
  const { findingId, status, note } = parsed.data;

  const finding = await db.finding.findFirst({ where: { id: findingId, tenantId: ctx.tenantId } });
  if (!finding) return { error: "Finding not found." };

  const changed = status !== "" && status !== finding.status;
  if (!changed && !note) return { error: "Change the status or write a comment." };
  if (changed && status !== "OPEN" && status !== "FIXED" && !note) {
    return { error: "A justification is required for this status." };
  }

  await db.$transaction(async (tx) => {
    if (changed) {
      await tx.finding.update({
        where: { id: finding.id },
        data: {
          status,
          fixedAt: status === "FIXED" ? new Date() : null,
          // Putting a finding back to open starts a new SLA period.
          ...(status === "OPEN" ? { openedAt: new Date() } : {}),
        },
      });
    }
    await tx.findingEvent.create({
      data: {
        findingId: finding.id,
        type: changed ? "STATUS_CHANGED" : "COMMENT",
        fromStatus: changed ? finding.status : null,
        toStatus: changed ? status : null,
        note: note || null,
        userId: ctx.user.id,
      },
    });
  });
  revalidatePath(`/findings/${finding.id}`);
  return { ok: changed ? "Status updated." : "Comment added." };
}

export async function deleteScanAction(formData: FormData) {
  const ctx = await requireCtx("TENANT_ADMIN");
  const scanId = String(formData.get("scanId") ?? "");
  // Only failed scans can be removed. A completed scan is part of the history.
  if (hasRole(ctx.user, "TENANT_ADMIN")) {
    await db.scan.deleteMany({ where: { id: scanId, tenantId: ctx.tenantId, status: "FAILED" } });
  }
  revalidatePath("/scans");
}

export async function setInventoryAction(formData: FormData) {
  const ctx = await requireCtx("ANALYST");
  const assetId = String(formData.get("assetId") ?? "");
  const inInventory = formData.get("inInventory") === "true";
  const asset = await db.asset.findFirst({ where: { id: assetId, tenantId: ctx.tenantId } });
  if (!asset) return;
  if (!inInventory && !asset.lastSeenAt) {
    // Never scanned and no longer listed: nothing left to keep.
    await db.asset.delete({ where: { id: asset.id } });
  } else {
    await db.asset.update({
      where: { id: asset.id },
      data: { inInventory, inventoryAt: inInventory ? new Date() : null },
    });
  }
  revalidatePath("/assets");
}

export async function updateSlaAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireCtx("TENANT_ADMIN");
  const days = z.coerce.number().int().min(1).max(3650);
  const parsed = z
    .object({ slaCritical: days, slaHigh: days, slaMedium: days, slaLow: days })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Each SLA must be a whole number of days from 1 to 3650." };
  await db.tenant.update({ where: { id: ctx.tenantId }, data: parsed.data });
  revalidatePath("/", "layout");
  return { ok: "SLA policy saved." };
}
