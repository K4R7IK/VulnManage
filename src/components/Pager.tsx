import { Group, Text } from "@mantine/core";
import { LinkButton } from "@/components/links";

type Props = {
  page: number;
  pageSize: number;
  total: number;
  params: Record<string, string | string[] | undefined>;
  basePath: string;
};

export function Pager({ page, pageSize, total, params, basePath }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (target: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === "string" && value && key !== "page") query.set(key, value);
    }
    query.set("page", String(target));
    return `${basePath}?${query}`;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <Group justify="space-between">
      <Text size="sm" c="dimmed">
        {from.toLocaleString()} to {to.toLocaleString()} of {total.toLocaleString()}
      </Text>
      <Group gap="xs">
        <LinkButton href={href(page - 1)} variant="default" size="xs" disabled={page <= 1}>
          Previous
        </LinkButton>
        <Text size="sm">
          Page {page} of {pages}
        </Text>
        <LinkButton href={href(page + 1)} variant="default" size="xs" disabled={page >= pages}>
          Next
        </LinkButton>
      </Group>
    </Group>
  );
}
