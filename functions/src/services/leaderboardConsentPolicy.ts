export const CONSENT_VERSION = 1;
export const SPORTS = ["wrestling", "boxing", "muay-thai", "submission-grappling", "mma"] as const;
export type ConsentAction = "status" | "request" | "approve" | "revoke";
export type ConsentState = "off" | "pending" | "approved" | "revoked";
export type Consent = {
  state: ConsentState; version: number; alias: string; requestId: string; ownerUid: string;
  approvedBy?: string; approvalKind?: "guardian" | "verified-adult";
};
export const safeAlias = (value: unknown): value is string =>
  typeof value === "string" && /^Athlete [A-F0-9]{12}$/.test(value);

export function allowedConsentAction(
  action: ConsentAction, current: Consent | undefined, role: {owner: boolean; linked: boolean; adult: boolean},
  seenRequest: unknown,
) {
  if (action === "status") return role.owner || role.linked;
  if (action === "request") return role.owner;
  if (action === "revoke") return role.owner || role.linked;
  return (role.linked || (role.owner && role.adult))
    && current?.state === "pending" && current.version === CONSENT_VERSION
    && typeof seenRequest === "string" && current.requestId === seenRequest;
}

export function validApproval(record: Consent | undefined, ownerUid: unknown) {
  return record?.state === "approved" && record.version === CONSENT_VERSION
    && safeAlias(record.alias) && typeof record.ownerUid === "string"
    && record.ownerUid === ownerUid && typeof record.approvedBy === "string"
    && ((record.approvalKind === "guardian" && record.approvedBy !== ownerUid) ||
      (record.approvalKind === "verified-adult" && record.approvedBy === ownerUid));
}

export function consentView(record: Consent | undefined, ownerUid: string) {
  if (!record || record.version !== CONSENT_VERSION || record.ownerUid !== ownerUid || !safeAlias(record.alias)) {
    return {state: "off", alias: "", requestId: ""};
  }
  return {state: record.state, alias: record.alias, requestId: record.state === "pending" ? record.requestId : ""};
}

// An ID prefix alone is not proof of age. Callers must pass only activated
// enrollments from the server-approved intake collection, never client DOBs.
export function ageVerifiedForSandmanWide(athleteId: string, approvedBirthDates: unknown[],
  verifiedAdult: boolean, today: string) {
  if (!/^F4_[A-Za-z0-9_-]{1,124}$/i.test(athleteId)) return false;
  if (verifiedAdult) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !approvedBirthDates.length) return false;
  const dates = new Set(approvedBirthDates);
  if (dates.size !== 1) return false;
  const dob = approvedBirthDates[0];
  if (typeof dob !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const value = new Date(dob + "T00:00:00Z");
  if (!Number.isFinite(value.getTime()) || value.toISOString().slice(0, 10) !== dob) return false;
  const threshold = String(Number(today.slice(0, 4)) - 14).padStart(4, "0") + today.slice(4);
  return dob <= threshold;
}
