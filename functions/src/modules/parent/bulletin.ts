import { signalAttention } from "./attentionSignal";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  getFirestore,
  Timestamp,
  DocumentData,
} from "firebase-admin/firestore";
import {
  guardianLinkDecision,
  guardianRelationshipQuery,
} from "../../services/guardianRelationship";

function allow(condition: unknown): asserts condition {
  if (!condition)
    throw new HttpsError("permission-denied", "Notice unavailable");
}
const norm = (s: unknown) =>
  String(s || "")
    .trim()
    .toLowerCase();
function sport(value: unknown) {
  const s = norm(value).replace(/_/g, "-");
  if (s.includes("wrest")) return "wrestling";
  if (s.includes("kickbox")) return "kickboxing";
  if (s.includes("submission") || s.includes("grappl"))
    return "submission-grappling";
  if (s.includes("mixed martial")) return "mma";
  return s;
}
const date = (v: any) =>
  v instanceof Timestamp ? v.toDate().toISOString() : v || null;

export const bulletin = onCall(async (req) => {
  const uid = req.auth?.uid;
  allow(uid && req.auth?.token?.firebase?.sign_in_provider !== "anonymous");
  const { role, athleteId, readId, countOnly, archiveOnly } = req.data || {};
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const coach = role === "coach";
    let profile: DocumentData;
    if (coach) {
      profile = (await tx.get(db.doc("staff/" + uid))).data() || {};
      allow(
        profile.status === "active" &&
          ["coach", "admin"].includes(profile.role),
      );
    } else {
      allow(typeof athleteId === "string" && /^[\w-]{1,128}$/.test(athleteId));
      const athlete = (await tx.get(db.doc("athletes/" + athleteId))).data();
      allow(athlete);
      profile = athlete;
      if (role === "parent") {
        const links = await tx.get(
          guardianRelationshipQuery(db, uid, athleteId),
        );
        allow(
          guardianLinkDecision(links.docs.map((d) => d.data())) === true &&
            (athlete.authUid ?? athleteId) !== uid,
        );
      } else
        allow(role === "athlete" && (athlete.authUid ?? athleteId) === uid);
    }
    const youth =
      role === "athlete" &&
      (norm(profile.profileType) === "youth" ||
        (!["teen", "adult"].includes(norm(profile.profileType)) &&
          (/^F8_/i.test(athleteId) ||
            ["road2champion", "r2c", "z2h", "zero2hero"].includes(
              norm(profile.journey),
            ))));
    const discipline = sport(
      profile.activeDiscipline ||
        profile.primaryDiscipline ||
        profile.discipline ||
        profile.sport,
    );
    const locations = [
      profile.locationId,
      ...[profile.locations, profile.locationIds].flatMap((x) =>
        Array.isArray(x) ? x : [],
      ),
    ];
    const notices = await tx.get(
      db.collection("paraAnnouncements").orderBy("createdAt", "desc"),
    );
    const receipts = db
      .collection("bulletinReaders")
      .doc(uid)
      .collection("notices");
    const read = new Set((await tx.get(receipts)).docs.map((d) => d.id));
    let unreadCount = 0,
      authorized = false;
    const items = [];
    for (const doc of notices.docs) {
      const n = doc.data();
      if (
        n.teamId !== "law" ||
        n.deleted ||
        (n.locationId && !locations.includes(n.locationId)) ||
        (n.academyId && n.academyId !== profile.academyId)
      )
        continue;
      const target = n.athleteId || n.athleteUid;
      if (coach) {
        if (target) {
          if (typeof target !== "string" || !/^[\w-]+$/.test(target)) continue;
          const a = (await tx.get(db.doc("athletes/" + target))).data();
          if (
            !a ||
            !locations.includes(a.locationId) ||
            (a.academyId && profile.academyId !== a.academyId) ||
            !(
              a.coachUid === uid ||
              (Array.isArray(a.coachIds) && a.coachIds.includes(uid))
            )
          )
            continue;
        }
      } else {
        if (
          !["all", role === "parent" ? "parents" : "athletes"].includes(
            norm(n.audienceType || "all"),
          )
        )
          continue;
        if (target && (youth || target !== athleteId)) continue;
        if (norm(n.kind) === "lane" && (youth || role === "parent")) continue;
        const scope = norm(n.scope || "all");
        if (
          scope !== "all" &&
          !(
            scope === "discipline" &&
            discipline &&
            sport(n.discipline) === discipline
          )
        )
          continue;
      }
      const archived =
        !!n.archived ||
        n.active === false ||
        Date.parse(date(n.expiresAt)) <= Date.now();
      const opening = doc.id === readId;
      if (opening) authorized = true;
      const unread = !archived && !read.has(doc.id) && !opening;
      if (unread) unreadCount++;
      if (
        countOnly ||
        (archiveOnly && !archived) ||
        (!archiveOnly && role === "athlete" && archived)
      )
        continue;
      items.push({
        ...n,
        id: doc.id,
        archived,
        unread,
        createdAt: date(n.createdAt),
        expiresAt: date(n.expiresAt),
      });
    }
    if (readId !== undefined) {
      allow(authorized);
      if (!read.has(readId)) {
        tx.create(receipts.doc(readId), { readAt: Timestamp.now() });
        signalAttention(tx, db, uid);
      }
    }
    return { items, unreadCount };
  });
});
