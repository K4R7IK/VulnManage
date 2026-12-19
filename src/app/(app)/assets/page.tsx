import {
  Badge,
  Button,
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
import { setInventoryAction } from "@/app/actions/app";
import { AssetFilterBar } from "@/components/AssetFilterBar";
import { CoverageTiles } from "@/components/CoverageTiles";
import { InventoryUpload } from "@/components/InventoryUpload";
import { LinkAnchor } from "@/components/links";
import { Pager } from "@/components/Pager";
import {
  ASSET_VIEW_LABEL,
  ASSET_VIEWS,
  assetCoverage,
  assetViewWhere,
  type AssetView,
} from "@/lib/assets";
import { hasRole, requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { assetName, formatDate, SEVERITY_COLOR, SEVERITY_LABEL } from "@/lib/labels";

const PAGE_SIZE = 50;

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

export default async function AssetsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const ctx = await requireCtx();
  const { tenantId } = ctx;
  const params = await searchParams;
  const page = Math.max(1, Number.parseInt(one(params.page), 10) || 1);
  const view = (ASSET_VIEWS as readonly string[]).includes(one(params.view))
    ? (one(params.view) as AssetView)
    : "all";
  const q = one(params.q).trim().slice(0, 200);
  const bu = one(params.bu);
  const canEdit = hasRole(ctx.user, "ANALYST");

  const where = assetViewWhere(tenantId, view);
  if (bu) where.businessUnitId = bu;
  if (q) {
    const contains = { contains: q, mode: "insensitive" as const };
    where.OR = [
      { hostname: contains },
      { fqdn: contains },
      { ip: contains },
      { mac: contains },
      { owner: contains },
    ];
  }

  const [total, assets, coverage, businessUnits] = await Promise.all([
    db.asset.count({ where }),
    db.asset.findMany({
      where,
      orderBy: [{ lastSeenAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        businessUnit: { select: { name: true } },
        _count: { select: { findings: { where: { status: "OPEN" } } } },
      },
    }),
    assetCoverage(tenantId),
    db.businessUnit.findMany({
      where: { tenantId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <Stack gap="md">
      <Title order={2}>Assets</Title>
      <CoverageTiles coverage={coverage} />

      {canEdit && (
        <Paper withBorder p="md" radius="md">
          <Title order={4} mb="sm">
            Upload asset inventory
          </Title>
          <InventoryUpload businessUnits={businessUnits} />
        </Paper>
      )}

      <AssetFilterBar
        views={ASSET_VIEWS.map((value) => ({ value, label: ASSET_VIEW_LABEL[value] }))}
        businessUnits={businessUnits}
        current={{ view, q, bu }}
      />

      <Paper withBorder radius="md">
        <TableScrollContainer minWidth={1000}>
          <Table highlightOnHover verticalSpacing="xs">
            <TableThead>
              <TableTr>
                <TableTh>Asset</TableTh>
                <TableTh>IP</TableTh>
                <TableTh>Inventory</TableTh>
                <TableTh>Owner</TableTh>
                <TableTh>Criticality</TableTh>
                <TableTh>Business unit</TableTh>
                <TableTh>Last scanned</TableTh>
                <TableTh ta="right">Open findings</TableTh>
                {canEdit && <TableTh />}
              </TableTr>
            </TableThead>
            <TableTbody>
              {assets.map((asset) => (
                <TableTr key={asset.id}>
                  <TableTd>
                    <LinkAnchor href={`/findings?asset=${asset.id}`}>{assetName(asset)}</LinkAnchor>
                    {(asset.os || asset.environment) && (
                      <Text size="xs" c="dimmed" lineClamp={1}>
                        {[asset.environment, asset.os].filter(Boolean).join(", ")}
                      </Text>
                    )}
                  </TableTd>
                  <TableTd>
                    {asset.ip ?? ""}
                    {asset.mac && (
                      <Text size="xs" c="dimmed">
                        {asset.mac}
                      </Text>
                    )}
                  </TableTd>
                  <TableTd>
                    <Badge variant="light" color={asset.inInventory ? "green" : "orange"} radius="sm">
                      {asset.inInventory ? "Listed" : "Not listed"}
                    </Badge>
                  </TableTd>
                  <TableTd>{asset.owner ?? ""}</TableTd>
                  <TableTd>
                    {asset.criticality && (
                      <Badge
                        variant="filled"
                        color={SEVERITY_COLOR[asset.criticality]}
                        autoContrast
                        radius="sm"
                      >
                        {SEVERITY_LABEL[asset.criticality]}
                      </Badge>
                    )}
                  </TableTd>
                  <TableTd>{asset.businessUnit.name}</TableTd>
                  <TableTd>{asset.lastSeenAt ? formatDate(asset.lastSeenAt) : "Never"}</TableTd>
                  <TableTd ta="right" fw={600}>
                    {asset._count.findings.toLocaleString()}
                  </TableTd>
                  {canEdit && (
                    <TableTd>
                      <form action={setInventoryAction}>
                        <input type="hidden" name="assetId" value={asset.id} />
                        <input type="hidden" name="inInventory" value={String(!asset.inInventory)} />
                        <Button type="submit" size="compact-xs" variant="default">
                          {asset.inInventory ? "Remove from inventory" : "Add to inventory"}
                        </Button>
                      </form>
                    </TableTd>
                  )}
                </TableTr>
              ))}
            </TableTbody>
          </Table>
        </TableScrollContainer>
        {assets.length === 0 && (
          <Text c="dimmed" size="sm" p="md">
            No assets in this view.
          </Text>
        )}
      </Paper>
      <Pager page={page} pageSize={PAGE_SIZE} total={total} params={params} basePath="/assets" />
    </Stack>
  );
}
