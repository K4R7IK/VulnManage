import { createReadStream } from "node:fs";
import sax from "sax";
import { clean, type ParsedHost, type ParsedItem, type SeverityName } from "./types";

const SEVERITY: Record<string, SeverityName | null> = {
  "0": null,
  "1": "LOW",
  "2": "MEDIUM",
  "3": "HIGH",
  "4": "CRITICAL",
};

const ITEM_TEXT_FIELDS = new Set([
  "description",
  "synopsis",
  "solution",
  "see_also",
  "cve",
  "cvss3_base_score",
  "cvss_base_score",
  "plugin_output",
]);

/**
 * Streams a .nessus (NessusClientData_v2) file and calls onHost once per
 * ReportHost, so a large export never has to fit in memory.
 */
export function parseNessusXml(
  filePath: string,
  onHost: (host: ParsedHost) => Promise<void>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const input = createReadStream(filePath);
    const parser = sax.createStream(true, { trim: false });

    let sawRoot = false;
    let host: (ParsedHost & { name: string }) | null = null;
    let tagName: string | null = null;
    let item: (ParsedItem & { cvss2: number | null; cvss3: number | null }) | null = null;
    let field: string | null = null;
    let text = "";
    let queue: Promise<void> = Promise.resolve();
    let failed = false;

    const fail = (error: unknown) => {
      if (failed) return;
      failed = true;
      input.destroy();
      reject(error instanceof Error ? error : new Error(String(error)));
    };

    parser.on("opentag", (node) => {
      const attrs = node.attributes as Record<string, string>;
      switch (node.name) {
        case "NessusClientData_v2":
          sawRoot = true;
          break;
        case "ReportHost":
          host = {
            name: attrs.name ?? "",
            hostUuid: null,
            mac: null,
            fqdn: null,
            hostname: null,
            ip: null,
            os: null,
            scannedAt: null,
            items: [],
          };
          break;
        case "tag":
          if (host && !item) {
            tagName = attrs.name ?? null;
            text = "";
          }
          break;
        case "ReportItem":
          if (host) {
            item = {
              pluginId: attrs.pluginID ?? "",
              port: Number.parseInt(attrs.port ?? "0", 10) || 0,
              protocol: (attrs.protocol ?? "").toLowerCase(),
              title: attrs.pluginName ?? "",
              severity: SEVERITY[attrs.severity ?? "0"] ?? null,
              cvss: null,
              cvss2: null,
              cvss3: null,
              cves: [],
              synopsis: null,
              description: null,
              solution: null,
              references: [],
              pluginOutput: null,
            };
          }
          break;
        default:
          if (item && ITEM_TEXT_FIELDS.has(node.name)) {
            field = node.name;
            text = "";
          }
      }
    });

    const onText = (chunk: string) => {
      if (tagName || field) text += chunk;
    };
    parser.on("text", onText);
    parser.on("cdata", onText);

    parser.on("closetag", (name) => {
      if (name === "tag" && host && tagName) {
        const value = clean(text);
        if (value) {
          switch (tagName) {
            case "host-ip":
              host.ip = value;
              break;
            case "host-fqdn":
              host.fqdn = value.toLowerCase();
              break;
            case "netbios-name":
            case "hostname":
              host.hostname ??= value.toLowerCase();
              break;
            case "mac-address":
              host.mac = value.split(/\s+/)[0].toLowerCase();
              break;
            case "host-uuid":
            case "host_uuid":
              host.hostUuid = value.toLowerCase();
              break;
            case "operating-system":
              host.os = value.split("\n")[0];
              break;
            case "HOST_END":
            case "HOST_START": {
              const date = new Date(value);
              if (!Number.isNaN(date.getTime()) && (tagName === "HOST_END" || !host.scannedAt)) {
                host.scannedAt = date;
              }
              break;
            }
          }
        }
        tagName = null;
        return;
      }

      if (item && field === name) {
        const value = clean(text);
        if (value) {
          switch (name) {
            case "description":
              item.description = value;
              break;
            case "synopsis":
              item.synopsis = value;
              break;
            case "solution":
              item.solution = value;
              break;
            case "plugin_output":
              item.pluginOutput = value;
              break;
            case "see_also":
              item.references.push(...value.split(/\s+/).filter(Boolean));
              break;
            case "cve":
              item.cves.push(value.toUpperCase());
              break;
            case "cvss3_base_score":
              item.cvss3 = Number.parseFloat(value);
              break;
            case "cvss_base_score":
              item.cvss2 = Number.parseFloat(value);
              break;
          }
        }
        field = null;
        return;
      }

      if (name === "ReportItem" && host && item) {
        const { cvss2, cvss3, ...rest } = item;
        const score = cvss3 ?? cvss2;
        host.items.push({ ...rest, cvss: Number.isFinite(score) ? score : null });
        item = null;
        return;
      }

      if (name === "ReportHost" && host) {
        const { name: reportName, ...done } = host;
        if (!done.ip && !done.fqdn && !done.hostname) {
          // Older exports only carry the identifier in the name attribute.
          if (/^\d{1,3}(\.\d{1,3}){3}$/.test(reportName)) done.ip = reportName;
          else done.hostname = reportName.toLowerCase();
        }
        host = null;
        // Hold the file stream while the host is written, to bound memory.
        input.pause();
        queue = queue
          .then(() => onHost(done))
          .then(() => {
            if (!failed) input.resume();
          })
          .catch(fail);
      }
    });

    parser.on("error", fail);
    parser.on("end", () => {
      queue
        .then(() => {
          if (failed) return;
          if (!sawRoot) throw new Error("Not a Nessus v2 export (.nessus) file");
          resolve();
        })
        .catch(fail);
    });
    input.on("error", fail);
    input.pipe(parser);
  });
}
