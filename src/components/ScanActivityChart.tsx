"use client";

import { BarChart } from "@mantine/charts";

export type ScanActivity = { scan: string; New: number; Fixed: number; Reopened: number };

export function ScanActivityChart({ data }: { data: ScanActivity[] }) {
  return (
    <BarChart
      h={260}
      data={data}
      dataKey="scan"
      withLegend
      barProps={{ radius: [4, 4, 0, 0] }}
      series={[
        { name: "New", color: "var(--series-1)" },
        { name: "Fixed", color: "var(--series-2)" },
        { name: "Reopened", color: "var(--series-3)" },
      ]}
    />
  );
}
