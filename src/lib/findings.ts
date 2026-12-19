import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { SEVERITIES, STATUSES, type SeverityKey, type StatusKey } from "@/lib/labels";
import { overdueWhere, type SlaPolicy } from "@/lib/sla";

export type FindingFilters = {
  q: string;
  severity: SeverityKey[];
  status: StatusKey[];
  bu: string;
  asset: string;
  plugin: string;
  overdue: boolean;
  sort: keyof typeof SORTS;
  page: number;
};

export const SORTS = {
  severity: [{ severity: "desc" }, { lastSeenAt: "desc" }, { id: "asc" }],
  oldest: [{ firstSeenAt: "asc" }, { id: "asc" }],
  newest: [{ firstSeenAt: "desc" }, { id: "asc" }],
  recent: [{ lastSeenAt: "desc" }, { id: "asc" }],
} satisfies Record<string, Prisma.FindingOrderByWithRelationInput[]>;

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? "";

const list = <T extends string>(value: string | string[] | undefined, allowed: readonly T[]) =>
  one(value)
    .split(",")
    .filter((item): item is T => (allowed as readonly string[]).includes(item));

export function parseFilters(params: Params): FindingFilters {
  const status = list(params.status, STATUSES);
  const sort = one(params.sort);
  return {
    q: one(params.q).trim().slice(0, 200),
    severity: list(params.severity, SEVERITIES),
    // Open findings are the default view. "all" lifts the status filter.
    status: one(params.status) === "all" ? [] : status.length ? status : ["OPEN"],
    bu: one(params.bu),
    asset: one(params.asset),
    plugin: one(params.plugin).slice(0, 50),
    overdue: one(params.sla) === "overdue",
    sort: sort in SORTS ? (sort as keyof typeof SORTS) : "severity",
    page: Math.max(1, Number.parseInt(one(params.page), 10) || 1),
  };
}

/** Every findings query goes through here, so the tenant filter cannot be forgotten. */
export function findingWhere(
  tenantId: string,
  f: FindingFilters,
  policy: SlaPolicy,
): Prisma.FindingWhereInput {
  const where: Prisma.FindingWhereInput = { tenantId };
  if (f.plugin) where.pluginId = f.plugin;
  // Overdue only makes sense for open findings, whatever status was picked.
  if (f.overdue) where.AND = [{ status: "OPEN" }, overdueWhere(policy)];
  if (f.severity.length) where.severity = { in: f.severity };
  if (f.status.length) where.status = { in: f.status };
  if (f.asset) where.assetId = f.asset;
  if (f.bu) where.asset = { businessUnitId: f.bu };
  if (f.q) {
    const contains = { contains: f.q, mode: "insensitive" as const };
    where.OR = [
      { title: contains },
      { pluginId: f.q },
      { cves: { has: f.q.toUpperCase() } },
      { asset: { OR: [{ ip: contains }, { hostname: contains }, { fqdn: contains }] } },
    ];
  }
  return where;
}
