import type { ReactNode } from "react";
import {
  Alert,
  Badge,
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
import { BusinessUnitSelect } from "@/components/BusinessUnitSelect";
import { CoverageTiles } from "@/components/CoverageTiles";
import { LinkAnchor, LinkButton, LinkPaper } from "@/components/links";
import { OpenTrendChart } from "@/components/OpenTrendChart";
import { ScanActivityChart } from "@/components/ScanActivityChart";
import { SeverityBadge } from "@/components/SeverityBadge";
import { assetCoverage } from "@/lib/assets";
import { requireCtx } from "@/lib/auth";
import {
  headlineCounts,
  meanTimeToFix,
  openTrend,
  recentScans,
  severityAndSla,
  topAssets,
  topVulnerabilities,
} from "@/lib/dashboard";
import { db } from "@/lib/db";
import {
  assetName,
  formatDate,
  SEVERITIES,
  SEVERITY_COLOR,
  SEVERITY_LABEL,
} from "@/lib/labels";

function Stat({ label, value, hint, href }: { label: string; value: string; hint?: string; href?: string }) {
  const body = (
    <>
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text fz={28} fw={700} lh={1.2} c="var(--mantine-color-text)">
        {value}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </>
  );
  return href ? (
    <LinkPaper href={href} withBorder p="md" radius="md">
      {body}
    </LinkPaper>
  ) : (
    <Paper withBorder p="md" radius="md">
      {body}
    </Paper>
  );
}

function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Paper withBorder p="md" radius="md">
      <Title order={4}>{title}</Title>
      {hint && (
        <Text size="sm" c="dimmed">
          {hint}
        </Text>
      )}
      <div style={{ marginTop: 12 }}>{children}</div>
    </Paper>
  );
}

const Empty = ({ children }: { children: ReactNode }) => (
  <Text c="dimmed" size="sm">
    {children}
  </Text>
);

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string; bu?: string }>;
}) {
  const { tenantId, tenantName, sla } = await requireCtx();
  const params = await searchParams;
  const businessUnits = await db.businessUnit.findMany({
    where: { tenantId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  // Ignore a business unit that is not in this tenant.
  const bu = businessUnits.some((unit) => unit.id === params.bu) ? (params.bu ?? "") : "";
  const scope = { tenantId, bu };
  const buQuery = bu ? `&bu=${bu}` : "";

  const [severity, headline, mttr, trend, vulnerabilities, assets, scans, coverage] =
    await Promise.all([
      severityAndSla(scope, sla),
      headlineCounts(scope),
      meanTimeToFix(scope),
      openTrend(scope),
      topVulnerabilities(scope),
      topAssets(scope),
      recentScans(scope),
      assetCoverage(tenantId, bu),
    ]);

  const openTotal = SEVERITIES.reduce((sum, key) => sum + severity.open[key], 0);
  const overdueTotal = SEVERITIES.reduce((sum, key) => sum + severity.overdue[key], 0);
  const withinSla = openTotal ? Math.round(((openTotal - overdueTotal) / openTotal) * 100) : 100;
  const activity = scans
    .slice()
    .reverse()
    .map((scan) => ({
      scan: formatDate(scan.scanDate),
      New: scan.newCount,
      Fixed: scan.fixedCount,
      Reopened: scan.reopenedCount,
    }));
  const hasTrend = trend.some((point) => point["All open"] > 0);

  return (
    <Stack gap="lg">
      {params.denied && <Alert color="yellow">Your role does not allow that action.</Alert>}
      <Group justify="space-between">
        <Title order={2}>{tenantName}</Title>
        <Group gap="sm">
          <BusinessUnitSelect businessUnits={businessUnits} value={bu} />
          <LinkButton href="/scans" variant="light">
            Upload a scan
          </LinkButton>
        </Group>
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
          {SEVERITIES.map((key) => (
            <LinkPaper
              key={key}
              href={`/findings?severity=${key}${buQuery}`}
              withBorder
              p="md"
              radius="md"
              style={{ borderLeft: `6px solid ${SEVERITY_COLOR[key]}` }}
            >
              <Text size="sm" c="dimmed">
                {SEVERITY_LABEL[key]}
              </Text>
              <Text fz={32} fw={700} lh={1.2} c="var(--mantine-color-text)">
                {severity.open[key].toLocaleString()}
              </Text>
              <Text size="xs" c="dimmed">
                {severity.overdue[key]
                  ? `${severity.overdue[key].toLocaleString()} past the ${sla[key]} day SLA`
                  : `All within the ${sla[key]} day SLA`}
              </Text>
            </LinkPaper>
          ))}
        </SimpleGrid>
      </div>

      <SimpleGrid cols={{ base: 2, md: 3, lg: 6 }}>
        <Stat label="Open findings" value={openTotal.toLocaleString()} href={`/findings?${buQuery.slice(1)}`} />
        <Stat
          label="Past SLA"
          value={overdueTotal.toLocaleString()}
          hint={`${withinSla}% of open findings are within SLA`}
          href={`/findings?sla=overdue${buQuery}`}
        />
        <Stat label="First seen" value={headline.new30.toLocaleString()} hint="last 30 days" />
        <Stat label="Fixed" value={headline.fixed30.toLocaleString()} hint="last 30 days" />
        <Stat
          label="Reopened"
          value={headline.reopened.toLocaleString()}
          hint="open again after a fix"
        />
        <Stat
          label="Risk accepted"
          value={headline.accepted.toLocaleString()}
          href={`/findings?status=RISK_ACCEPTED${buQuery}`}
        />
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <Panel title="Open findings over time" hint="Count at the end of each month, last 12 months">
          {hasTrend ? (
            <OpenTrendChart data={trend} />
          ) : (
            <Empty>Appears once findings have been open during the last 12 months.</Empty>
          )}
        </Panel>

        <Panel
          title="Change per scan"
          hint={`New, fixed and reopened findings in the last ${activity.length} scans`}
        >
          {activity.length ? (
            <ScanActivityChart data={activity} />
          ) : (
            <Empty>Appears after the first completed scan.</Empty>
          )}
        </Panel>
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <Panel title="SLA by severity" hint="Open findings against the fix deadline for each severity">
          <Table>
            <TableThead>
              <TableTr>
                <TableTh>Severity</TableTh>
                <TableTh ta="right">SLA (days)</TableTh>
                <TableTh ta="right">Open</TableTh>
                <TableTh ta="right">Past SLA</TableTh>
                <TableTh ta="right">Within SLA</TableTh>
              </TableTr>
            </TableThead>
            <TableTbody>
              {SEVERITIES.map((key) => {
                const open = severity.open[key];
                const overdue = severity.overdue[key];
                return (
                  <TableTr key={key}>
                    <TableTd>
                      <SeverityBadge severity={key} />
                    </TableTd>
                    <TableTd ta="right">{sla[key]}</TableTd>
                    <TableTd ta="right">{open.toLocaleString()}</TableTd>
                    <TableTd ta="right" fw={overdue ? 700 : 400}>
                      {overdue ? (
                        <LinkAnchor href={`/findings?sla=overdue&severity=${key}${buQuery}`}>
                          {overdue.toLocaleString()}
                        </LinkAnchor>
                      ) : (
                        "0"
                      )}
                    </TableTd>
                    <TableTd ta="right">
                      {open ? `${Math.round(((open - overdue) / open) * 100)}%` : "None open"}
                    </TableTd>
                  </TableTr>
                );
              })}
            </TableTbody>
          </Table>
        </Panel>

        <Panel
          title="Average time to fix"
          hint="Findings fixed in the last 90 days, from opened to fixed"
        >
          <Table>
            <TableThead>
              <TableTr>
                <TableTh>Severity</TableTh>
                <TableTh ta="right">Fixed</TableTh>
                <TableTh ta="right">Average days</TableTh>
                <TableTh ta="right">SLA (days)</TableTh>
              </TableTr>
            </TableThead>
            <TableTbody>
              {SEVERITIES.map((key) => {
                const row = mttr[key];
                return (
                  <TableTr key={key}>
                    <TableTd>
                      <SeverityBadge severity={key} />
                    </TableTd>
                    <TableTd ta="right">{(row?.fixed ?? 0).toLocaleString()}</TableTd>
                    <TableTd ta="right" fw={row && row.days > sla[key] ? 700 : 400}>
                      {row ? Math.round(row.days).toLocaleString() : "No fixes"}
                    </TableTd>
                    <TableTd ta="right">{sla[key]}</TableTd>
                  </TableTr>
                );
              })}
            </TableTbody>
          </Table>
        </Panel>
      </SimpleGrid>

      <div>
        <Title order={4} mb="xs">
          Asset coverage
        </Title>
        <CoverageTiles coverage={coverage} bu={bu} />
      </div>

      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <Panel title="Most widespread vulnerabilities" hint="Open findings, by number of assets affected">
          <Table>
            <TableThead>
              <TableTr>
                <TableTh>Severity</TableTh>
                <TableTh>Vulnerability</TableTh>
                <TableTh ta="right">Assets</TableTh>
              </TableTr>
            </TableThead>
            <TableTbody>
              {vulnerabilities.map((row) => (
                <TableTr key={`${row.pluginId}-${row.severity}-${row.title}`}>
                  <TableTd>
                    <SeverityBadge severity={row.severity} />
                  </TableTd>
                  <TableTd maw={360}>
                    <LinkAnchor href={`/findings?plugin=${row.pluginId}${buQuery}`} lineClamp={1}>
                      {row.title}
                    </LinkAnchor>
                  </TableTd>
                  <TableTd ta="right" fw={600}>
                    {row.assets.toLocaleString()}
                  </TableTd>
                </TableTr>
              ))}
            </TableTbody>
          </Table>
          {vulnerabilities.length === 0 && <Empty>No open findings.</Empty>}
        </Panel>

        <Panel title="Assets with the most open findings">
          <Table>
            <TableThead>
              <TableTr>
                <TableTh>Asset</TableTh>
                <TableTh>Owner</TableTh>
                <TableTh>Inventory</TableTh>
                <TableTh ta="right">Open</TableTh>
              </TableTr>
            </TableThead>
            <TableTbody>
              {assets.map((asset) => (
                <TableTr key={asset.id}>
                  <TableTd>
                    <LinkAnchor href={`/findings?asset=${asset.id}`}>{assetName(asset)}</LinkAnchor>
                    {asset.ip && asset.ip !== assetName(asset) && (
                      <Text size="xs" c="dimmed">
                        {asset.ip}
                      </Text>
                    )}
                  </TableTd>
                  <TableTd>{asset.owner ?? ""}</TableTd>
                  <TableTd>
                    <Badge variant="light" color={asset.inInventory ? "green" : "orange"} radius="sm">
                      {asset.inInventory ? "Listed" : "Not listed"}
                    </Badge>
                  </TableTd>
                  <TableTd ta="right" fw={600}>
                    {asset.open.toLocaleString()}
                  </TableTd>
                </TableTr>
              ))}
            </TableTbody>
          </Table>
          {assets.length === 0 && <Empty>No open findings.</Empty>}
        </Panel>
      </SimpleGrid>
    </Stack>
  );
}
