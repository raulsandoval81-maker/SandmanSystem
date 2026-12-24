import { FieldValue, Firestore, Transaction } from "firebase-admin/firestore";

// Invalidate cached counts only. Each client must request the authorized totals.
export function signalAttention(
  tx: Transaction,
  db: Firestore,
  uid: string,
  noticeId?: string,
) {
  tx.set(
    db.collection("memberAttention").doc(uid),
    {
      changedAt: FieldValue.serverTimestamp(),
      ...(noticeId
        ? { noticeId, noticeRevision: FieldValue.increment(1) }
        : {}),
    },
    { merge: true },
  );
}
