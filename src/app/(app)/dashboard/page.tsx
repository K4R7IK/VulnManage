import {
  Alert,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Table,
  TableTbody,
  TableTd,
  TableTh,
  TableThead,
  TableTr,
  Text,
  Title,
} from "@mantine/core";
import { CoverageTiles } from "@/components/CoverageTiles";
import { LinkAnchor, LinkButton, LinkPaper } from "@/components/links";
import { ScanActivityChart } from "@/components/ScanActivityChart";
import { assetCoverage } from "@/lib/assets";
import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  assetName,
  formatDate,
  SEVERITIES,
  SEVERITY_COLOR,
  SEVERITY_LABEL,
} from "@/lib/labels";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <Paper withBorder p="md" radius="md">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text fz={28} fw={700} lh={1.2}>
        {value.toLocaleString()}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </Paper>
  );
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const { tenantId, tenantName } = await requireCtx();
  const { denied } = await searchParams;
  const open = { tenantId, status: "OPEN" as const };

  const [coverage, bySeverity, assets, fixed30, new30, reopened, ageing, topAssets, scans] =
    await Promise.all([
      assetCoverage(tenantId),
      db.finding.groupBy({ by: ["severity"], where: open, _count: true }),
      db.asset.count({ where: { tenantId } }),
      db.finding.count({ where: { tenantId, status: "FIXED", fixedAt: { gte: daysAgo(30) } } }),
      db.finding.count({ where: { tenantId, firstSeenAt: { gte: daysAgo(30) } } }),
      db.finding.count({ where: { ...open, reopenCount: { gt: 0 } } }),
      Promise.all([
        db.finding.count({ where: { ...open, firstSeenAt: { gte: daysAgo(30) } } }),
        db.finding.count({ where: { ...open, firstSeenAt: { lt: daysAgo(30), gte: daysAgo(90) } } }),
        db.finding.count({ where: { ...open, firstSeenAt: { lt: daysAgo(90), gte: daysAgo(180) } } }),
        db.finding.count({ where: { ...open, firstSeenAt: { lt: daysAgo(180) } } }),
      ]),
      db.finding.groupBy({
        by: ["assetId"],
        where: open,
        _count: true,
        orderBy: { _count: { assetId: "desc" } },
        take: 10,
      }),
      db.scan.findMany({
        where: { tenantId, status: "COMPLETED" },
        orderBy: { scanDate: "desc" },
        take: 8,
      }),
    ]);

  const counts = Object.fromEntries(bySeverity.map((row) => [row.severity, row._count]));
  const openTotal = bySeverity.reduce((sum, row) => sum + row._count, 0);
  const assetRows = await db.asset.findMany({
    where: { id: { in: topAssets.map((row) => row.assetId) } },
    select: { id: true, fqdn: true, hostname: true, ip: true, os: true },
  });
  const assetById = new Map(assetRows.map((asset) => [asset.id, asset]));
  const activity = scans
    .slice()
    .reverse()
    .map((scan) => ({
      scan: formatDate(scan.scanDate),
      New: scan.newCount,
      Fixed: scan.fixedCount,
      Reopened: scan.reopenedCount,
    }));
  const ageLabels = ["0 to 30 days", "31 to 90 days", "91 to 180 days", "Over 180 days"];

  return (
    <Stack gap="lg">
      {denied && <Alert color="yellow">Your role does not allow that action.</Alert>}
      <Group justify="space-between">
        <Title order={2}>{tenantName}</Title>
        <LinkButton href="/scans" variant="light">
          Upload a scan
        </LinkButton>
      </Group>

      {scans.length === 0 && (
        <Alert title="No scans yet">
          Upload a Nessus export on the Scans page to start tracking findings.
        </Alert>
      )}

      <div>
        <Title order={4} mb="xs">
          Open findings by severity
        </Title>
        <SimpleGrid cols={{ base: 2, md: 4 }}>
          {SEVERITIES.map((severity) => (
            <LinkPaper
              key={severity}
              href={`/findings?severity=${severity}`}
              withBorder
              p="md"
              radius="md"
              style={{ borderLeft: `6px solid ${SEVERITY_COLOR[severity]}` }}
            >
              <Text size="sm" c="dimmed">
                {SEVERITY_LABEL[severity]}
              </Text>
              <Text fz={32} fw={700} lh={1.2} c="var(--mantine-color-text)">
                {(counts[severity] ?? 0).toLocaleString()}
              </Text>
            </LinkPaper>
          ))}
        </SimpleGrid>
      </div>

      <SimpleGrid cols={{ base: 2, md: 5 }}>
        <Stat label="Open findings" value={openTotal} />
        <Stat label="Assets" value={assets} />
        <Stat label="First seen" value={new30} hint="last 30 days" />
        <Stat label="Fixed" value={fixed30} hint="last 30 days" />
        <Stat label="Open after a reopen" value={reopened} hint="came back after a fix" />
      </SimpleGrid>

      <div>
        <Title order={4} mb="xs">
          Asset coverage
        </Title>
        <CoverageTiles coverage={coverage} />
      </div>

      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <Paper withBorder p="md" radius="md">
          <Title order={4}>Change per scan</Title>
          <Text size="sm" c="dimmed" mb="md">
            Findings that were new, fixed or reopened in each of the last {activity.length} scans
          </Text>
          {activity.length ? (
            <ScanActivityChart data={activity} />
          ) : (
            <Text c="dimmed" size="sm">
              Appears after the first completed scan.
            </Text>
          )}
        </Paper>

        <Paper withBorder p="md" radius="md">
          <Title order={4}>Age of open findings</Title>
          <Text size="sm" c="dimmed" mb="md">
            Counted from the day each finding was first seen
          </Text>
          <Table>
            <TableTbody>
              {ageLabels.map((label, index) => (
                <TableTr key={label}>
                  <TableTd>{label}</TableTd>
                  <TableTd ta="right" fw={600}>
                    {ageing[index].toLocaleString()}
                  </TableTd>
                </TableTr>
              ))}
            </TableTbody>
          </Table>
        </Paper>
      </SimpleGrid>

      <Paper withBorder p="md" radius="md">
        <Title order={4} mb="sm">
          Assets with the most open findings
        </Title>
        <Table>
          <TableThead>
            <TableTr>
              <TableTh>Asset</TableTh>
              <TableTh>IP</TableTh>
              <TableTh>Operating system</TableTh>
              <TableTh ta="right">Open</TableTh>
            </TableTr>
          </TableThead>
          <TableTbody>
            {topAssets.map((row) => {
              const asset = assetById.get(row.assetId);
              if (!asset) return null;
              return (
                <TableTr key={row.assetId}>
                  <TableTd>
                    <LinkAnchor href={`/findings?asset=${asset.id}`}>
                      {assetName(asset)}
                    </LinkAnchor>
                  </TableTd>
                  <TableTd>{asset.ip ?? ""}</TableTd>
                  <TableTd>{asset.os ?? ""}</TableTd>
                  <TableTd ta="right" fw={600}>
                    {row._count.toLocaleString()}
                  </TableTd>
                </TableTr>
              );
            })}
          </TableTbody>
        </Table>
        {topAssets.length === 0 && (
          <Text c="dimmed" size="sm" mt="sm">
            No open findings.
          </Text>
        )}
      </Paper>
    </Stack>
  );
}
