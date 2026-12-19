import type { Prisma } from "@/generated/prisma/client";
import { SEVERITIES, type SeverityKey } from "@/lib/labels";

export type SlaPolicy = Record<SeverityKey, number>;

export const slaPolicy = (tenant: {
  slaCritical: number;
  slaHigh: number;
  slaMedium: number;
  slaLow: number;
}): SlaPolicy => ({
  CRITICAL: tenant.slaCritical,
  HIGH: tenant.slaHigh,
  MEDIUM: tenant.slaMedium,
  LOW: tenant.slaLow,
});

const DAY = 86_400_000;

/** The date a finding must be fixed by: opened date plus the SLA for its severity. */
export const slaDueDate = (policy: SlaPolicy, severity: SeverityKey, openedAt: Date) =>
  new Date(openedAt.getTime() + policy[severity] * DAY);

/** Whole days until the deadline. Negative means overdue by that many days. */
export const slaDaysLeft = (policy: SlaPolicy, severity: SeverityKey, openedAt: Date) =>
  Math.ceil((slaDueDate(policy, severity, openedAt).getTime() - Date.now()) / DAY);

/** Matches open findings past their deadline. Combine with a status filter. */
export function overdueWhere(policy: SlaPolicy, now = new Date()): Prisma.FindingWhereInput {
  return {
    OR: SEVERITIES.map((severity) => ({
      severity,
      openedAt: { lt: new Date(now.getTime() - policy[severity] * DAY) },
    })),
  };
}
