import { guardianRoster } from "./getMyAthlete";
import { enrollmentScopes, matchesEnrollment, staffMatches } from "./bulletinAudience";
import { manageBulletin } from "./bulletinPublisher";
import { signalAttention } from "./attentionSignal";
import { bulletinArchived, resourceNotice, resourceArchived, millis } from "./notificationPolicy";
import { scheduleNoticeForAthlete } from "./scheduleNoticePolicy";
import { athleteScheduleDisciplineIds, athleteHomeLocationId } from "../../schedules/crossTrainingPolicy";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { warn } from "firebase-functions/logger";
import {
  getFirestore,
  FieldPath,
  Timestamp,
  DocumentData,
} from "firebase-admin/firestore";
import {
  guardianLinkDecision,
  guardianRelationshipQuery,
} from "../../services/guardianRelationship";

// Fixed server-only reason codes; never include caller IDs, document IDs, payloads, or notice text.
type DenialReason =
  | "auth_required" | "anonymous_session" | "resource_role" | "schedule_role"
  | "coach_access" | "invalid_athlete_id" | "athlete_missing"
  | "guardian_explicit_denial" | "guardian_not_authorized" | "parent_self_account"
  | "athlete_role_or_account" | "invalid_read_id" | "schedule_scope_limit"
  | "invalid_cursor" | "invalid_bulletin_timestamp" | "notice_not_readable";

function allow(condition: unknown, reason: DenialReason): asserts condition {
  if (!condition) {
    warn("bulletin_denied", { reason });
    throw new HttpsError("permission-denied", "Notice unavailable");
  }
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
  allow(uid, "auth_required");
  allow(req.auth?.token?.firebase?.sign_in_provider !== "anonymous", "anonymous_session");
  const {
    role,
    athleteId,
    readId,
    countOnly,
    archiveOnly,
    after,
    includePins,
    includeUnread,
    recentNeeded,
    surface,
  } = req.data || {};
  const scheduleSurface = surface === "schedule";
  const resourceSurface = surface === "resources";
  allow(!resourceSurface || role === "parent", "resource_role");
  allow(!scheduleSurface || role === "parent" || role === "athlete", "schedule_role");
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const coach = role === "coach";
    const family = role==="parent" && req.data.family===true && !resourceSurface && !scheduleSurface;
    const consoleView = coach && req.data.consoleView===true;
    let roster: {id:string,data:DocumentData}[]=[];
    let profile: DocumentData;
    if (coach) {
      profile = (await tx.get(db.doc("staff/" + uid))).data() || {};
      allow(
        profile.status === "active" &&
          ["coach", "admin"].includes(profile.role),
        "coach_access",
      );
      if(req.data.action)return manageBulletin(tx,db,uid,profile,req.data);
    } else if(family){
      roster=(await guardianRoster(db,tx,uid)).filter(({id,data})=>id!==uid && data.authUid!==uid);
      allow(roster.length,"guardian_not_authorized");
      profile=roster[0].data;
    } else {
      allow(typeof athleteId === "string" && /^[\w-]{1,128}$/.test(athleteId), "invalid_athlete_id");
      const athlete = (await tx.get(db.doc("athletes/" + athleteId))).data();
      allow(athlete, "athlete_missing");
      profile = athlete;
      if (role === "parent") {
        const links = await tx.get(
          guardianRelationshipQuery(db, uid, athleteId),
        );
        // Use the same canonical guardian relationship as getMyAthlete.
        // Explicit inactive, pending or revoked links always override legacy ownership.
        const relationship = guardianLinkDecision(links.docs.map((d) => d.data()));
        allow(relationship ?? athlete.parentUid === uid,
          relationship === false ? "guardian_explicit_denial" : "guardian_not_authorized");
        allow(athleteId !== uid && (athlete.authUid ?? athleteId) !== uid, "parent_self_account");
      } else
        allow(role === "athlete" && (athlete.authUid ?? athleteId) === uid, "athlete_role_or_account");
    }
    const youth =
      role === "athlete" &&
      (norm(profile.profileType) === "youth" ||
        (!["teen", "adult"].includes(norm(profile.profileType)) &&
          (/^F8_/i.test(athleteId) ||
            ["road2champion", "r2c", "z2h", "zero2hero"].includes(
              norm(profile.programTrack||profile.journey||profile.trackCode),
            ))));
    if(!family&&!coach)roster=[{id:athleteId,data:profile}];
    const locations = [
      profile.locationId,
      ...[profile.locations, profile.locationIds].flatMap((x) =>
        Array.isArray(x) ? x : [],
      ),
    ];
    const posts = db.collection(scheduleSurface ? "scheduleNotices" : "paraAnnouncements");
    const assignments = scheduleSurface ? (await tx.get(db.collection("athleteCrossTrainingAssignments").where("athleteId","==",athleteId).where("status","==","active"))).docs.map(d=>d.data()) : [];
    const now = Date.now();
    // Assignment reads share the same transaction as the guardian check and
    // receipt writes. Never reuse a sibling's host or accept client scopes.
    const scopes = new Map<string,ReturnType<typeof enrollmentScopes>["scopes"]>();
    async function training(id:string,data:DocumentData) {
      const snapshot=await tx.get(db.collection("athleteCrossTrainingAssignments").where("athleteId","==",id));
      scopes.set(id,enrollmentScopes(data,id,snapshot.docs.map(d=>d.data()),new Date(now)).scopes);
    }
    if(!scheduleSurface&&!resourceSurface)
      await Promise.all(roster.map(({id,data})=>training(id,data)));
    const receipts = db
      .collection("bulletinReaders")
      .doc(uid)
      .collection("notices");
    const pageSize = 30;
    const authorized: DocumentData[] = [];
    const opening = readId !== undefined;
    let next = null;
    let docs;
    if (opening) {
      allow(typeof readId === "string" && /^[\w-]{1,128}$/.test(readId), "invalid_read_id");
      docs = [await tx.get(posts.doc(readId))];
    } else {
      let query;
      if(resourceSurface){
        // A resource count must not scan every historical team announcement.
        query=posts.where("category","==","Family Resource").orderBy(FieldPath.documentId());
      }else if(scheduleSurface){
        const home=athleteHomeLocationId(profile);
        const ids=[...new Set([home,...assignments.filter(a=>a.approvedBy&&a.homeLocationId===home&&(!Number.isFinite(millis(a.activeFrom))||millis(a.activeFrom)<=now)&&(!Number.isFinite(millis(a.activeTo))||millis(a.activeTo)>=now)).map(a=>a.hostLocationId)].filter(x=>typeof x==="string"&&x))];
        if(!ids.length)return {items:[],unreadCount:0,unreadIds:[],next:null};
        allow(ids.length<=30, "schedule_scope_limit");
        query=posts.where("locationId","in",ids).orderBy(FieldPath.documentId());
      }else query=posts.orderBy("createdAt","desc").orderBy(FieldPath.documentId(),"desc");
      const documentIdCursor = scheduleSurface || resourceSurface;
      if (after) {
        allow(
          (documentIdCursor || (Number.isSafeInteger(after.seconds) &&
            Number.isInteger(after.nanoseconds) &&
            after.nanoseconds >= 0 &&
            after.nanoseconds < 1e9)) &&
            typeof after.id === "string" &&
            /^[\w-]{1,128}$/.test(after.id),
          "invalid_cursor",
        );
        query = documentIdCursor ? query.startAfter(after.id) : query.startAfter(new Timestamp(after.seconds, after.nanoseconds), after.id);
      }
      if (countOnly)
        query = query.select(
          "pinned",
          "createdAt",
          "teamId",
          "deleted",
          "locationId",
          "academyId",
          "athleteId",
          "athleteUid",
          "audienceType",
          "kind",
          "scope",
          "discipline","journey",
          "archived",
          "active",
          "expiresAt",
          "changes",
          "banner",
          "bannerCleared",
          "locationName",
          "category","resourceUrl",
        );
      const page = await tx.get(query.limit(pageSize + 1));
      docs = page.docs.slice(0, pageSize);
      if (page.size > pageSize) {
        const last = docs[pageSize - 1];
        if (documentIdCursor) {
          next = { id: last.id };
        } else {
          const ts = last.get("createdAt");
          allow(ts instanceof Timestamp, "invalid_bulletin_timestamp");
          next = { seconds: ts.seconds, nanoseconds: ts.nanoseconds, id: last.id };
        }
      }
    }
    const targetAccess = new Map<string, DocumentData>();
    for (const doc of docs) {
      const n = doc.data();
      if (!n) continue;
      if (scheduleSurface) {
        const scoped=scheduleNoticeForAthlete(n,athleteId,profile,assignments,now);
        if(scoped) authorized.push({...scoped,id:doc.id,archived:bulletinArchived(scoped,now),createdAt:date(scoped.createdAt),expiresAt:date(scoped.expiresAt)});
        continue;
      }
      // A resource release is never also a general Bulletin notification.
      if (!consoleView && n.category === "Family Resource" && (!resourceSurface || !resourceNotice(n))) continue;
      if (resourceSurface && !resourceNotice(n)) continue;
      if(n.teamId!=="law"||n.deleted)continue;
      if(!resourceSurface && n.discipline && n.scope!=="discipline")continue;
      const target=n.athleteId||n.athleteUid;
      if(n.athleteId&&n.athleteUid&&n.athleteId!==n.athleteUid)continue;
      if (coach) {
        if(!staffMatches(profile,n))continue;
        if(consoleView&&(target||norm(n.kind)==="lane"))continue;
        if (target) {
          if (typeof target !== "string" || !/^[\w-]+$/.test(target)) continue;
          if (!targetAccess.has(target))
            targetAccess.set(
              target,
              (await tx.get(db.doc("athletes/" + target))).data() || {},
            );
          const a = targetAccess.get(target);
          if(a && !scopes.has(target)) await training(target,a);
          if (
            !a ||
            !matchesEnrollment(scopes.get(target)??[],n) ||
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
        if(target&&youth)continue;
        if(norm(n.kind)==="lane"&&(youth||role==="parent"||!target))continue;
        if(resourceSurface){
          if((target&&target!==athleteId)||(n.locationId&&!locations.includes(n.locationId))||
             (n.academyId&&n.academyId!==profile.academyId))continue;
          const scope=norm(n.scope||"all");
          if(scope!=="all"&&!(scope==="discipline"&&athleteScheduleDisciplineIds(profile).map(sport).includes(sport(n.discipline))))continue;
        }else if(!roster.some(({id})=>(!target||target===id)&&matchesEnrollment(scopes.get(id)??[],n)))continue;
      }
      const archived = resourceSurface ? resourceArchived(n,now) : bulletinArchived(n,now);
      authorized.push({
        ...n,
        id: doc.id,
        archived,
        createdAt: date(n.createdAt),
        expiresAt: date(n.expiresAt),
      });
    }
    if (opening) {
      allow(authorized.length === 1 && !authorized[0].archived, "notice_not_readable");
      const receipt = receipts.doc(readId);
      const exists = (await tx.get(receipt)).exists;
      if (!exists) {
        tx.create(receipt, { readAt: Timestamp.now() });
        signalAttention(tx, db, uid, readId);
      }
      return { changed: !exists, items: [], next: null, unreadCount: 0 };
    }
    // Query only receipts for accessible active records in this page.
    const ids = authorized.filter((n) => !n.archived).map((n) => n.id);
    const seen = new Set(
      ids.length
        ? (
            await tx.get(
              receipts
                .where(FieldPath.documentId(), "in", ids)
                .select()
                .limit(pageSize),
            )
          ).docs.map((d) => d.id)
        : [],
    );
    // Hydrate only older active pins, never all archived bodies for a badge.
    const pins =
      countOnly && (includePins || (includeUnread && !resourceSurface)) && !scheduleSurface
        ? authorized.filter((n) => !n.archived && (n.pinned === true || (includeUnread && !resourceSurface && (!seen.has(n.id) || authorized.filter(x=>!x.archived).slice(0,Math.max(0,Math.min(2,Number.isInteger(recentNeeded)?recentNeeded:0))).some(x=>x.id===n.id)))))
        : [];
    const items = countOnly
      ? pins.length
        ? (await tx.getAll(...pins.map((n) => posts.doc(n.id)))).map((d) => {
            const n = d.data()!;
            return {
              ...n,
              id: d.id,
              unread: !seen.has(d.id),
              createdAt: date(n.createdAt),
              expiresAt: date(n.expiresAt),
            };
          })
        : []
      : authorized
          .filter((n) =>
            archiveOnly ? n.archived : (req.data.activeOnly!==true && role !== "athlete") || !n.archived,
          )
          .map((n) => ({ ...n, unread: !n.archived && !seen.has(n.id) }));
    const unreadIds = ids.filter((id) => !seen.has(id));
    return { items, unreadCount: unreadIds.length, unreadIds, next };
  });
});
