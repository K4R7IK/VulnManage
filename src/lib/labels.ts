export const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export const STATUSES = ["OPEN", "FIXED", "RISK_ACCEPTED", "FALSE_POSITIVE"] as const;
export const ROLES = ["VIEWER", "ANALYST", "TENANT_ADMIN"] as const;

export type SeverityKey = (typeof SEVERITIES)[number];
export type StatusKey = (typeof STATUSES)[number];

export const SEVERITY_LABEL: Record<SeverityKey, string> = {
  CRITICAL: "Critical",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

// Status palette: reserved for state, always shown next to its text label.
export const SEVERITY_COLOR: Record<SeverityKey, string> = {
  CRITICAL: "#dc3c3d",
  HIGH: "#f18a59",
  MEDIUM: "#fbb315",
  LOW: "#257de0",
};

export const STATUS_LABEL: Record<StatusKey, string> = {
  OPEN: "Open",
  FIXED: "Fixed",
  RISK_ACCEPTED: "Risk accepted",
  FALSE_POSITIVE: "False positive",
};

export const STATUS_COLOR: Record<StatusKey, string> = {
  OPEN: "red",
  FIXED: "green",
  RISK_ACCEPTED: "yellow",
  FALSE_POSITIVE: "gray",
};

export const ROLE_LABEL: Record<string, string> = {
  VIEWER: "Viewer",
  ANALYST: "Analyst",
  TENANT_ADMIN: "Tenant admin",
  PLATFORM_ADMIN: "Platform admin",
};

export const assetName = (asset: {
  fqdn: string | null;
  hostname: string | null;
  ip: string | null;
}) => asset.fqdn ?? asset.hostname ?? asset.ip ?? "Unknown asset";

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

export const formatDate = (date: Date) => dateFormat.format(date);
export const formatDateTime = (date: Date) => dateTimeFormat.format(date);

export const daysBetween = (from: Date, to: Date = new Date()) =>
  Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86_400_000));
