import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/generated/prisma/client";
import { emptyStats, ingestHost } from "../src/lib/import/ingest";
import { parseNessusCsv } from "../src/lib/import/nessus-csv";
import { parseNessusXml } from "../src/lib/import/nessus-xml";
import type { ParsedHost } from "../src/lib/import/types";

const fixture = (name: string) => path.join(__dirname, "fixtures", name);

async function collect(parse: typeof parseNessusXml, file: string) {
  const hosts: ParsedHost[] = [];
  await parse(fixture(file), async (host) => void hosts.push(host));
  return hosts;
}

describe("parsers", () => {
  it("reads hosts, identifiers and items from a .nessus file", async () => {
    const hosts = await collect(parseNessusXml, "scan1.nessus");
    expect(hosts).toHaveLength(2);
    const [web] = hosts;
    expect(web).toMatchObject({
      ip: "10.0.0.5",
      fqdn: "web01.corp.local",
      mac: "00:11:22:33:44:55",
      os: "Linux Kernel 5.15",
    });
    expect(web.scannedAt?.getFullYear()).toBe(2025);
    expect(web.items).toHaveLength(3);
    const tls = web.items.find((i) => i.pluginId === "1001")!;
    expect(tls).toMatchObject({ port: 443, protocol: "tcp", severity: "HIGH", cvss: 7.5 });
    expect(tls.cves).toEqual(["CVE-2020-0001", "CVE-2020-0002"]);
    expect(tls.references).toHaveLength(2);
    expect(tls.description).toBe("Desc & more");
    expect(web.items.find((i) => i.pluginId === "19506")!.severity).toBeNull();
  });

  it("rejects XML that is not a Nessus export", async () => {
    await expect(collect(parseNessusXml, "scan.csv")).rejects.toThrow();
  });

  it("groups CSV rows by host", async () => {
    const hosts = await collect(parseNessusCsv, "scan.csv");
    expect(hosts).toHaveLength(2);
    expect(hosts[0].ip).toBe("10.0.0.5");
    expect(hosts[0].items).toHaveLength(3);
    expect(hosts[1]).toMatchObject({ fqdn: "files.corp.local", ip: null });
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("ingest (needs TEST_DATABASE_URL)", () => {
  let prisma: PrismaClient;
  let tenantId: string;
  let businessUnitId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url! }) });
    const tenant = await prisma.tenant.create({ data: { name: `test-${Date.now()}` } });
    const unit = await prisma.businessUnit.create({ data: { tenantId: tenant.id, name: "BU" } });
    tenantId = tenant.id;
    businessUnitId = unit.id;
  });

  afterAll(async () => {
    await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  async function run(file: string, parse = parseNessusXml, scanDate = new Date("2025-01-01")) {
    const scan = await prisma.scan.create({
      data: {
        tenantId,
        businessUnitId,
        name: file,
        fileName: file,
        fileHash: file,
        source: "NESSUS_XML",
        scanDate,
      },
    });
    const stats = emptyStats();
    await parse(fixture(file), (host) => ingestHost(prisma, scan, host, stats));
    return stats;
  }

  const finding = (pluginId: string) =>
    prisma.finding.findFirstOrThrow({
      where: { tenantId, pluginId },
      include: { events: { orderBy: { at: "asc" } }, observations: true },
    });

  it("creates assets and open findings on first import", async () => {
    const stats = await run("scan1.nessus");
    expect(stats).toMatchObject({ hosts: 2, created: 3, fixed: 0, reopened: 0 });
    expect(await prisma.asset.count({ where: { tenantId } })).toBe(2);
    const tls = await finding("1001");
    expect(tls.status).toBe("OPEN");
    expect(tls.cves).toHaveLength(2);
  });

  it("tracks a finding across scans and fixes only on hosts that were scanned", async () => {
    const stats = await run("scan2.nessus");
    expect(stats).toMatchObject({ hosts: 1, created: 1, fixed: 1, observed: 1 });

    const tls = await finding("1001");
    expect(tls.status).toBe("OPEN");
    expect(tls.observations).toHaveLength(2);
    expect(tls.pluginOutput).toBe("different text");
    expect(tls.firstSeenAt.getMonth()).toBe(0);
    expect(tls.lastSeenAt.getMonth()).toBe(3);

    expect((await finding("1002")).status).toBe("FIXED");
    // db01 was not in scan2, so its finding must stay open.
    expect((await finding("2001")).status).toBe("OPEN");
  });

  it("reopens a returning finding with its history and follows a host to a new IP", async () => {
    const stats = await run("scan3.nessus");
    expect(stats).toMatchObject({ hosts: 2, created: 0, reopened: 1 });

    const trace = await finding("1002");
    expect(trace.status).toBe("OPEN");
    expect(trace.reopenCount).toBe(1);
    expect(trace.firstSeenAt.getFullYear()).toBe(2025);
    expect(trace.events.map((e) => e.type)).toEqual(["DETECTED", "FIXED", "REOPENED"]);

    const tls = await finding("1001");
    expect(tls.severity).toBe("CRITICAL");
    expect(tls.events.map((e) => e.type)).toContain("SEVERITY_CHANGED");

    // Same MAC and FQDN on a new address is the same asset, not a third one.
    expect(await prisma.asset.count({ where: { tenantId } })).toBe(2);
    expect((await finding("2001")).status).toBe("FIXED");
    expect((await finding("1003")).status).toBe("FIXED");
  });

  it("does not change current status when an older scan is imported late", async () => {
    await prisma.scan.deleteMany({ where: { tenantId, fileName: "scan2.nessus" } });
    const stats = await run("scan2.nessus");
    expect(stats).toMatchObject({ fixed: 0, reopened: 0 });
    expect((await finding("1002")).status).toBe("OPEN");
    expect((await finding("1003")).status).toBe("FIXED");
  });

  it("merges CSV rows that differ only by CVE and matches the asset by IP", async () => {
    const stats = await run("scan.csv", parseNessusCsv, new Date("2027-07-01"));
    expect(stats.hosts).toBe(2);
    expect(await prisma.asset.count({ where: { tenantId } })).toBe(3);
    const tls = await finding("1001");
    expect(tls.cves.sort()).toEqual(["CVE-2020-0001", "CVE-2020-0002"]);
    expect(tls.observations.length).toBeGreaterThanOrEqual(3);
  });
});
