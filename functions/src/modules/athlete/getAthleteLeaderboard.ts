import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { BOARD_MODES, belongsToCaller, buildAthleteLeaderboard, disciplineIdsOf, eligible, scopeValue } from "../../services/athleteLeaderboard";

import {sandmanWideRoster} from "./sandmanWideConsent";

const boardFields = [
  "locationId", "academyId", "active", "rosterStatus", "isDev", "isTest", "devMode", "synthetic",
  "publicName", "fullName", "name", "firstName", "lastName",
  "disciplineIds", "disciplines", "activeDiscipline", "primaryDiscipline", "discipline", "art", "sport", "trackDiscipline",
  "track", "trackCode", "programTrack", "journey", "rank", "rankName", "tierName", "tier", "progressionTier",
  "stripeCount", "stripes", "xp", "currentTierXP", "lifetimeXp", "xpLifetime", "totalLifetimeXp",
  "lifetimeCombatXp", "lifetimeCombatByDiscipline", "lifetimeStrengthXp", "lifetimeHonorXp",
];

export const getAthleteLeaderboard = onCall(async request => {
  const auth = request.auth;
  if (!auth?.uid || auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new HttpsError("unauthenticated", "Athlete sign-in required.");
  }
  const input = request.data;
  const athleteId = typeof input?.athleteId === "string" ? input.athleteId : "";
  if (!/^F[48]_[A-Za-z0-9_-]{1,124}$/i.test(athleteId) || !BOARD_MODES.has(input.mode)
    || (input.view !== "tier" && input.view !== "overall")
    || typeof input.privateView !== "boolean"
    || typeof input.discipline !== "string" || input.discipline.length > 40
    || (input.scope !== undefined && input.scope !== "in-house" && input.scope !== "sandman-wide")) {
    throw new HttpsError("invalid-argument", "Invalid Leaderboard request.");
  }
  const db = getFirestore();
  const athletes = db.collection("athletes");
  const snapshot = await athletes.doc(athleteId).get();
  const data = snapshot.data();
  const owner = {id: snapshot.id, data: data ?? {}};
  const stageFixture = data?.synthetic === true && data.syntheticDataOnly === true &&
    process.env.GCLOUD_PROJECT === "sandman-combat-staging" && auth.token.aud === "sandman-combat-staging" && auth.token.synthetic === true &&
    auth.token.environment === "staging" && auth.uid === athleteId;
  if (!data || !belongsToCaller(owner, auth.uid) || !eligible(owner, stageFixture)) {
    throw new HttpsError("permission-denied", "Leaderboard athlete access denied.");
  }

  if (input.scope === "sandman-wide") {
    if (stageFixture || input.mode !== "progression" || !input.privateView
      || !disciplineIdsOf(data).includes(input.discipline)) {
      throw new HttpsError("permission-denied", "Sandman-wide is available only for opted-in sport Rank XP.");
    }
    const candidates = await sandmanWideRoster(db, athleteId, auth.uid, input.discipline, boardFields);
    return buildAthleteLeaderboard(owner, candidates, {
      mode: "progression", view: input.view, privateView: true, discipline: input.discipline, sandmanWide: true,
    });
  }

  const location = scopeValue(data.locationId);
  const academy = scopeValue(data.academyId);
  if (!location && !academy) throw new HttpsError("failed-precondition", "Leaderboard cohort is not assigned.");
  const query = location ? athletes.where("locationId", "==", location) : athletes.where("academyId", "==", academy);
  const roster = await query.select(...boardFields).get();
  return buildAthleteLeaderboard(owner, roster.docs.map(doc => ({id:doc.id,data:doc.data()})), {
    mode: input.mode, view: input.view, privateView: input.privateView, discipline: input.discipline,
  }, stageFixture);
});
