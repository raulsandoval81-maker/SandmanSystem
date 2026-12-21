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
