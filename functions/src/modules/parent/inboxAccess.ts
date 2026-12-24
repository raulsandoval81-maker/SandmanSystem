import { Firestore, Transaction, DocumentData } from "firebase-admin/firestore";
import { guardianLinkDecision } from "../../services/guardianRelationship";

export const athleteKey = (d: DocumentData) =>
  d.athleteId || d.athleteUid || "";
export async function inboxAccess(db: Firestore, tx: Transaction, uid: string, options: {includeArchived?: boolean} = {}) {
  const links = await tx.get(
    db.collection("parentAthleteLinks").where("parentUid", "==", uid),
  );
  const groups = new Map<string, DocumentData[]>();
  for (const item of links.docs) {
    const row = item.data();
    groups.set(row.athleteUid, [...(groups.get(row.athleteUid) || []), row]);
  }
  const allowed = new Set(
    [...groups]
      .filter(([, rows]) => guardianLinkDecision(rows) === true)
      .map(([id]) => id),
  );
  return (row: DocumentData) =>
    row.parentUid === uid &&
    (options.includeArchived === true || !row.archived) &&
    !row.deleted &&
    (!athleteKey(row) || allowed.has(athleteKey(row)));
}
