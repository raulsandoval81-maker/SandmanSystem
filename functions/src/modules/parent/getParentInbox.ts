import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  getFirestore,
  DocumentData,
  QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { inboxAccess, athleteKey } from "./inboxAccess";

const milestones = new Set([
  "XP_MILESTONE",
  "TEST_PASSED",
  "PROMOTED",
  "TESTING_ELIGIBLE",
]);
export const getParentInbox = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid || req.auth?.token?.firebase?.sign_in_provider === "anonymous")
    throw new HttpsError("unauthenticated", "Sign in required");
  const { after, athleteId, unread, milestone, countOnly, bulk } =
    req.data || {};
  const db = getFirestore();
  return db.runTransaction(
    async (tx) => {
      const visible = await inboxAccess(db, tx, uid);
      const query = db.collection("parentInbox").where("parentUid", "==", uid);
      // Only fetch metadata for the global accessible count and filter options.
      const metadata = (
        countOnly
          ? query.where("read", "==", false)
          : query.orderBy("createdAt", "desc")
      )
        .select(
          "parentUid",
          "athleteId",
          "athleteUid",
          "athleteName",
          "publicName",
          "archived",
          "deleted",
          "read",
          "type",
          "createdAt",
        )
        .limit(250);
      let cursor: QueryDocumentSnapshot | undefined;
      const page: QueryDocumentSnapshot[] = [];
      const athletes = new Map<string, string>();
      let unreadCount = 0,
        filteredUnread = 0,
        started = !after,
        more = false;
      do {
        const batch = await tx.get(
          cursor ? metadata.startAfter(cursor) : metadata,
        );
        for (const doc of batch.docs) {
          if (!started) {
            if (doc.id === after) started = true;
          }
          const row = doc.data();
          if (!visible(row)) continue;
          if (row.read !== true) unreadCount++;
          if (countOnly) continue;
          const key = athleteKey(row);
          if (key) athletes.set(key, row.athleteName || row.publicName || key);
          if (
            (athleteId && key !== athleteId) ||
            (unread && row.read === true) ||
            (milestone && !milestones.has(row.type))
          )
            continue;
          if (row.read !== true) filteredUnread++;
          if (!started || doc.id === after || (bulk && row.read === true))
            continue;
          if (page.length < (bulk ? 400 : 12)) page.push(doc);
          else more = true;
        }
        cursor = batch.size === 250 ? batch.docs[batch.size - 1] : undefined;
      } while (cursor);
      const items: DocumentData[] = [];
      if (page.length && !bulk) {
        for (const doc of await tx.getAll(...page.map((d) => d.ref))) {
          const data = doc.data()!;
          items.push({
            ...data,
            id: doc.id,
            read: data.read === true,
            createdAt: data.createdAt?.toDate?.().toISOString() || null,
          });
        }
      }
      return {
        ok: true,
        items,
        unreadCount,
        filteredUnread,
        athletes: [...athletes],
        next: more ? page[page.length - 1].id : null,
        messageIds: bulk ? page.map((d) => d.id) : [],
      };
    },
    { readOnly: true },
  );
});
