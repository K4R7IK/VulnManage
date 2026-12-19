import { notFound } from "next/navigation";
import {
  Badge,
  Code,
  Grid,
  GridCol,
  Group,
  NativeSelect,
  Paper,
  Stack,
  Text,
  Textarea,
  Timeline,
  TimelineItem,
  Title,
} from "@mantine/core";
import { updateFindingAction } from "@/app/actions/app";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { LinkAnchor } from "@/components/links";
import { SeverityBadge, SlaBadge, StatusBadge } from "@/components/SeverityBadge";
import { hasRole, requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { slaDaysLeft } from "@/lib/sla";
import {
  assetName,
  daysBetween,
  formatDate,
  formatDateTime,
  STATUSES,
  STATUS_LABEL,
} from "@/lib/labels";

const EVENT_TITLE: Record<string, string> = {
  DETECTED: "First detected",
  FIXED: "Marked fixed by scan",
  REOPENED: "Reopened: seen again after being fixed",
  STATUS_CHANGED: "Status changed",
  SEVERITY_CHANGED: "Severity changed",
  COMMENT: "Comment",
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
        {label}
      </Text>
      <div>{children}</div>
    </div>
  );
}

function Section({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <div>
      <Title order={5} mb={4}>
        {title}
      </Title>
      <Text size="sm" className="pre-wrap">
        {text}
      </Text>
    </div>
  );
}

export default async function FindingPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  // The tenant filter makes another tenant's finding a 404, not a leak.
  const finding = await db.finding.findFirst({
    where: { id, tenantId: ctx.tenantId },
    include: {
      asset: { include: { businessUnit: true } },
      events: { orderBy: { at: "desc" }, include: { user: { select: { name: true } } } },
      _count: { select: { observations: true } },
    },
  });
  if (!finding) notFound();
  const canEdit = hasRole(ctx.user, "ANALYST");

  return (
    <Stack gap="md">
      <LinkAnchor href="/findings" size="sm">
        Back to findings
      </LinkAnchor>
      <Group gap="sm" align="center">
        <SeverityBadge severity={finding.severity} />
        <StatusBadge status={finding.status} />
        {finding.reopenCount > 0 && (
          <Badge variant="outline" color="gray" radius="sm">
            Reopened {finding.reopenCount}x
          </Badge>
        )}
      </Group>
      <Title order={2}>{finding.title}</Title>

      <Grid>
        <GridCol span={{ base: 12, lg: 8 }}>
          <Stack gap="md">
            <Paper withBorder p="md" radius="md">
              <Group gap="xl" align="flex-start">
                <Field label="Asset">
                  <LinkAnchor href={`/findings?asset=${finding.assetId}&status=all`}>
                    {assetName(finding.asset)}
                  </LinkAnchor>
                </Field>
                <Field label="IP">{finding.asset.ip ?? "Unknown"}</Field>
                <Field label="Port">
                  {finding.port ? `${finding.port}/${finding.protocol}` : "None"}
                </Field>
                <Field label="Business unit">{finding.asset.businessUnit.name}</Field>
                <Field label="Plugin ID">{finding.pluginId}</Field>
                <Field label="CVSS">{finding.cvss ?? "None"}</Field>
                <Field label="First seen">{formatDate(finding.firstSeenAt)}</Field>
                <Field label="Last seen">{formatDate(finding.lastSeenAt)}</Field>
                <Field label="Scans seen in">{finding._count.observations}</Field>
                {finding.status === "OPEN" && (
                  <>
                    <Field label="Open for">{daysBetween(finding.openedAt)} days</Field>
                    <Field label={`SLA (${ctx.sla[finding.severity]} days)`}>
                      <SlaBadge daysLeft={slaDaysLeft(ctx.sla, finding.severity, finding.openedAt)} />
                    </Field>
                  </>
                )}
              </Group>
              {finding.cves.length > 0 && (
                <Group gap={6} mt="md">
                  {finding.cves.map((cve) => (
                    <Badge key={cve} variant="default" radius="sm">
                      {cve}
                    </Badge>
                  ))}
                </Group>
              )}
            </Paper>

            <Paper withBorder p="md" radius="md">
              <Stack gap="md">
                <Section title="Synopsis" text={finding.synopsis} />
                <Section title="Description" text={finding.description} />
                <Section title="Solution" text={finding.solution} />
                {finding.pluginOutput && (
                  <div>
                    <Title order={5} mb={4}>
                      Plugin output (latest scan)
                    </Title>
                    <Code block className="pre-wrap">
                      {finding.pluginOutput}
                    </Code>
                  </div>
                )}
                {finding.references.length > 0 && (
                  <div>
                    <Title order={5} mb={4}>
                      References
                    </Title>
                    <Stack gap={2}>
                      {finding.references.map((reference) => (
                        <Text key={reference} size="sm" className="pre-wrap">
                          {reference}
                        </Text>
                      ))}
                    </Stack>
                  </div>
                )}
              </Stack>
            </Paper>
          </Stack>
        </GridCol>

        <GridCol span={{ base: 12, lg: 4 }}>
          <Stack gap="md">
            {canEdit && (
              <Paper withBorder p="md" radius="md">
                <Title order={5} mb="sm">
                  Update
                </Title>
                <ActionForm action={updateFindingAction}>
                  <input type="hidden" name="findingId" value={finding.id} />
                  <NativeSelect
                    name="status"
                    label="Status"
                    defaultValue=""
                    data={[
                      { value: "", label: `Keep ${STATUS_LABEL[finding.status]}` },
                      ...STATUSES.filter((status) => status !== finding.status).map((status) => ({
                        value: status,
                        label: STATUS_LABEL[status],
                      })),
                    ]}
                  />
                  <Textarea
                    name="note"
                    label="Comment"
                    description="Required for risk acceptance and false positives"
                    autosize
                    minRows={2}
                    maxLength={2000}
                  />
                  <SubmitButton>Save</SubmitButton>
                </ActionForm>
              </Paper>
            )}

            <Paper withBorder p="md" radius="md">
              <Title order={5} mb="md">
                History
              </Title>
              <Timeline bulletSize={14} lineWidth={2} active={finding.events.length}>
                {finding.events.map((event) => (
                  <TimelineItem key={event.id} title={EVENT_TITLE[event.type]}>
                    {event.fromStatus && event.toStatus && event.type === "STATUS_CHANGED" && (
                      <Text size="sm">
                        {STATUS_LABEL[event.fromStatus]} to {STATUS_LABEL[event.toStatus]}
                      </Text>
                    )}
                    {event.note && (
                      <Text size="sm" className="pre-wrap">
                        {event.note}
                      </Text>
                    )}
                    <Text size="xs" c="dimmed">
                      {formatDateTime(event.at)}
                      {event.user ? ` by ${event.user.name}` : ""}
                    </Text>
                  </TimelineItem>
                ))}
              </Timeline>
            </Paper>
          </Stack>
        </GridCol>
      </Grid>
    </Stack>
  );
}
