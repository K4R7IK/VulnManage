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

/** Days to the SLA deadline. Always text plus colour, never colour alone. */
export function SlaBadge({ daysLeft }: { daysLeft: number }) {
  if (daysLeft < 0) {
    return (
      <Badge variant="light" color="red" radius="sm">
        Overdue {-daysLeft}d
      </Badge>
    );
  }
  return (
    <Badge variant="light" color={daysLeft <= 7 ? "yellow" : "gray"} radius="sm">
      {daysLeft === 0 ? "Due today" : `${daysLeft}d left`}
    </Badge>
  );
}
