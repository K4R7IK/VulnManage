import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/generated/prisma/client";
import { emptyStats, ingestHost } from "../src/lib/import/ingest";
import { parseNessusXml } from "../src/lib/import/nessus-xml";
import { applyInventory, parseInventoryCsv } from "../src/lib/inventory";

describe("inventory CSV", () => {
  it("accepts common header names and normalises values", () => {
    const { rows, errors } = parseInventoryCsv(
      "Host Name,IP Address,MAC_Address,Owner,Priority,Env\n" +
        "WEB01.corp.local,10.0.0.5,00-11-22-33-44-55,Web team,High,prod\n" +
        "db01,10.0.0.6,,DBA,critical,prod\n",
    );
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({
      fqdn: "web01.corp.local",
      hostname: null,
      mac: "00:11:22:33:44:55",
      owner: "Web team",
      criticality: "HIGH",
      environment: "prod",
    });
    expect(rows[1]).toMatchObject({ hostname: "db01", criticality: "CRITICAL" });
  });

  it("reports bad rows with their line number and keeps the good ones", () => {
    const { rows, errors } = parseInventoryCsv(
      "hostname,ip,criticality\nok,10.0.0.1,low\n,10.0.0.0/24,\nbad,10.0.0.2,urgent\n,,\n",
    );
    expect(rows).toHaveLength(1);
    expect(errors).toHaveLength(3);
    expect(errors[0]).toContain("Line 3");
  });

  it("refuses a file with no identifying column", () => {
    expect(parseInventoryCsv("owner,notes\nme,x\n").errors[0]).toContain("identifying column");
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("inventory and scans (needs TEST_DATABASE_URL)", () => {
  let prisma: PrismaClient;
  let scope: { tenantId: string; businessUnitId: string };

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url! }) });
    const tenant = await prisma.tenant.create({ data: { name: `inv-${Date.now()}` } });
    const unit = await prisma.businessUnit.create({ data: { tenantId: tenant.id, name: "BU" } });
    scope = { tenantId: tenant.id, businessUnitId: unit.id };
  });

  afterAll(async () => {
    await prisma.tenant.delete({ where: { id: scope.tenantId } });
    await prisma.$disconnect();
  });

  const load = (csv: string, replace = false) =>
    applyInventory(prisma, scope, parseInventoryCsv(csv).rows, replace);

  async function scan(file: string) {
    const record = await prisma.scan.create({
      data: {
        ...scope,
        name: file,
        fileName: file,
        fileHash: file,
        source: "NESSUS_XML",
        scanDate: new Date("2025-01-01"),
      },
    });
    const stats = emptyStats();
    await parseNessusXml(path.join(__dirname, "fixtures", file), (host) =>
      ingestHost(prisma, record, host, stats),
    );
    return stats;
  }

  it("maps scanned hosts onto inventory records and flags the rest", async () => {
    // web01 is listed by short name only, plus a server that is never scanned.
    await load("hostname,ip,owner\nweb01,,Web team\nbackup01,10.0.0.99,Infra\n");
    const stats = await scan("scan1.nessus");

    // scan1 covers web01.corp.local and db01.corp.local. Only db01 is unknown.
    expect(stats).toMatchObject({ hosts: 2, unknownHosts: 1 });
    expect(await prisma.asset.count({ where: scope })).toBe(3);

    const web = await prisma.asset.findFirstOrThrow({ where: { ...scope, hostname: "web01" } });
    expect(web).toMatchObject({ inInventory: true, owner: "Web team", ip: "10.0.0.5" });
    expect(web.fqdn).toBe("web01.corp.local");
    expect(web.lastSeenAt).not.toBeNull();

    const db = await prisma.asset.findFirstOrThrow({ where: { ...scope, fqdn: "db01.corp.local" } });
    expect(db.inInventory).toBe(false);

    const backup = await prisma.asset.findFirstOrThrow({ where: { ...scope, hostname: "backup01" } });
    expect(backup).toMatchObject({ inInventory: true, lastSeenAt: null });
  });

  it("adopts an already scanned host when it is added to the inventory later", async () => {
    const result = await load("fqdn,criticality\ndb01.corp.local,critical\n");
    expect(result).toMatchObject({ created: 0, updated: 1, matchedScanned: 1 });
    const db = await prisma.asset.findFirstOrThrow({ where: { ...scope, fqdn: "db01.corp.local" } });
    expect(db).toMatchObject({ inInventory: true, criticality: "CRITICAL" });
    expect(await prisma.finding.count({ where: { assetId: db.id } })).toBe(1);
  });

  it("replace removes unlisted assets from inventory without losing scan data", async () => {
    const result = await load("fqdn\nweb01.corp.local\n", true);
    expect(result.removed).toBe(2);
    // backup01 was never scanned, so it is gone. db01 keeps its findings.
    expect(await prisma.asset.count({ where: { ...scope, hostname: "backup01" } })).toBe(0);
    const db = await prisma.asset.findFirstOrThrow({ where: { ...scope, fqdn: "db01.corp.local" } });
    expect(db.inInventory).toBe(false);
    expect(await prisma.finding.count({ where: { assetId: db.id } })).toBe(1);
  });

  it("does not merge two inventory hosts that share an IP but have different names", async () => {
    await load("hostname,ip\nprinter-a,10.5.5.5\nprinter-b,10.5.5.5\n");
    expect(await prisma.asset.count({ where: { ...scope, ip: "10.5.5.5" } })).toBe(2);
  });
});
