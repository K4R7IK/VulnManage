"use client";

import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NativeSelect } from "@mantine/core";

type Props = { businessUnits: { id: string; name: string }[]; value: string };

/** Scopes a whole page to one business unit through the `bu` query parameter. */
export function BusinessUnitSelect({ businessUnits, value }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();
  if (businessUnits.length < 2) return null;
  return (
    <NativeSelect
      aria-label="Business unit"
      value={value}
      onChange={(event) => {
        const bu = event.currentTarget.value;
        startTransition(() => router.push(bu ? `${pathname}?bu=${bu}` : pathname));
      }}
      data={[
        { value: "", label: "All business units" },
        ...businessUnits.map((unit) => ({ value: unit.id, label: unit.name })),
      ]}
    />
  );
}
