import { SimpleGrid, Text } from "@mantine/core";
import { LinkPaper } from "@/components/links";
import { STALE_DAYS } from "@/lib/assets";

type Coverage = { inventory: number; unknown: number; never: number; stale: number; current: number };

const TILES: { key: keyof Coverage; view: string; label: string; hint: string }[] = [
  { key: "inventory", view: "inventory", label: "In inventory", hint: "assets you have listed" },
  { key: "current", view: "inventory", label: "Scanned recently", hint: `covered in the last ${STALE_DAYS} days` },
  { key: "stale", view: "stale", label: "Scan overdue", hint: `no scan for ${STALE_DAYS} days or more` },
  { key: "never", view: "never", label: "Never scanned", hint: "listed but no scan has reached them" },
  { key: "unknown", view: "unknown", label: "Not in inventory", hint: "found by a scan but not listed" },
];

export function CoverageTiles({ coverage, bu = "" }: { coverage: Coverage; bu?: string }) {
  return (
    <SimpleGrid cols={{ base: 2, md: 5 }}>
      {TILES.map((tile) => (
        <LinkPaper key={tile.key} href={`/assets?view=${tile.view}${bu ? `&bu=${bu}` : ""}`} withBorder p="md" radius="md">
          <Text size="sm" c="dimmed">
            {tile.label}
          </Text>
          <Text fz={28} fw={700} lh={1.2} c="var(--mantine-color-text)">
            {coverage[tile.key].toLocaleString()}
          </Text>
          <Text size="xs" c="dimmed">
            {tile.hint}
          </Text>
        </LinkPaper>
      ))}
    </SimpleGrid>
  );
}
