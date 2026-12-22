import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireAthleteProfileRead } from "../../services/athleteProfileReadAuthorization";
import { COACH_STAFF_ROLES, requireActiveStaff, requireCoachAthleteAccess } from "../../services/staffAuthorization";

const RANKS = {
  youth: ["Shadow", "Prospect", "Competitor", "Contender", "Champion"],
  teen: ["Apprentice", "Warrior", "Hero", "Veteran", "Legend"],
  adult: ["Apprentice", "Warrior", "Hero", "Veteran", "Master"],
};
const SPORTS = new Set(["wrestling","boxing","muay-thai","mma","jiu-jitsu","judo","karate","taekwondo"]);

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function sport(raw: unknown) {
  const s = typeof raw === "string" ? raw.trim().toLowerCase().replace(/[ _]+/g, "-") : "";
  const k = ["muaythai","kickboxing"].includes(s) ? "muay-thai" : ["bjj","submission-grappling"].includes(s) ? "jiu-jitsu" : s;
  return SPORTS.has(k) ? k : "";
}
function tier(raw: unknown) {
  const s = typeof raw === "string" || typeof raw === "number" ? String(raw).trim().toUpperCase() : "";
  const m = /^[TR]?([0-4])$/.exec(s);
  return m ? "T" + m[1] : "";
}
export function normalizeCollectedAward(raw: unknown) {
  const x = object(raw);
  const kind: "badge" | "belt" | "" = x.kind === "badge" || x.kind === "belt" ? x.kind : "";
  const track = x.track === "youth" || x.track === "teen" || x.track === "adult" ? x.track : "";
  const discipline = sport(x.sport), level = tier(x.tier);
  if (!kind || !track || !discipline || !level) return null;
  return { id:[kind,track,discipline,level].join("_"), kind, track, sport:discipline, tier:level,
    rank:RANKS[track][Number(level.slice(1))] };
}

type Badge = {id:string; kind:"badge"; sport:string; tier:string; rank:string; state:"earned"; legacy:true};
export function legacyCollectedBadges(athlete: Record<string, unknown>): Badge[] {
  const rows = new Map<string, Badge>();
  function add(values: unknown, lane = "") {
    if (!Array.isArray(values)) return;
    for (const value of values) {
      const x = object(value);
      const level = tier(x.tier), rank = typeof x.rankName === "string" ? x.rankName.trim().slice(0,60) : "";
      if (!level || !rank) continue;
      const listed = sport(x.sport ?? x.disciplineId ?? x.discipline);
      if (lane && listed && lane !== listed) continue;
      const discipline = listed || lane;
      const id = [discipline || "unassigned",level,rank.toLowerCase()].join(":");
      rows.set(id,{id,kind:"badge",sport:discipline,tier:level,rank,state:"earned",legacy:true});
    }
  }
  add(athlete.badges);
  for (const [lane,data] of Object.entries(object(athlete.disciplines))) {
    const discipline = sport(lane);
    if (discipline) add(object(data).badges, discipline);
  }
  return [...rows.values()];
}

export function adultAwardConflict(award: NonNullable<ReturnType<typeof normalizeCollectedAward>>,
    existing: unknown, athlete: Record<string, unknown>) {
  if (award.track !== "adult") return false;
  const stored = object(existing).rank;
  if (stored && stored !== award.rank) return true;
  return award.kind === "badge" && legacyCollectedBadges(athlete).some(b =>
    (!b.sport || b.sport === award.sport) && b.tier === award.tier &&
    b.rank.toLowerCase() !== award.rank.toLowerCase());
}

export function collectedAwardTransition(state: unknown, action: "earn" | "present", kind: "badge" | "belt") {
  if (action === "earn") return state == null ? "create" : "same";
  if (kind !== "belt" || state !== "earned" && state !== "presented") return "reject";
  return state === "presented" ? "same" : "present";
}

export function verifiedBeltStripeCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 4 ? value : null;
}

export function collectedBeltStripeTransition(existing: unknown, awardId: string, earnedStripes: unknown) {
  const row = object(existing), award = normalizeCollectedAward(row);
  const count = verifiedBeltStripeCount(earnedStripes);
  if (count === null || !award || award.kind !== "belt" || award.id !== awardId ||
      row.state !== "earned" && row.state !== "presented") return "reject";
  if (row.earnedStripes == null) return "save";
  return row.earnedStripes === count ? "same" : "conflict";
}

export const collectedAthleteAwards = onCall(async ({auth, data: input}) => {
  if (!auth?.uid || auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new HttpsError("unauthenticated","Sign-in required.");
  }
  if (!getApps().length) initializeApp();
  const data = object(input);
  const action = data.action;
  if (action !== "read" && action !== "earn" && action !== "present" && action !== "set-belt-stripes") {
    throw new HttpsError("invalid-argument","Invalid award action.");
  }
  const {db,athleteId,athlete} = await requireAthleteProfileRead(auth,data.athleteId);
  const athleteRef = db.collection("athletes").doc(athleteId);
  // These subcollections have no client rules; only this authenticated callable uses them.
  const awards = athleteRef.collection("collectedAwards");
  if (action === "read") {
    const snapshot = await awards.limit(400).get();
    const linked = new Set<string>();
    const records = snapshot.docs.flatMap((doc) => {
      const value = doc.data(), award = normalizeCollectedAward(value);
      if (!award || award.id !== doc.id || value.state !== "earned" && value.state !== "presented") return [];
      if (typeof value.legacyBadgeId === "string") linked.add(value.legacyBadgeId);
      const earnedStripes = award.kind === "belt" ? verifiedBeltStripeCount(value.earnedStripes) : null;
      // Keep the recorded title of historical awards, even when metadata changed.
      const stored = typeof value.rank === "string" ? value.rank.trim() : "";
      const legacy = award.track === "adult" && stored && stored !== award.rank
        ? { rank: stored, needsRankReview: true } : {};
      return [{...award,...legacy,state:value.state,...(earnedStripes === null ? {} : {earnedStripes})}];
    });
    return {records,legacyBadges:legacyCollectedBadges(athlete).filter((b) => !linked.has(b.id))};
  }
  const award = normalizeCollectedAward(data);
  if (!award || (action === "present" || action === "set-belt-stripes") && award.kind !== "belt") {
    throw new HttpsError("invalid-argument","Choose a valid sport, track, rank and award.");
  }
  const earnedStripes = action === "set-belt-stripes" ? verifiedBeltStripeCount(data.earnedStripes) : null;
  if (action === "set-belt-stripes" && (earnedStripes === null || data.confirmVerifiedStripes !== true)) {
    throw new HttpsError("invalid-argument","Confirm a verified belt stripe count from 0 through 4.");
  }
  const actor = await requireActiveStaff(auth.uid,COACH_STAFF_ROLES,"Active Coach or Admin required.");
  return db.runTransaction(async (tx) => {
    const live = (await tx.get(athleteRef)).data();
    if (!live) throw new HttpsError("not-found","Athlete not found.");
    requireCoachAthleteAccess(actor,live);
    const ref = awards.doc(award.id), existing = (await tx.get(ref)).data();
    if (adultAwardConflict(award, existing, live)) {
      throw new HttpsError("failed-precondition","Existing Adult rank award needs Coach review.");
    }
    if (existing && existing.state !== "earned" && existing.state !== "presented") {
      throw new HttpsError("failed-precondition","Existing award needs review.");
    }
    if (action === "set-belt-stripes") {
      const stripeTransition = collectedBeltStripeTransition(existing,award.id,earnedStripes);
      if (stripeTransition === "reject") throw new HttpsError("failed-precondition","Check and select the existing earned belt first.");
      if (stripeTransition === "conflict") throw new HttpsError("failed-precondition","A different stripe count is already recorded. Review it before changing anything.");
      if (stripeTransition === "save") {
        tx.update(ref,{earnedStripes,stripesVerifiedAt:FieldValue.serverTimestamp(),stripesVerifiedBy:actor.uid});
      }
      return {changed:stripeTransition === "save",state:existing?.state,earnedStripes};
    }
    const transition = collectedAwardTransition(existing?.state,action,award.kind);
    if (transition === "reject") throw new HttpsError("failed-precondition","Record the belt as earned first.");
    if (transition === "same") return {changed:false,state:existing?.state};
    if (transition === "present") {
      tx.update(ref,{state:"presented",presentedAt:FieldValue.serverTimestamp(),presentedBy:actor.uid});
      return {changed:true,state:"presented"};
    }

    let legacyBadgeId = "";
    if (award.kind === "badge") {
      const matches = legacyCollectedBadges(live).filter((b) => b.tier === award.tier &&
        b.rank.toLowerCase() === award.rank.toLowerCase());
      if (matches.some((b) => b.sport === award.sport)) return {changed:false,state:"earned"};
      const untagged = matches.filter((b) => !b.sport);
      if (untagged.length && data.linkLegacy !== true) {
        throw new HttpsError("failed-precondition","An older badge matches. Verify its sport and link it instead.");
      }
      if (data.linkLegacy === true) {
        if (untagged.length !== 1) throw new HttpsError("failed-precondition","No unique untagged badge matches.");
        const link = athleteRef.collection("collectedAwardLinks").doc(award.track + "_" + award.tier);
        if ((await tx.get(link)).exists) throw new HttpsError("already-exists","That older badge was already linked.");
        legacyBadgeId = untagged[0].id;
        tx.create(link,{awardId:award.id,linkedAt:FieldValue.serverTimestamp(),linkedBy:actor.uid});
      }
    }
    tx.create(ref,{...award,legacyBadgeId,state:"earned",recordedAt:FieldValue.serverTimestamp(),recordedBy:actor.uid});
    return {changed:true,state:"earned"};
  });
});
