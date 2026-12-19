export type SeverityName = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type ParsedItem = {
  pluginId: string;
  port: number;
  protocol: string;
  title: string;
  /** null means informational: it proves the host was scanned but is not tracked. */
  severity: SeverityName | null;
  cvss: number | null;
  cves: string[];
  synopsis: string | null;
  description: string | null;
  solution: string | null;
  references: string[];
  pluginOutput: string | null;
};

export type ParsedHost = {
  hostUuid: string | null;
  mac: string | null;
  fqdn: string | null;
  hostname: string | null;
  ip: string | null;
  os: string | null;
  /** When this host was scanned, if the file says so. */
  scannedAt: Date | null;
  items: ParsedItem[];
};

export const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export const clean = (value: string | undefined | null) => {
  const trimmed = value?.replaceAll("\u0000", "").trim();
  return trimmed ? trimmed : null;
};
