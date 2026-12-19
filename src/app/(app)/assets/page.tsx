import {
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
import { LinkAnchor } from "@/components/links";
import { Pager } from "@/components/Pager";
import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { assetName, formatDate } from "@/lib/labels";

const PAGE_SIZE = 50;

type Params = Record<string, string | string[] | undefined>;

export default async function AssetsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { tenantId } = await requireCtx();
  const params = await searchParams;
  const page = Math.max(1, Number.parseInt(String(params.page ?? "1"), 10) || 1);

  const [total, assets] = await Promise.all([
    db.asset.count({ where: { tenantId } }),
    db.asset.findMany({
      where: { tenantId },
      orderBy: [{ lastSeenAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        businessUnit: { select: { name: true } },
        _count: { select: { findings: { where: { status: "OPEN" } } } },
      },
    }),
  ]);

  return (
    <Stack gap="md">
      <Title order={2}>Assets</Title>
      <Text size="sm" c="dimmed">
        Assets are created from scans. A host is matched to an existing asset by scanner host ID,
        MAC address, FQDN or hostname, and by IP only when none of those disagree.
      </Text>
      <Paper withBorder radius="md">
        <TableScrollContainer minWidth={800}>
          <Table highlightOnHover verticalSpacing="xs">
            <TableThead>
              <TableTr>
                <TableTh>Asset</TableTh>
                <TableTh>IP</TableTh>
                <TableTh>MAC</TableTh>
                <TableTh>Operating system</TableTh>
                <TableTh>Business unit</TableTh>
                <TableTh>First seen</TableTh>
                <TableTh>Last seen</TableTh>
                <TableTh ta="right">Open findings</TableTh>
              </TableTr>
            </TableThead>
            <TableTbody>
              {assets.map((asset) => (
                <TableTr key={asset.id}>
                  <TableTd>
                    <LinkAnchor href={`/findings?asset=${asset.id}`}>
                      {assetName(asset)}
                    </LinkAnchor>
                  </TableTd>
                  <TableTd>{asset.ip ?? ""}</TableTd>
                  <TableTd>{asset.mac ?? ""}</TableTd>
                  <TableTd>{asset.os ?? ""}</TableTd>
                  <TableTd>{asset.businessUnit.name}</TableTd>
                  <TableTd>{formatDate(asset.firstSeenAt)}</TableTd>
                  <TableTd>{formatDate(asset.lastSeenAt)}</TableTd>
                  <TableTd ta="right" fw={600}>
                    {asset._count.findings.toLocaleString()}
                  </TableTd>
                </TableTr>
              ))}
            </TableTbody>
          </Table>
        </TableScrollContainer>
        {assets.length === 0 && (
          <Text c="dimmed" size="sm" p="md">
            No assets yet. Upload a scan to create them.
          </Text>
        )}
      </Paper>
      <Pager page={page} pageSize={PAGE_SIZE} total={total} params={params} basePath="/assets" />
    </Stack>
  );
}
