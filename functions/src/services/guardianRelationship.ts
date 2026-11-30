import type { DocumentData, Firestore } from "firebase-admin/firestore";

export function guardianLinkDecision(links: readonly DocumentData[]): boolean | undefined {
  if (links.some(link => link.revokedAt != null)) return false;
  // An inactive artifact from the known missing-athlete repair is cleanup,
  // not evidence that a guardian deliberately lost access to a restored record.
  const explicit = links.filter(link =>
    !(link.status === "inactive" && link.deactivationReason === "missing_athlete_repair_artifact"));
  if (!explicit.length) return undefined;
  return explicit.every(link => link.status === "active");
}

export async function canReadAsGuardian(
  db: Firestore, parentUid: string, athleteId: string, legacyParentUid: unknown,
): Promise<boolean> {
  const links = await guardianRelationshipQuery(db, parentUid, athleteId).get();
  return guardianLinkDecision(links.docs.map(link => link.data())) ?? legacyParentUid === parentUid;
}

export function activeGuardianRecipients(links: readonly DocumentData[]): string[] {
  const groups = new Map<string, DocumentData[]>();
  for (const link of links) {
    const uid = typeof link.parentUid === "string" ? link.parentUid.trim() : "";
    if (uid) groups.set(uid, [...(groups.get(uid) ?? []), link]);
  }
  return [...groups].filter(([, rows]) => guardianLinkDecision(rows) === true).map(([uid]) => uid);
}

// Used inside the activation transaction so an intervening revocation cannot
// be overwritten by a pending invitation or a routine staff link repair.
export function guardianRelationshipQuery(db: Firestore, parentUid: string, athleteId: string) {
  return db.collection("parentAthleteLinks")
    .where("parentUid", "==", parentUid)
    .where("athleteUid", "==", athleteId);
}

export function guardianActivationBlocked(links: readonly DocumentData[]): boolean {
  return guardianLinkDecision(links.filter(link => link.status !== "pending" || link.revokedAt != null)) === false;
}
