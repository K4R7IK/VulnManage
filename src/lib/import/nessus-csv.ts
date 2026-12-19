import { createReadStream } from "node:fs";
import { parse } from "csv-parse";
import { clean, IPV4, type ParsedHost, type SeverityName } from "./types";

const RISK: Record<string, SeverityName | null> = {
  none: null,
  info: null,
  low: "LOW",
  medium: "MEDIUM",
  high: "HIGH",
  critical: "CRITICAL",
};

const REQUIRED = ["Plugin ID", "Host", "Risk", "Name"];

/**
 * Reads a Nessus CSV export. Rows for one host are not guaranteed to be
 * adjacent, so hosts are grouped in memory and handed over at the end.
 * The CSV carries no scan time and no host details beyond the Host column.
 */
export async function parseNessusCsv(
  filePath: string,
  onHost: (host: ParsedHost) => Promise<void>,
): Promise<void> {
  const hosts = new Map<string, ParsedHost>();
  const parser = createReadStream(filePath).pipe(
    parse({ columns: true, bom: true, skip_empty_lines: true, relax_column_count: true }),
  );

  let checked = false;
  for await (const row of parser as AsyncIterable<Record<string, string>>) {
    if (!checked) {
      const missing = REQUIRED.filter((column) => !(column in row));
      if (missing.length) {
        throw new Error(`Not a Nessus CSV export. Missing columns: ${missing.join(", ")}`);
      }
      checked = true;
    }

    const hostValue = clean(row["Host"]);
    const pluginId = clean(row["Plugin ID"]);
    if (!hostValue || !pluginId) continue;

    const key = hostValue.toLowerCase();
    let host = hosts.get(key);
    if (!host) {
      const isIp = IPV4.test(hostValue);
      host = {
        hostUuid: null,
        mac: null,
        fqdn: !isIp && key.includes(".") ? key : null,
        hostname: !isIp && !key.includes(".") ? key : null,
        ip: isIp ? hostValue : null,
        os: null,
        scannedAt: null,
        items: [],
      };
      hosts.set(key, host);
    }

    const cvss = Number.parseFloat(
      row["CVSS v3.0 Base Score"] || row["CVSS v2.0 Base Score"] || "",
    );
    const cve = clean(row["CVE"]);
    host.items.push({
      pluginId,
      port: Number.parseInt(row["Port"] ?? "0", 10) || 0,
      protocol: (row["Protocol"] ?? "").trim().toLowerCase(),
      title: clean(row["Name"]) ?? `Plugin ${pluginId}`,
      severity: RISK[(row["Risk"] ?? "").trim().toLowerCase()] ?? null,
      cvss: Number.isFinite(cvss) ? cvss : null,
      cves: cve ? [cve.toUpperCase()] : [],
      synopsis: clean(row["Synopsis"]),
      description: clean(row["Description"]),
      solution: clean(row["Solution"]),
      references: (row["See Also"] ?? "").split(/\s+/).filter(Boolean),
      pluginOutput: clean(row["Plugin Output"]),
    });
  }

  if (!checked) throw new Error("The CSV file has no rows");
  for (const host of hosts.values()) await onHost(host);
}
