import { NextResponse } from "next/server";
import { getCtx, hasRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { applyInventory, parseInventoryCsv, type InventoryResult } from "@/lib/inventory";

export const dynamic = "force-dynamic";

const MAX_BYTES = 10 * 1024 * 1024;
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

export async function POST(request: Request) {
  const ctx = await getCtx();
  if (!ctx) return error("Not signed in", 401);
  if (!hasRole(ctx.user, "ANALYST")) return error("Your role cannot change the inventory", 403);

  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return error("Cross-site request refused", 403);
  }

  const params = new URL(request.url).searchParams;
  const unit = await db.businessUnit.findFirst({
    where: { id: params.get("businessUnitId") ?? "", tenantId: ctx.tenantId },
  });
  if (!unit) return error("Unknown business unit", 400);

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) {
    return error("The inventory file is larger than 10 MB", 413);
  }
  const content = await request.text();
  if (content.length > MAX_BYTES) return error("The inventory file is larger than 10 MB", 413);

  const { rows, errors } = parseInventoryCsv(content);
  if (rows.length === 0) return error(errors[0] ?? "No usable rows in the file", 400);

  const applied = await applyInventory(
    db,
    { tenantId: ctx.tenantId, businessUnitId: unit.id },
    rows,
    params.get("replace") === "true",
  );
  const result: InventoryResult = { ...applied, errors: errors.slice(0, 20) };
  return NextResponse.json({ ...result, errorCount: errors.length });
}
