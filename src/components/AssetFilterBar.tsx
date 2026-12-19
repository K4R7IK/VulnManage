"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Group, NativeSelect, TextInput } from "@mantine/core";

type Props = {
  views: { value: string; label: string }[];
  businessUnits: { id: string; name: string }[];
  current: { view: string; q: string; bu: string };
};

export function AssetFilterBar({ views, businessUnits, current }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(current.q);

  const apply = (changes: Partial<Props["current"]>) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...current, q, ...changes })) {
      if (value && value !== "all") next.set(key, value);
    }
    startTransition(() => router.push(`/assets?${next}`));
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        apply({});
      }}
    >
      <Group align="flex-end" gap="sm">
        <TextInput
          label="Search"
          placeholder="Name, IP, MAC or owner"
          value={q}
          onChange={(event) => setQ(event.currentTarget.value)}
          w={260}
        />
        <NativeSelect
          label="Show"
          value={current.view}
          onChange={(event) => apply({ view: event.currentTarget.value })}
          data={views}
        />
        <NativeSelect
          label="Business unit"
          value={current.bu}
          onChange={(event) => apply({ bu: event.currentTarget.value })}
          data={[{ value: "", label: "All" }, ...businessUnits.map((b) => ({ value: b.id, label: b.name }))]}
        />
        <Button type="submit" loading={pending}>
          Search
        </Button>
      </Group>
    </form>
  );
}
