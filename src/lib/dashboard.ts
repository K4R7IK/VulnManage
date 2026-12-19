import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { SEVERITIES, type SeverityKey } from "@/lib/labels";
import { overdueWhere, type SlaPolicy } from "@/lib/sla";

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

type Scope = { tenantId: string; bu: string };

/** Every dashboard query starts here, so tenant and business unit always apply. */
const scoped = ({ tenantId, bu }: Scope): Prisma.FindingWhereInput => ({
  tenantId,
  ...(bu ? { asset: { businessUnitId: bu } } : {}),
});

const bySeverity = (rows: { severity: SeverityKey; _count: number }[]) =>
  Object.fromEntries(SEVERITIES.map((s) => [s, rows.find((r) => r.severity === s)?._count ?? 0])) as Record<
    SeverityKey,
    number
  >;

export async function severityAndSla(scope: Scope, policy: SlaPolicy) {
  const open = { ...scoped(scope), status: "OPEN" as const };
  const [openRows, overdueRows] = await Promise.all([
    db.finding.groupBy({ by: ["severity"], where: open, _count: true }),
    db.finding.groupBy({ by: ["severity"], where: { ...open, ...overdueWhere(policy) }, _count: true }),
  ]);
  return { open: bySeverity(openRows), overdue: bySeverity(overdueRows) };
}

export async function headlineCounts(scope: Scope) {
  const base = scoped(scope);
  const [new30, fixed30, reopened, accepted] = await Promise.all([
    db.finding.count({ where: { ...base, firstSeenAt: { gte: daysAgo(30) } } }),
    db.finding.count({ where: { ...base, status: "FIXED", fixedAt: { gte: daysAgo(30) } } }),
    db.finding.count({ where: { ...base, status: "OPEN", reopenCount: { gt: 0 } } }),
    db.finding.count({ where: { ...base, status: "RISK_ACCEPTED" } }),
  ]);
  return { new30, fixed30, reopened, accepted };
}

/** Average days from opened to fixed, for findings fixed in the last 90 days. */
export async function meanTimeToFix(scope: Scope) {
  const rows = await db.$queryRaw<{ severity: SeverityKey; days: number; fixed: number }[]>`
    SELECT f."severity"::text AS severity,
           AVG(EXTRACT(EPOCH FROM (f."fixedAt" - f."openedAt")) / 86400)::float AS days,
           COUNT(*)::int AS fixed
    FROM "Finding" f
    JOIN "Asset" a ON a."id" = f."assetId"
    WHERE f."tenantId" = ${scope.tenantId}
      AND f."status" = 'FIXED'
      AND f."fixedAt" >= ${daysAgo(90)}
      AND f."fixedAt" >= f."openedAt"
      ${scope.bu ? Prisma.sql`AND a."businessUnitId" = ${scope.bu}` : Prisma.empty}
    GROUP BY 1`;
  return Object.fromEntries(rows.map((row) => [row.severity, row])) as Partial<
    Record<SeverityKey, { days: number; fixed: number }>
  >;
}

export type TrendPoint = { month: string; "All open": number; "Critical and high": number };

/**
 * Open findings at the end of each of the last 12 months, rebuilt from the
 * event history: detected and reopened add one, fixed and other closures
 * remove one. Events carry the scan date, so scans uploaded late still land
 * in the right month. Severity is the finding's current severity.
 */
export async function openTrend(scope: Scope): Promise<TrendPoint[]> {
  const rows = await db.$queryRaw<{ month: Date; high: boolean; delta: number }[]>`
    SELECT date_trunc('month', e."at") AS month,
           (f."severity" IN ('CRITICAL', 'HIGH')) AS high,
           SUM(CASE
                 WHEN e."type" IN ('DETECTED', 'REOPENED') THEN 1
                 WHEN e."type" = 'FIXED' THEN -1
                 WHEN e."type" = 'STATUS_CHANGED' THEN
                   (CASE WHEN e."toStatus" = 'OPEN' THEN 1 ELSE 0 END)
                   - (CASE WHEN e."fromStatus" = 'OPEN' THEN 1 ELSE 0 END)
                 ELSE 0
               END)::int AS delta
    FROM "FindingEvent" e
    JOIN "Finding" f ON f."id" = e."findingId"
    JOIN "Asset" a ON a."id" = f."assetId"
    WHERE f."tenantId" = ${scope.tenantId}
      ${scope.bu ? Prisma.sql`AND a."businessUnitId" = ${scope.bu}` : Prisma.empty}
    GROUP BY 1, 2
    ORDER BY 1`;

  const label = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
  const now = new Date();
  const points: TrendPoint[] = [];
  for (let back = 11; back >= 0; back -= 1) {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back + 1, 1));
    let all = 0;
    let high = 0;
    for (const row of rows) {
      if (row.month >= nextMonth) break;
      all += row.delta;
      if (row.high) high += row.delta;
    }
    points.push({
      month: label.format(monthStart),
      "All open": Math.max(0, all),
      "Critical and high": Math.max(0, high),
    });
  }
  return points;
}

/** The vulnerabilities that affect the most assets right now. */
export async function topVulnerabilities(scope: Scope) {
  const rows = await db.finding.groupBy({
    by: ["pluginId", "title", "severity"],
    where: { ...scoped(scope), status: "OPEN" },
    _count: true,
    orderBy: [{ severity: "desc" }, { _count: { pluginId: "desc" } }],
    take: 10,
  });
  return rows.map((row) => ({
    pluginId: row.pluginId,
    title: row.title,
    severity: row.severity,
    assets: row._count,
  }));
}

export async function topAssets(scope: Scope) {
  const rows = await db.finding.groupBy({
    by: ["assetId"],
    where: { ...scoped(scope), status: "OPEN" },
    _count: true,
    orderBy: { _count: { assetId: "desc" } },
    take: 10,
  });
  const assets = await db.asset.findMany({
    where: { id: { in: rows.map((row) => row.assetId) } },
    select: { id: true, fqdn: true, hostname: true, ip: true, owner: true, criticality: true, inInventory: true },
  });
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return rows.flatMap((row) => {
    const asset = byId.get(row.assetId);
    return asset ? [{ ...asset, open: row._count }] : [];
  });
}

export async function recentScans(scope: Scope) {
  return db.scan.findMany({
    where: {
      tenantId: scope.tenantId,
      status: "COMPLETED",
      ...(scope.bu ? { businessUnitId: scope.bu } : {}),
    },
    orderBy: { scanDate: "desc" },
    take: 8,
  });
}
