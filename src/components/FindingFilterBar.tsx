"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button, Checkbox, Group, MultiSelect, NativeSelect, TextInput } from "@mantine/core";
import { SEVERITIES, SEVERITY_LABEL, STATUSES, STATUS_LABEL } from "@/lib/labels";

type Props = {
  businessUnits: { id: string; name: string }[];
  current: { q: string; severity: string[]; status: string[]; bu: string; sort: string };
  exportHref: string;
  overdue: boolean;
};

export function FindingFilterBar({ businessUnits, current, exportHref, overdue }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(current.q);

  const apply = (changes: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete("page");
    startTransition(() => router.push(`${pathname}?${next}`));
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        apply({ q });
      }}
    >
      <Group align="flex-end" gap="sm">
        <TextInput
          label="Search"
          placeholder="Title, CVE, plugin ID, host or IP"
          value={q}
          onChange={(event) => setQ(event.currentTarget.value)}
          w={280}
        />
        <MultiSelect
          label="Severity"
          placeholder={current.severity.length ? undefined : "Any"}
          data={SEVERITIES.map((value) => ({ value, label: SEVERITY_LABEL[value] }))}
          value={current.severity}
          onChange={(value) => apply({ severity: value.join(",") })}
          clearable
          w={220}
        />
        <MultiSelect
          label="Status"
          placeholder={current.status.length ? undefined : "Any"}
          data={STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }))}
          value={current.status}
          onChange={(value) => apply({ status: value.length ? value.join(",") : "all" })}
          w={240}
        />
        <NativeSelect
          label="Business unit"
          value={current.bu}
          onChange={(event) => apply({ bu: event.currentTarget.value })}
          data={[{ value: "", label: "All" }, ...businessUnits.map((b) => ({ value: b.id, label: b.name }))]}
        />
        <NativeSelect
          label="Sort"
          value={current.sort}
          onChange={(event) => apply({ sort: event.currentTarget.value })}
          data={[
            { value: "severity", label: "Severity" },
            { value: "oldest", label: "Oldest first" },
            { value: "newest", label: "Newest first" },
            { value: "recent", label: "Recently seen" },
          ]}
        />
        <Checkbox
          label="Past SLA only"
          checked={overdue}
          onChange={(event) => apply({ sla: event.currentTarget.checked ? "overdue" : "" })}
          mb={8}
        />
        <Button type="submit" loading={pending}>
          Search
        </Button>
        <Button component="a" href={exportHref} variant="default">
          Export CSV
        </Button>
      </Group>
    </form>
  );
}
