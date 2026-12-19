import { parse } from "csv-parse/sync";
import type { Criticality, PrismaClient } from "@/generated/prisma/client";
import { findAsset, type AssetScope } from "@/lib/import/ingest";

export type InventoryRow = {
  line: number;
  hostname: string | null;
  fqdn: string | null;
  ip: string | null;
  mac: string | null;
  os: string | null;
  owner: string | null;
  criticality: Criticality | null;
  environment: string | null;
  description: string | null;
};

export type InventoryResult = {
  rows: number;
  created: number;
  updated: number;
  /** Rows that matched a host a scan had already reported. */
  matchedScanned: number;
  removed: number;
  errors: string[];
};

export const INVENTORY_COLUMNS = [
  "hostname",
  "fqdn",
  "ip",
  "mac",
  "os",
  "owner",
  "criticality",
  "environment",
  "description",
] as const;

// Header names people actually use, mapped to our columns.
const ALIASES: Record<string, (typeof INVENTORY_COLUMNS)[number]> = {
  hostname: "hostname",
  host: "hostname",
  name: "hostname",
  "host name": "hostname",
  "asset name": "hostname",
  "device name": "hostname",
  fqdn: "fqdn",
  dns: "fqdn",
  "dns name": "fqdn",
  ip: "ip",
  "ip address": "ip",
  ipaddress: "ip",
  ipv4: "ip",
  mac: "mac",
  "mac address": "mac",
  macaddress: "mac",
  os: "os",
  "operating system": "os",
  owner: "owner",
  "asset owner": "owner",
  criticality: "criticality",
  priority: "criticality",
  environment: "environment",
  env: "environment",
  description: "description",
  notes: "description",
  comment: "description",
};

const CRITICALITY: Record<string, Criticality> = {
  low: "LOW",
  medium: "MEDIUM",
  med: "MEDIUM",
  high: "HIGH",
  critical: "CRITICAL",
  crit: "CRITICAL",
};

const IP = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]+:[0-9a-f:]*)$/i;
const MAC = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/;
const MAX_ROWS = 20_000;

const text = (value: string | undefined, max = 255) => {
  const trimmed = value?.replaceAll("\u0000", "").trim();
  return trimmed ? trimmed.slice(0, max) : null;
};

/** Reads an inventory CSV. Bad rows are reported and skipped, never guessed at. */
export function parseInventoryCsv(content: string): { rows: InventoryRow[]; errors: string[] } {
  const errors: string[] = [];
  let records: Record<string, string>[];
  try {
    records = parse(content, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
      columns: (header: string[]) =>
        header.map((name) => ALIASES[name.trim().toLowerCase().replaceAll("_", " ")] ?? `_${name}`),
    });
  } catch (error) {
    return { rows: [], errors: [`Not a readable CSV file: ${(error as Error).message}`] };
  }
  if (records.length === 0) return { rows: [], errors: ["The file has no data rows."] };
  if (records.length > MAX_ROWS) {
    return { rows: [], errors: [`The file has more than ${MAX_ROWS.toLocaleString()} rows.`] };
  }
  const known = Object.keys(records[0]).filter((key) => !key.startsWith("_"));
  if (!known.some((key) => ["hostname", "fqdn", "ip", "mac"].includes(key))) {
    return {
      rows: [],
      errors: ["No identifying column found. Include at least one of: hostname, fqdn, ip, mac."],
    };
  }

  const rows: InventoryRow[] = [];
  records.forEach((record, index) => {
    const line = index + 2;
    let hostname = text(record.hostname)?.toLowerCase() ?? null;
    let fqdn = text(record.fqdn)?.toLowerCase() ?? null;
    const ip = text(record.ip);
    const mac = text(record.mac)?.toLowerCase().replaceAll("-", ":") ?? null;
    const criticality = text(record.criticality)?.toLowerCase() ?? null;

    // A dotted name in the hostname column is really an FQDN.
    if (hostname?.includes(".") && !IP.test(hostname) && !fqdn) {
      fqdn = hostname;
      hostname = null;
    }
    if (!hostname && !fqdn && !ip && !mac) {
      errors.push(`Line ${line}: no hostname, FQDN, IP or MAC address.`);
      return;
    }
    if (ip && !IP.test(ip)) {
      errors.push(`Line ${line}: "${ip}" is not an IP address. Ranges are not supported.`);
      return;
    }
    if (mac && !MAC.test(mac)) {
      errors.push(`Line ${line}: "${mac}" is not a MAC address.`);
      return;
    }
    if (criticality && !CRITICALITY[criticality]) {
      errors.push(`Line ${line}: criticality "${criticality}" must be low, medium, high or critical.`);
      return;
    }
    rows.push({
      line,
      hostname,
      fqdn,
      ip,
      mac,
      os: text(record.os),
      owner: text(record.owner),
      criticality: criticality ? CRITICALITY[criticality] : null,
      environment: text(record.environment),
      description: text(record.description, 1000),
    });
  });
  return { rows, errors };
}

/**
 * Writes inventory rows for one business unit. A row that matches a host a
 * scan already reported adopts that asset, so its findings map to the
 * inventory record. With replace set, assets in the business unit that are not
 * in the file leave the inventory: scanned ones stay and show up as not in
 * inventory, and ones that were never scanned are deleted.
 */
export async function applyInventory(
  prisma: PrismaClient,
  scope: AssetScope,
  rows: InventoryRow[],
  replace: boolean,
): Promise<Omit<InventoryResult, "errors">> {
  const result = { rows: rows.length, created: 0, updated: 0, matchedScanned: 0, removed: 0 };
  const now = new Date();
  const kept = new Set<string>();

  await prisma.$transaction(
    async (tx) => {
      for (const row of rows) {
        const asset = await findAsset(tx, scope, { ...row, hostUuid: null });
        const details = {
          inInventory: true,
          inventoryAt: now,
          owner: row.owner,
          criticality: row.criticality,
          environment: row.environment,
          description: row.description,
        };
        if (!asset) {
          const created = await tx.asset.create({
            data: {
              ...scope,
              hostname: row.hostname,
              fqdn: row.fqdn,
              ip: row.ip,
              mac: row.mac,
              os: row.os,
              ...details,
            },
          });
          kept.add(created.id);
          result.created += 1;
          continue;
        }
        if (kept.has(asset.id)) continue; // a second row for the same asset
        if (!asset.inInventory && asset.lastSeenAt) result.matchedScanned += 1;
        await tx.asset.update({
          where: { id: asset.id },
          data: {
            // Scan data wins for identifiers it has seen. The file fills the gaps.
            hostname: asset.hostname ?? row.hostname,
            fqdn: asset.fqdn ?? row.fqdn,
            ip: asset.ip ?? row.ip,
            mac: asset.mac ?? row.mac,
            os: asset.os ?? row.os,
            ...details,
          },
        });
        kept.add(asset.id);
        result.updated += 1;
      }

      if (replace) {
        const stale = { ...scope, inInventory: true, id: { notIn: [...kept] } };
        const deleted = await tx.asset.deleteMany({ where: { ...stale, lastSeenAt: null } });
        const unlisted = await tx.asset.updateMany({
          where: stale,
          data: { inInventory: false, inventoryAt: null },
        });
        result.removed = deleted.count + unlisted.count;
      }
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  return result;
}
