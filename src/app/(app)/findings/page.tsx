import {
  Badge,
  Paper,
  Stack,
  Table,
  TableScrollContainer,
  TableTbody,
  TableTd,
  TableTh,
  TableThead,
  TableTr,
  Text,
  Title,
} from "@mantine/core";
import { FindingFilterBar } from "@/components/FindingFilterBar";
import { LinkAnchor } from "@/components/links";
import { Pager } from "@/components/Pager";
import { SeverityBadge, SlaBadge, StatusBadge } from "@/components/SeverityBadge";
import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { findingWhere, parseFilters, SORTS } from "@/lib/findings";
import { assetName, formatDate } from "@/lib/labels";
import { slaDaysLeft } from "@/lib/sla";

const PAGE_SIZE = 50;

type Params = Record<string, string | string[] | undefined>;

export default async function FindingsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { tenantId, sla } = await requireCtx();
  const params = await searchParams;
  const filters = parseFilters(params);
  const where = findingWhere(tenantId, filters, sla);

  const [total, findings, businessUnits] = await Promise.all([
    db.finding.count({ where }),
    db.finding.findMany({
      where,
      orderBy: SORTS[filters.sort],
      skip: (filters.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        title: true,
        severity: true,
        status: true,
        port: true,
        protocol: true,
        cves: true,
        firstSeenAt: true,
        lastSeenAt: true,
        openedAt: true,
        reopenCount: true,
        asset: { select: { fqdn: true, hostname: true, ip: true } },
      },
    }),
    db.businessUnit.findMany({
      where: { tenantId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const exportQuery = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" && value && key !== "page") exportQuery.set(key, value);
  }

  return (
    <Stack gap="md">
      <Title order={2}>Findings</Title>
      {(filters.overdue || filters.plugin || filters.asset) && (
        <Text size="sm" c="dimmed">
          Showing{filters.overdue ? " findings past their SLA" : " findings"}
          {filters.plugin ? ` for plugin ${filters.plugin}` : ""}
          {filters.asset ? " on one asset" : ""}.{" "}
          <LinkAnchor href="/findings" size="sm">
            Clear
          </LinkAnchor>
        </Text>
      )}
      <FindingFilterBar
        businessUnits={businessUnits}
        current={filters}
        overdue={filters.overdue}
        exportHref={`/api/findings/export?${exportQuery}`}
      />
      <Paper withBorder radius="md">
        <TableScrollContainer minWidth={900}>
          <Table highlightOnHover verticalSpacing="xs">
            <TableThead>
              <TableTr>
                <TableTh>Severity</TableTh>
                <TableTh>Finding</TableTh>
                <TableTh>Asset</TableTh>
                <TableTh>Port</TableTh>
                <TableTh>Status</TableTh>
                <TableTh>First seen</TableTh>
                <TableTh>Last seen</TableTh>
                <TableTh>SLA</TableTh>
              </TableTr>
            </TableThead>
            <TableTbody>
              {findings.map((finding) => (
                <TableTr key={finding.id}>
                  <TableTd>
                    <SeverityBadge severity={finding.severity} />
                  </TableTd>
                  <TableTd maw={420}>
                    <LinkAnchor href={`/findings/${finding.id}`} lineClamp={1}>
                      {finding.title}
                    </LinkAnchor>
                    {finding.cves.length > 0 && (
                      <Text size="xs" c="dimmed" lineClamp={1}>
                        {finding.cves.slice(0, 3).join(", ")}
                        {finding.cves.length > 3 ? ` and ${finding.cves.length - 3} more` : ""}
                      </Text>
                    )}
                  </TableTd>
                  <TableTd>
                    {assetName(finding.asset)}
                    {finding.asset.ip && finding.asset.ip !== assetName(finding.asset) && (
                      <Text size="xs" c="dimmed">
                        {finding.asset.ip}
                      </Text>
                    )}
                  </TableTd>
                  <TableTd>{finding.port ? `${finding.port}/${finding.protocol}` : ""}</TableTd>
                  <TableTd>
                    <StatusBadge status={finding.status} />
                    {finding.reopenCount > 0 && (
                      <Badge variant="outline" color="gray" radius="sm" ml={6}>
                        Reopened {finding.reopenCount}x
                      </Badge>
                    )}
                  </TableTd>
                  <TableTd>{formatDate(finding.firstSeenAt)}</TableTd>
                  <TableTd>{formatDate(finding.lastSeenAt)}</TableTd>
                  <TableTd>
                    {finding.status === "OPEN" && (
                      <SlaBadge daysLeft={slaDaysLeft(sla, finding.severity, finding.openedAt)} />
                    )}
                  </TableTd>
                </TableTr>
              ))}
            </TableTbody>
          </Table>
        </TableScrollContainer>
        {findings.length === 0 && (
          <Text c="dimmed" size="sm" p="md">
            No findings match these filters.
          </Text>
        )}
      </Paper>
      <Pager page={filters.page} pageSize={PAGE_SIZE} total={total} params={params} basePath="/findings" />
    </Stack>
  );
}
