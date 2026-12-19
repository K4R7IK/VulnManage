import type { ReactNode } from "react";
import { switchTenantAction } from "@/app/actions/app";
import { logoutAction } from "@/app/actions/auth";
import { Shell } from "@/components/Shell";
import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { ROLE_LABEL } from "@/lib/labels";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await requireCtx();
  const tenants =
    ctx.user.role === "PLATFORM_ADMIN"
      ? await db.tenant.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })
      : null;

  return (
    <Shell
      userName={ctx.user.name}
      roleLabel={ROLE_LABEL[ctx.user.role]}
      tenantId={ctx.tenantId}
      tenantName={ctx.tenantName}
      tenants={tenants}
      switchTenant={switchTenantAction}
      logout={logoutAction}
    >
      {children}
    </Shell>
  );
}
