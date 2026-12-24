import { DocumentData, Timestamp } from "firebase-admin/firestore";

const day = 86400000;
const scheduleTypes = new Set(["TOURNAMENT_POSTED", "TOURNAMENT_UPDATED", "TOURNAMENT_REMINDER", "SCHEDULE_CHANGED", "PRACTICE_CANCELLED", "HOLIDAY_CLOSURE", "CEREMONY_SCHEDULED"]);
export type ParentSurface = "updates" | "schedule";
export function parentSurface(row: DocumentData): ParentSurface {
  return scheduleTypes.has(String(row.type || "")) ? "schedule" : "updates";
}
export function millis(value: any): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") return Date.parse(value);
  return NaN;
}
export function parentArchived(row: DocumentData, now = Date.now()): boolean {
  if (row.archived === true) return true;
  const expiry = millis(row.expiresAt);
  if (Number.isFinite(expiry) && expiry <= now) return true;
  const created = millis(row.createdAt);
  // Archive the notification, not its authoritative achievement or audit record.
  return Number.isFinite(created) && created + 30 * day <= now;
}
export function bulletinArchived(row: DocumentData, now = Date.now()): boolean {
  if (row.archived === true || row.active === false) return true;
  const expiry = millis(row.expiresAt);
  if (Number.isFinite(expiry)) return expiry <= now;
  if (row.pinned === true) return false;
  const created = millis(row.createdAt);
  return Number.isFinite(created) && created + 14 * day <= now;
}

export function resourceNotice(row: DocumentData): boolean {
  return row.category === "Family Resource" && typeof row.resourceUrl === "string" &&
    /^\/parent\/system\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.html$/.test(row.resourceUrl);
}
export function resourceArchived(row: DocumentData, now=Date.now()): boolean {
  return parentArchived(row,now) || row.active === false;
}
