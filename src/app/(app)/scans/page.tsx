import {
  Alert,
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
import { deleteScanAction } from "@/app/actions/app";
import { AutoRefresh } from "@/components/AutoRefresh";
import { ScanUpload } from "@/components/ScanUpload";
import { hasRole, requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/labels";

const STATUS: Record<string, { label: string; color: string }> = {
  PENDING: { label: "Queued", color: "gray" },
  PROCESSING: { label: "Importing", color: "blue" },
  COMPLETED: { label: "Completed", color: "green" },
  FAILED: { label: "Failed", color: "red" },
};

export default async function ScansPage() {
  const ctx = await requireCtx();
  const [scans, businessUnits] = await Promise.all([
    db.scan.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { businessUnit: { select: { name: true } } },
    }),
    db.businessUnit.findMany({
      where: { tenantId: ctx.tenantId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const running = scans.some((scan) => scan.status === "PENDING" || scan.status === "PROCESSING");
  const canUpload = hasRole(ctx.user, "ANALYST");
  const canDelete = hasRole(ctx.user, "TENANT_ADMIN");

  return (
    <Stack gap="md">
      <AutoRefresh active={running} />
      <Title order={2}>Scans</Title>

      {canUpload ? (
        <Paper withBorder p="md" radius="md">
          <ScanUpload
            businessUnits={businessUnits}
            maxUploadMb={Number(process.env.MAX_UPLOAD_MB ?? 500)}
          />
          <Text size="xs" c="dimmed" mt="sm">
            A finding is marked fixed only when a later scan covers its asset and no longer reports
            it. Hosts missing from a scan are left untouched.
          </Text>
        </Paper>
      ) : (
        <Alert color="gray">Your role can view scans but not upload them.</Alert>
      )}

      <Paper withBorder radius="md">
        <TableScrollContainer minWidth={900}>
          <Table verticalSpacing="xs">
            <TableThead>
              <TableTr>
                <TableTh>Scan</TableTh>
                <TableTh>Business unit</TableTh>
                <TableTh>Scan date</TableTh>
                <TableTh>Status</TableTh>
                <TableTh ta="right">Hosts</TableTh>
                <TableTh ta="right">Not in inventory</TableTh>
                <TableTh ta="right">New</TableTh>
                <TableTh ta="right">Fixed</TableTh>
                <TableTh ta="right">Reopened</TableTh>
                <TableTh>Uploaded</TableTh>
                <TableTh />
              </TableTr>
            </TableThead>
            <TableTbody>
              {scans.map((scan) => (
                <TableTr key={scan.id}>
                  <TableTd>
                    {scan.name}
                    <Text size="xs" c="dimmed">
                      {scan.source === "NESSUS_XML" ? "Nessus XML" : "Nessus CSV"}
                    </Text>
                    {scan.error && (
                      <Text size="xs" c="red">
                        {scan.error}
                      </Text>
                    )}
                  </TableTd>
                  <TableTd>{scan.businessUnit.name}</TableTd>
                  <TableTd>{formatDate(scan.scanDate)}</TableTd>
                  <TableTd>
                    <Badge variant="light" color={STATUS[scan.status].color} radius="sm">
                      {STATUS[scan.status].label}
                    </Badge>
                  </TableTd>
                  <TableTd ta="right">{scan.hostCount.toLocaleString()}</TableTd>
                  <TableTd ta="right">{scan.unknownHostCount.toLocaleString()}</TableTd>
                  <TableTd ta="right">{scan.newCount.toLocaleString()}</TableTd>
                  <TableTd ta="right">{scan.fixedCount.toLocaleString()}</TableTd>
                  <TableTd ta="right">{scan.reopenedCount.toLocaleString()}</TableTd>
                  <TableTd>{formatDateTime(scan.createdAt)}</TableTd>
                  <TableTd>
                    {canDelete && scan.status === "FAILED" && (
                      <form action={deleteScanAction}>
                        <input type="hidden" name="scanId" value={scan.id} />
                        <Button type="submit" size="compact-xs" variant="default">
                          Remove
                        </Button>
                      </form>
                    )}
                  </TableTd>
                </TableTr>
              ))}
            </TableTbody>
          </Table>
        </TableScrollContainer>
        {scans.length === 0 && (
          <Text c="dimmed" size="sm" p="md">
            No scans uploaded yet.
          </Text>
        )}
      </Paper>
    </Stack>
  );
}
