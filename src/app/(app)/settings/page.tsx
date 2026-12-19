import {
  Alert,
  Badge,
  Button,
  Group,
  NativeSelect,
  NumberInput,
  Paper,
  Stack,
  Table,
  TableTbody,
  TableTd,
  TableTh,
  TableThead,
  TableTr,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  createBusinessUnitAction,
  createInviteAction,
  createTenantAction,
  setUserActiveAction,
  updateSlaAction,
} from "@/app/actions/app";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { hasRole, requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate, ROLE_LABEL, ROLES, SEVERITIES, SEVERITY_LABEL } from "@/lib/labels";

export default async function SettingsPage() {
  const ctx = await requireCtx();
  if (!hasRole(ctx.user, "TENANT_ADMIN")) {
    return (
      <Stack gap="md">
        <Title order={2}>Settings</Title>
        <Alert color="gray">Only tenant administrators can change settings.</Alert>
      </Stack>
    );
  }

  const [users, invites, businessUnits] = await Promise.all([
    db.user.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { name: "asc" } }),
    db.invite.findMany({
      where: { tenantId: ctx.tenantId, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    }),
    db.businessUnit.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { name: "asc" },
      include: { _count: { select: { assets: true } } },
    }),
  ]);

  return (
    <Stack gap="lg">
      <Title order={2}>Settings for {ctx.tenantName}</Title>

      <Paper withBorder p="md" radius="md">
        <Title order={4} mb="sm">
          Users
        </Title>
        <Table verticalSpacing="xs" mb="md">
          <TableThead>
            <TableTr>
              <TableTh>Name</TableTh>
              <TableTh>Email</TableTh>
              <TableTh>Role</TableTh>
              <TableTh>Last sign-in</TableTh>
              <TableTh>State</TableTh>
              <TableTh />
            </TableTr>
          </TableThead>
          <TableTbody>
            {users.map((user) => (
              <TableTr key={user.id}>
                <TableTd>{user.name}</TableTd>
                <TableTd>{user.email}</TableTd>
                <TableTd>{ROLE_LABEL[user.role]}</TableTd>
                <TableTd>{user.lastLoginAt ? formatDate(user.lastLoginAt) : "Never"}</TableTd>
                <TableTd>
                  <Badge variant="light" color={user.isActive ? "green" : "gray"} radius="sm">
                    {user.isActive ? "Active" : "Disabled"}
                  </Badge>
                </TableTd>
                <TableTd>
                  {user.id !== ctx.user.id && (
                    <form action={setUserActiveAction}>
                      <input type="hidden" name="userId" value={user.id} />
                      <input type="hidden" name="isActive" value={String(!user.isActive)} />
                      <Button type="submit" size="compact-xs" variant="default">
                        {user.isActive ? "Disable" : "Enable"}
                      </Button>
                    </form>
                  )}
                </TableTd>
              </TableTr>
            ))}
          </TableTbody>
        </Table>
        {users.length === 0 && (
          <Text size="sm" c="dimmed" mb="md">
            This tenant has no users of its own yet.
          </Text>
        )}

        <Title order={5} mb="xs">
          Invite a user
        </Title>
        <ActionForm action={createInviteAction}>
          <Group align="flex-end" gap="sm">
            <TextInput name="email" type="email" label="Email" required w={280} />
            <NativeSelect
              name="role"
              label="Role"
              defaultValue="ANALYST"
              data={ROLES.map((role) => ({ value: role, label: ROLE_LABEL[role] }))}
            />
            <SubmitButton>Create invite link</SubmitButton>
          </Group>
        </ActionForm>
        {invites.length > 0 && (
          <Text size="sm" c="dimmed" mt="sm">
            Pending invites: {invites.map((invite) => invite.email).join(", ")}
          </Text>
        )}
      </Paper>

      <Paper withBorder p="md" radius="md">
        <Title order={4}>SLA policy</Title>
        <Text size="sm" c="dimmed" mb="sm">
          Days allowed to fix a finding, counted from when it was first seen. A finding that comes
          back after a fix gets a new deadline from the day it returned.
        </Text>
        <ActionForm action={updateSlaAction}>
          <Group align="flex-end" gap="sm">
            {SEVERITIES.map((severity) => (
              <NumberInput
                key={`${severity}-${ctx.sla[severity]}`}
                name={`sla${severity[0]}${severity.slice(1).toLowerCase()}`}
                label={`${SEVERITY_LABEL[severity]} (days)`}
                defaultValue={ctx.sla[severity]}
                min={1}
                max={3650}
                allowDecimal={false}
                w={130}
              />
            ))}
            <SubmitButton>Save policy</SubmitButton>
          </Group>
        </ActionForm>
      </Paper>

      <Paper withBorder p="md" radius="md">
        <Title order={4} mb="sm">
          Business units
        </Title>
        <Table verticalSpacing="xs" mb="md">
          <TableThead>
            <TableTr>
              <TableTh>Name</TableTh>
              <TableTh ta="right">Assets</TableTh>
            </TableTr>
          </TableThead>
          <TableTbody>
            {businessUnits.map((unit) => (
              <TableTr key={unit.id}>
                <TableTd>{unit.name}</TableTd>
                <TableTd ta="right">{unit._count.assets.toLocaleString()}</TableTd>
              </TableTr>
            ))}
          </TableTbody>
        </Table>
        <ActionForm action={createBusinessUnitAction}>
          <Group align="flex-end" gap="sm">
            <TextInput name="name" label="New business unit" required w={280} />
            <SubmitButton>Add</SubmitButton>
          </Group>
        </ActionForm>
      </Paper>

      {ctx.user.role === "PLATFORM_ADMIN" && (
        <Paper withBorder p="md" radius="md">
          <Title order={4}>Tenants</Title>
          <Text size="sm" c="dimmed" mb="sm">
            Each tenant is isolated: its own users, assets, scans and findings. Switch between
            tenants with the selector in the header.
          </Text>
          <ActionForm action={createTenantAction}>
            <Group align="flex-end" gap="sm">
              <TextInput name="name" label="Tenant name" required w={280} />
              <TextInput name="businessUnit" label="First business unit" required />
              <SubmitButton>Create tenant</SubmitButton>
            </Group>
          </ActionForm>
        </Paper>
      )}
    </Stack>
  );
}
