import { getCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { findingWhere, parseFilters, SORTS } from "@/lib/findings";
import { assetName, SEVERITY_LABEL, STATUS_LABEL } from "@/lib/labels";

export const dynamic = "force-dynamic";

const BATCH = 5000;

const HEADER = [
  "Severity",
  "Status",
  "Title",
  "Asset",
  "IP",
  "Port",
  "Protocol",
  "Plugin ID",
  "CVEs",
  "CVSS",
  "First seen",
  "Last seen",
  "Reopened",
  "Solution",
];

// Quotes every field and neutralises values a spreadsheet would run as a formula.
function cell(value: string | number | null) {
  let text = value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  const ctx = await getCtx();
  if (!ctx) return new Response("Not signed in", { status: 401 });

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const filters = parseFilters(params);
  const where = findingWhere(ctx.tenantId, filters, ctx.sla);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(`${HEADER.map(cell).join(",")}\r\n`));
      // Keyset paging: an offset would rescan every earlier row on each batch.
      let cursor: string | undefined;
      for (;;) {
        const rows = await db.finding.findMany({
          where,
          orderBy: SORTS[filters.sort],
          take: BATCH,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          // Only the exported columns: the long text fields stay in the database.
          select: {
            id: true,
            severity: true,
            status: true,
            title: true,
            port: true,
            protocol: true,
            pluginId: true,
            cves: true,
            cvss: true,
            firstSeenAt: true,
            lastSeenAt: true,
            reopenCount: true,
            solution: true,
            asset: { select: { fqdn: true, hostname: true, ip: true } },
          },
        });
        cursor = rows.at(-1)?.id;
        let chunk = "";
        for (const row of rows) {
          const line = [
            SEVERITY_LABEL[row.severity],
            STATUS_LABEL[row.status],
            row.title,
            assetName(row.asset),
            row.asset.ip,
            row.port || null,
            row.protocol,
            row.pluginId,
            row.cves.join(" "),
            row.cvss,
            row.firstSeenAt.toISOString().slice(0, 10),
            row.lastSeenAt.toISOString().slice(0, 10),
            row.reopenCount,
            row.solution,
          ];
          chunk += `${line.map(cell).join(",")}\r\n`;
        }
        // One chunk per batch: enqueueing every row separately is far slower.
        if (chunk) controller.enqueue(encoder.encode(chunk));
        if (rows.length < BATCH) break;
      }
      controller.close();
    },
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="findings-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
