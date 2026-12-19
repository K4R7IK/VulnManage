"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AppShell,
  Burger,
  Button,
  Group,
  NativeSelect,
  NavLink,
  Text,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  IconBug,
  IconDeviceDesktop,
  IconLayoutDashboard,
  IconSettings,
  IconUpload,
} from "@tabler/icons-react";

const LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: IconLayoutDashboard },
  { href: "/findings", label: "Findings", icon: IconBug },
  { href: "/assets", label: "Assets", icon: IconDeviceDesktop },
  { href: "/scans", label: "Scans", icon: IconUpload },
  { href: "/settings", label: "Settings", icon: IconSettings },
];

type Props = {
  children: ReactNode;
  userName: string;
  roleLabel: string;
  tenantId: string;
  tenantName: string;
  tenants: { id: string; name: string }[] | null;
  switchTenant: (formData: FormData) => Promise<void>;
  logout: () => Promise<void>;
};

export function Shell(props: Props) {
  const [opened, { toggle, close }] = useDisclosure();
  const pathname = usePathname();

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 220, breakpoint: "sm", collapsed: { mobile: !opened } }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" aria-label="Menu" />
            <Title order={4}>VulnManage</Title>
            {props.tenants ? (
              <form action={props.switchTenant}>
                <NativeSelect
                  name="tenantId"
                  size="xs"
                  aria-label="Active tenant"
                  defaultValue={props.tenantId}
                  data={props.tenants.map((t) => ({ value: t.id, label: t.name }))}
                  onChange={(event) => event.currentTarget.form?.requestSubmit()}
                />
              </form>
            ) : (
              <Text size="sm" c="dimmed">
                {props.tenantName}
              </Text>
            )}
          </Group>
          <Group gap="sm" wrap="nowrap">
            <Text size="sm" visibleFrom="sm">
              {props.userName}{" "}
              <Text span c="dimmed" size="xs">
                {props.roleLabel}
              </Text>
            </Text>
            <form action={props.logout}>
              <Button type="submit" variant="default" size="xs">
                Sign out
              </Button>
            </form>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="xs">
        {LINKS.map(({ href, label, icon: Icon }) => (
          <NavLink
            key={href}
            component={Link}
            href={href}
            label={label}
            leftSection={<Icon size={18} stroke={1.5} />}
            active={pathname.startsWith(href)}
            onClick={close}
          />
        ))}
      </AppShell.Navbar>
      <AppShell.Main>{props.children}</AppShell.Main>
    </AppShell>
  );
}
