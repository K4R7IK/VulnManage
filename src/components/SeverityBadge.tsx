import { Badge } from "@mantine/core";
import {
  SEVERITY_COLOR,
  SEVERITY_LABEL,
  STATUS_COLOR,
  STATUS_LABEL,
  type SeverityKey,
  type StatusKey,
} from "@/lib/labels";

export function SeverityBadge({ severity }: { severity: SeverityKey }) {
  return (
    <Badge
      variant="filled"
      color={SEVERITY_COLOR[severity]}
      autoContrast
      radius="sm"
    >
      {SEVERITY_LABEL[severity]}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: StatusKey }) {
  return (
    <Badge variant="light" color={STATUS_COLOR[status]} radius="sm">
      {STATUS_LABEL[status]}
    </Badge>
  );
}
