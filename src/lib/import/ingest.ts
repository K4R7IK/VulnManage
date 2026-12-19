import { randomUUID } from "node:crypto";
import type { PrismaClient, Asset, Prisma } from "@/generated/prisma/client";
import type { ParsedHost, ParsedItem, SeverityName } from "./types";

export type IngestScan = {
  id: string;
  tenantId: string;
  businessUnitId: string;
  scanDate: Date;
};

export type IngestStats = {
  hosts: number;
  created: number;
  reopened: number;
  fixed: number;
  observed: number;
  /** Hosts the scan reported that are not in the asset inventory. */
  unknownHosts: number;
};

export const emptyStats = (): IngestStats => ({
  hosts: 0,
  created: 0,
  reopened: 0,
  fixed: 0,
  observed: 0,
  unknownHosts: 0,
});

const RANK: Record<SeverityName, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

const findingKey = (f: { pluginId: string; port: number; protocol: string }) =>
  `${f.pluginId}|${f.port}|${f.protocol}`;

type TrackedItem = ParsedItem & { severity: SeverityName };

/** One finding per plugin, port and protocol. Extra rows only add CVEs and references. */
export function dedupeItems(items: ParsedItem[]): TrackedItem[] {
  const merged = new Map<string, TrackedItem>();
  for (const item of items) {
    if (!item.severity || !item.pluginId) continue;
    const key = findingKey(item);
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, {
        ...item,
        severity: item.severity,
        cves: [...new Set(item.cves)],
        references: [...new Set(item.references)],
      });
      continue;
    }
    existing.cves = [...new Set([...existing.cves, ...item.cves])];
    existing.references = [...new Set([...existing.references, ...item.references])];
    if (RANK[item.severity] > RANK[existing.severity]) existing.severity = item.severity;
    existing.cvss = Math.max(existing.cvss ?? 0, item.cvss ?? 0) || null;
    existing.pluginOutput ??= item.pluginOutput;
  }
  return [...merged.values()];
}

type Tx = Prisma.TransactionClient;

export type AssetIdentifiers = {
  hostUuid: string | null;
  mac: string | null;
  fqdn: string | null;
  hostname: string | null;
  ip: string | null;
};

export type AssetScope = { tenantId: string; businessUnitId: string };

const LATEST_FIRST = [
  { lastSeenAt: { sort: "desc", nulls: "last" } },
  { createdAt: "asc" },
] satisfies Prisma.AssetOrderByWithRelationInput[];

/**
 * Finds the asset a host belongs to, strongest identifier first: scanner host
 * UUID, MAC address, FQDN, hostname, a short name matching the first label of
 * an FQDN, then IP. An IP-only match is refused when a stronger identifier
 * disagrees, because addresses get reused. Scans and the inventory upload
 * both use this, which is what lets a scanned host map back to the inventory.
 */
export async function findAsset(tx: Tx, scope: AssetScope, host: AssetIdentifiers) {
  const lookups: Prisma.AssetWhereInput[] = [];
  if (host.hostUuid) lookups.push({ hostUuid: host.hostUuid });
  if (host.mac) lookups.push({ mac: host.mac });
  if (host.fqdn) lookups.push({ fqdn: host.fqdn });
  if (host.hostname) lookups.push({ hostname: host.hostname });
  // "web01" in one source and "web01.corp.local" in the other are the same host.
  if (host.fqdn) lookups.push({ fqdn: null, hostname: host.fqdn.split(".")[0] });
  if (host.hostname) lookups.push({ hostname: null, fqdn: { startsWith: `${host.hostname}.` } });

  for (const where of lookups) {
    const asset = await tx.asset.findFirst({ where: { ...scope, ...where }, orderBy: LATEST_FIRST });
    if (asset) return asset;
  }
  if (!host.ip) return null;

  const byIp = await tx.asset.findMany({ where: { ...scope, ip: host.ip }, orderBy: LATEST_FIRST });
  const differs = (a: string | null, b: string | null) => Boolean(a && b && a !== b);
  const shortName = (value: string | null) => value?.split(".")[0] ?? null;
  return (
    byIp.find(
      (candidate) =>
        !differs(candidate.hostUuid, host.hostUuid) &&
        !differs(candidate.mac, host.mac) &&
        !differs(candidate.fqdn, host.fqdn) &&
        !differs(
          shortName(candidate.hostname ?? candidate.fqdn),
          shortName(host.hostname ?? host.fqdn),
        ),
    ) ?? null
  );
}

async function resolveAsset(tx: Tx, scan: IngestScan, host: ParsedHost, seenAt: Date) {
  const scope = { tenantId: scan.tenantId, businessUnitId: scan.businessUnitId };
  const asset: Asset | null = await findAsset(tx, scope, host);

  if (!asset) {
    return tx.asset.create({
      data: {
        ...scope,
        hostUuid: host.hostUuid,
        mac: host.mac,
        fqdn: host.fqdn,
        hostname: host.hostname,
        ip: host.ip,
        os: host.os,
        firstSeenAt: seenAt,
        lastSeenAt: seenAt,
      },
    });
  }

  const newer = !asset.lastSeenAt || seenAt >= asset.lastSeenAt;
  return tx.asset.update({
    where: { id: asset.id },
    data: {
      hostUuid: host.hostUuid ?? asset.hostUuid,
      mac: (newer ? host.mac : null) ?? asset.mac ?? host.mac,
      fqdn: (newer ? host.fqdn : null) ?? asset.fqdn ?? host.fqdn,
      hostname: (newer ? host.hostname : null) ?? asset.hostname ?? host.hostname,
      ip: (newer ? host.ip : null) ?? asset.ip ?? host.ip,
      os: (newer ? host.os : null) ?? asset.os ?? host.os,
      firstSeenAt: !asset.firstSeenAt || seenAt < asset.firstSeenAt ? seenAt : asset.firstSeenAt,
      lastSeenAt: newer ? seenAt : asset.lastSeenAt,
    },
  });
}

/**
 * Applies one scanned host to the database.
 *
 * - A finding not seen before is created as OPEN.
 * - A finding seen again gets a new observation and a later lastSeenAt. If it
 *   had been FIXED it is reopened, keeping all of its history.
 * - An OPEN finding on this host that the scan did not report is marked FIXED.
 *   Only hosts present in the scan are touched, so a partial scan never closes
 *   findings on hosts it did not cover.
 * - A scan older than what is already known only adds history. It never
 *   changes the current status.
 */
export async function ingestHost(
  prisma: PrismaClient,
  scan: IngestScan,
  host: ParsedHost,
  stats: IngestStats,
) {
  const seenAt = host.scannedAt ?? scan.scanDate;
  const items = dedupeItems(host.items);
  let unknown = false;

  await prisma.$transaction(
    async (tx) => {
      const asset = await resolveAsset(tx, scan, host, seenAt);
      if (!asset.inInventory) unknown = true;
      const existing = await tx.finding.findMany({
        where: { assetId: asset.id },
        select: {
          id: true,
          pluginId: true,
          port: true,
          protocol: true,
          status: true,
          severity: true,
          firstSeenAt: true,
          lastSeenAt: true,
          fixedAt: true,
          reopenCount: true,
        },
      });
      const byKey = new Map(existing.map((f) => [findingKey(f), f]));

      const newFindings: Prisma.FindingCreateManyInput[] = [];
      const observations: Prisma.ObservationCreateManyInput[] = [];
      const events: Prisma.FindingEventCreateManyInput[] = [];
      const seenIds = new Set<string>();

      for (const item of items) {
        const details = {
          title: item.title,
          cvss: item.cvss,
          cves: item.cves,
          synopsis: item.synopsis,
          description: item.description,
          solution: item.solution,
          references: item.references,
          pluginOutput: item.pluginOutput,
        };
        const known = byKey.get(findingKey(item));

        if (!known) {
          const id = randomUUID();
          newFindings.push({
            id,
            tenantId: scan.tenantId,
            assetId: asset.id,
            pluginId: item.pluginId,
            port: item.port,
            protocol: item.protocol,
            severity: item.severity,
            firstSeenAt: seenAt,
            lastSeenAt: seenAt,
            openedAt: seenAt,
            ...details,
          });
          events.push({ findingId: id, type: "DETECTED", toStatus: "OPEN", scanId: scan.id, at: seenAt });
          observations.push({ findingId: id, scanId: scan.id, seenAt, severity: item.severity });
          stats.created += 1;
          continue;
        }

        seenIds.add(known.id);
        observations.push({ findingId: known.id, scanId: scan.id, seenAt, severity: item.severity });
        stats.observed += 1;

        const data: Prisma.FindingUpdateInput = {};
        if (seenAt < known.firstSeenAt) {
          data.firstSeenAt = seenAt;
          // Never reopened, so the open period also starts earlier.
          if (known.reopenCount === 0) data.openedAt = seenAt;
        }
        if (seenAt >= known.lastSeenAt) {
          Object.assign(data, details, { lastSeenAt: seenAt, severity: item.severity });
          if (item.severity !== known.severity) {
            events.push({
              findingId: known.id,
              type: "SEVERITY_CHANGED",
              note: `${known.severity} to ${item.severity}`,
              scanId: scan.id,
              at: seenAt,
            });
          }
          if (known.status === "FIXED" && (!known.fixedAt || seenAt > known.fixedAt)) {
            Object.assign(data, {
              status: "OPEN",
              openedAt: seenAt,
              fixedAt: null,
              reopenCount: { increment: 1 },
            });
            events.push({
              findingId: known.id,
              type: "REOPENED",
              fromStatus: "FIXED",
              toStatus: "OPEN",
              scanId: scan.id,
              at: seenAt,
            });
            stats.reopened += 1;
          }
        }
        if (Object.keys(data).length) await tx.finding.update({ where: { id: known.id }, data });
      }

      const fixedIds = existing
        .filter((f) => f.status === "OPEN" && !seenIds.has(f.id) && f.lastSeenAt < seenAt)
        .map((f) => f.id);
      if (fixedIds.length) {
        await tx.finding.updateMany({
          where: { id: { in: fixedIds } },
          data: { status: "FIXED", fixedAt: seenAt },
        });
        for (const findingId of fixedIds) {
          events.push({
            findingId,
            type: "FIXED",
            fromStatus: "OPEN",
            toStatus: "FIXED",
            note: "Not reported by a scan that covered this asset",
            scanId: scan.id,
            at: seenAt,
          });
        }
        stats.fixed += fixedIds.length;
      }

      if (newFindings.length) await tx.finding.createMany({ data: newFindings });
      if (observations.length) {
        await tx.observation.createMany({ data: observations, skipDuplicates: true });
      }
      if (events.length) await tx.findingEvent.createMany({ data: events });
    },
    { timeout: 120_000, maxWait: 30_000 },
  );

  stats.hosts += 1;
  if (unknown) stats.unknownHosts += 1;
}
