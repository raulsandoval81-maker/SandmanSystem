import { signalAttention } from "./attentionSignal";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { inboxAccess } from "./inboxAccess";
import { parentArchived } from "./notificationPolicy";

export const markParentInboxRead = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid || req.auth?.token?.firebase?.sign_in_provider === "anonymous")
    throw new HttpsError("unauthenticated", "Sign in required");
  const ids: string[] = req.data?.messageIds ?? [req.data?.messageId];
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 400 ||
    ids.some((id) => typeof id !== "string" || !id || id.includes("/"))
  )
    throw new HttpsError("invalid-argument", "Invalid message IDs");
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const visible = await inboxAccess(db, tx, uid);
    const docs = await tx.getAll(
      ...[...new Set(ids)].map((id) => db.collection("parentInbox").doc(id)),
    );
    let changed = 0;
    for (const item of docs) {
      const data = item.data();
      if (!data || !visible(data))
        throw new HttpsError("permission-denied", "Unauthorized update");
      if (data.read === true || parentArchived(data)) continue;
      tx.update(item.ref, { read: true, readAt: FieldValue.serverTimestamp() });
      changed++;
    }
    if (changed) signalAttention(tx, db, uid);
    return { ok: true, changed };
  });
});
