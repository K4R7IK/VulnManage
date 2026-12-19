import "server-only";
import { open, rm } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/db";
import { emptyStats, ingestHost } from "./ingest";
import { parseNessusCsv } from "./nessus-csv";
import { parseNessusXml } from "./nessus-xml";

export const UPLOAD_DIR = path.join(process.env.DATA_DIR ?? "./data", "uploads");

export const uploadPath = (scanId: string) => path.join(UPLOAD_DIR, scanId);

/** Looks at the first bytes to tell a .nessus XML export from a CSV export. */
export async function detectSource(filePath: string) {
  const handle = await open(filePath, "r");
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(512), 0, 512, 0);
    const head = buffer.subarray(0, bytesRead).toString("utf8").replace(/^\uFEFF/, "").trimStart();
    return head.startsWith("<") ? ("NESSUS_XML" as const) : ("NESSUS_CSV" as const);
  } finally {
    await handle.close();
  }
}

// Imports run one at a time so two scans never race on the same asset.
let chain: Promise<void> = Promise.resolve();

export function enqueueScan(scanId: string) {
  chain = chain.then(() => processScan(scanId)).catch(() => undefined);
}

async function processScan(scanId: string) {
  const scan = await db.scan.findUnique({ where: { id: scanId } });
  if (!scan || scan.status === "COMPLETED") return;
  const file = uploadPath(scanId);
  const stats = emptyStats();

  try {
    await db.scan.update({ where: { id: scanId }, data: { status: "PROCESSING", error: null } });
    const parse = scan.source === "NESSUS_XML" ? parseNessusXml : parseNessusCsv;
    let latest: Date | null = null;

    await parse(file, async (host) => {
      if (host.scannedAt && (!latest || host.scannedAt > latest)) latest = host.scannedAt;
      await ingestHost(db, scan, host, stats);
      if (stats.hosts % 25 === 0) {
        await db.scan.update({ where: { id: scanId }, data: { hostCount: stats.hosts } });
      }
    });

    if (stats.hosts === 0) throw new Error("The file contains no hosts");
    await db.scan.update({
      where: { id: scanId },
      data: {
        status: "COMPLETED",
        finishedAt: new Date(),
        scanDate: latest ?? scan.scanDate,
        hostCount: stats.hosts,
        newCount: stats.created,
        reopenedCount: stats.reopened,
        fixedCount: stats.fixed,
        observedCount: stats.observed,
        unknownHostCount: stats.unknownHosts,
      },
    });
  } catch (error) {
    console.error(`Scan ${scanId} failed`, error);
    await db.scan.update({
      where: { id: scanId },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        hostCount: stats.hosts,
        error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
      },
    });
  } finally {
    await rm(file, { force: true });
  }
}

/** Called once at startup: an import cut off by a restart cannot be resumed. */
export async function failInterruptedScans() {
  await db.scan.updateMany({
    where: { status: { in: ["PENDING", "PROCESSING"] } },
    data: {
      status: "FAILED",
      error: "Interrupted by a restart. Upload the file again.",
      finishedAt: new Date(),
    },
  });
}
