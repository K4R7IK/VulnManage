import { describe, expect, it } from "vitest";
import { overdueWhere, slaDaysLeft, slaDueDate, slaPolicy } from "../src/lib/sla";

const policy = slaPolicy({ slaCritical: 7, slaHigh: 30, slaMedium: 90, slaLow: 180 });
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

describe("SLA", () => {
  it("counts days left and days overdue from the opened date", () => {
    expect(slaDaysLeft(policy, "CRITICAL", daysAgo(2))).toBe(5);
    expect(slaDaysLeft(policy, "CRITICAL", daysAgo(10))).toBe(-3);
    expect(slaDaysLeft(policy, "LOW", daysAgo(10))).toBe(170);
  });

  it("puts the deadline one SLA period after opening", () => {
    const opened = new Date("2026-01-01T00:00:00Z");
    expect(slaDueDate(policy, "HIGH", opened).toISOString()).toBe("2026-01-31T00:00:00.000Z");
  });

  it("builds one overdue cut-off per severity", () => {
    const now = new Date("2026-06-30T00:00:00Z");
    const where = overdueWhere(policy, now) as { OR: { severity: string; openedAt: { lt: Date } }[] };
    const cutoff = Object.fromEntries(where.OR.map((c) => [c.severity, c.openedAt.lt.toISOString()]));
    expect(cutoff.CRITICAL).toBe("2026-06-23T00:00:00.000Z");
    expect(cutoff.MEDIUM).toBe("2026-04-01T00:00:00.000Z");
  });
});
