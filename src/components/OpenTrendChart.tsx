"use client";

import { LineChart } from "@mantine/charts";

export type TrendPoint = { month: string; "All open": number; "Critical and high": number };

export function OpenTrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <LineChart
      h={260}
      data={data}
      dataKey="month"
      withLegend
      curveType="linear"
      strokeWidth={2}
      dotProps={{ r: 3 }}
      activeDotProps={{ r: 5 }}
      yAxisProps={{ allowDecimals: false }}
      series={[
        { name: "All open", color: "var(--series-1)" },
        { name: "Critical and high", color: "var(--series-2)" },
      ]}
    />
  );
}
