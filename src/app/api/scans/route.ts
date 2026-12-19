import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCtx, hasRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { detectSource, enqueueScan, UPLOAD_DIR, uploadPath } from "@/lib/import/runner";

export const dynamic = "force-dynamic";

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

const query = z.object({
  name: z.string().trim().min(1).max(120),
  fileName: z.string().trim().min(1).max(255),
  businessUnitId: z.string().min(1),
  scanDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function POST(request: Request) {
  const ctx = await getCtx();
  if (!ctx) return error("Not signed in", 401);
  if (!hasRole(ctx.user, "ANALYST")) return error("Your role cannot upload scans", 403);

  // The session cookie is SameSite=Lax; this also rejects cross-site form posts.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return error("Cross-site request refused", 403);
  }

  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success || !request.body) return error("Missing file or scan details", 400);
  const input = parsed.data;

  const unit = await db.businessUnit.findFirst({
    where: { id: input.businessUnitId, tenantId: ctx.tenantId },
  });
  if (!unit) return error("Unknown business unit", 400);

  const maxBytes = Number(process.env.MAX_UPLOAD_MB ?? 500) * 1024 * 1024;
  const scanId = randomUUID();
  const file = uploadPath(scanId);
  const hash = createHash("sha256");
  let size = 0;

  try {
    await mkdir(UPLOAD_DIR, { recursive: true });
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.length;
        if (size > maxBytes) return callback(new Error("too-large"));
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(request.body as Parameters<typeof Readable.fromWeb>[0]),
      meter,
      createWriteStream(file, { mode: 0o600 }),
    );
    if (size === 0) throw new Error("empty");

    const fileHash = hash.digest("hex");
    const duplicate = await db.scan.findUnique({
      where: { tenantId_fileHash: { tenantId: ctx.tenantId, fileHash } },
    });
    if (duplicate && duplicate.status !== "FAILED") {
      await rm(file, { force: true });
      return error(`This file was already imported as "${duplicate.name}"`, 409);
    }
    if (duplicate) await db.scan.delete({ where: { id: duplicate.id } });

    await db.scan.create({
      data: {
        id: scanId,
        tenantId: ctx.tenantId,
        businessUnitId: unit.id,
        name: input.name,
        fileName: input.fileName,
        fileHash,
        source: await detectSource(file),
        scanDate: new Date(`${input.scanDate}T00:00:00Z`),
        uploadedById: ctx.user.id,
      },
    });
    enqueueScan(scanId);
    return NextResponse.json({ id: scanId }, { status: 202 });
  } catch (cause) {
    await rm(file, { force: true });
    const reason = cause instanceof Error ? cause.message : "";
    if (reason === "too-large") return error("The file is larger than the upload limit", 413);
    if (reason === "empty") return error("The file is empty", 400);
    console.error("Upload failed", cause);
    return error("Upload failed", 500);
  }
}
