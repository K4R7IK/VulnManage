import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/** An inventory asset counts as stale when no scan has covered it for this long. */
export const STALE_DAYS = 30;

export const ASSET_VIEWS = ["all", "inventory", "unknown", "never", "stale"] as const;
export type AssetView = (typeof ASSET_VIEWS)[number];

export const ASSET_VIEW_LABEL: Record<AssetView, string> = {
  all: "All assets",
  inventory: "In inventory",
  unknown: "Scanned, not in inventory",
  never: "In inventory, never scanned",
  stale: `In inventory, not scanned for ${STALE_DAYS} days`,
};

const staleBefore = () => new Date(Date.now() - STALE_DAYS * 86_400_000);

export function assetViewWhere(tenantId: string, view: AssetView): Prisma.AssetWhereInput {
  switch (view) {
    case "inventory":
      return { tenantId, inInventory: true };
    case "unknown":
      return { tenantId, inInventory: false };
    case "never":
      return { tenantId, inInventory: true, lastSeenAt: null };
    case "stale":
      return { tenantId, inInventory: true, lastSeenAt: { lt: staleBefore() } };
    default:
      return { tenantId };
  }
}

/** The numbers behind the coverage tiles on the dashboard and the assets page. */
export async function assetCoverage(tenantId: string, businessUnitId = "") {
  const [inventory, unknown, never, stale] = await Promise.all(
    (["inventory", "unknown", "never", "stale"] as const).map((view) =>
      db.asset.count({
        where: { ...assetViewWhere(tenantId, view), ...(businessUnitId ? { businessUnitId } : {}) },
      }),
    ),
  );
  return { inventory, unknown, never, stale, current: inventory - never - stale };
}
