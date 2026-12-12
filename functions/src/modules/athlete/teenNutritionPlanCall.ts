import { randomUUID } from "node:crypto";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { getFirestore, type Firestore, type Transaction } from "firebase-admin/firestore";
import { activeGuardianRecipients, guardianLinkDecision, guardianRelationshipQuery } from "../../services/guardianRelationship";
import { requireSpartanCoach } from "../../services/spartanSessions";
import { applyTeenPlanReply, belongsToCurrentTeenOwner, canUseTeenPlanRole, eligibleTeen, isTeenPlanGoal, planStatus, type TeenPlanRequest } from "../../services/teenNutritionPlanPolicy";

function pacificDay() {
  const parts = new Intl.DateTimeFormat("en-US", {timeZone:"America/Los_Angeles", year:"numeric",
    month:"2-digit", day:"2-digit"}).formatToParts(new Date());
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
}
const deny = () => new HttpsError("permission-denied", "Teen plan request access denied.");
async function hasActiveGuardian(tx: Transaction, db: Firestore, uid: string, athleteId: string) {
  const records = await tx.get(guardianRelationshipQuery(db, uid, athleteId));
  // Nutrition proposals require a verified active link; no fallback to legacy fields.
  return guardianLinkDecision(records.docs.map(doc => doc.data())) === true;
}
export const teenNutritionPlanCall = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid || request.auth?.token.firebase?.sign_in_provider === "anonymous")
    throw new HttpsError("unauthenticated", "Sign-in required.");
  const {action, role, athleteId, goal, requestId, reply} = request.data ?? {};
  if (typeof athleteId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(athleteId) ||
      !["coach","guardian","athlete"].includes(role) ||
      !["load","propose","respond"].includes(action))
    throw new HttpsError("invalid-argument", "Choose a supported plan request action.");
  if ((action === "propose" && (role !== "coach" || !isTeenPlanGoal(goal))) ||
      (action === "respond" && (role === "coach" || typeof requestId !== "string" ||
        !["accept","decline"].includes(reply))))
    throw new HttpsError("invalid-argument", "Choose a supported plan request action.");

  const db = getFirestore();
  return db.runTransaction(async tx => {
    const athlete = (await tx.get(db.collection("athletes").doc(athleteId))).data();
    if (!athlete) throw deny();
    const ownerUid = athlete.authUid == null ? athleteId : athlete.authUid;
    if (typeof ownerUid !== "string" || !ownerUid) throw deny();
    const linked = role === "guardian" && await hasActiveGuardian(tx, db, uid, athleteId);
    if (!canUseTeenPlanRole(role, uid, ownerUid, linked)) throw deny();
    if (role === "coach") await requireSpartanCoach(tx, db, uid, athlete);
    if (!eligibleTeen(athlete, pacificDay())) {
      if (action === "load") return { eligible:false, plan:null };
      throw new HttpsError("failed-precondition", "A verified age of 14 to 17 is required.");
    }

    const ref = db.collection("teenNutritionPlanRequests").doc(athleteId);
    const stored = belongsToCurrentTeenOwner((await tx.get(ref)).data() as TeenPlanRequest | undefined, ownerUid);
    if (stored && role === "coach" && stored.coachUid !== uid && planStatus(stored) === "pending")
      throw deny();
    let plan = stored ?? null;
    // Recheck the guardian before every read or response so revoked consent
    // does not complete a proposal, even between two separate responses.
    if (plan?.guardianAcceptedUid && !(await hasActiveGuardian(tx, db, plan.guardianAcceptedUid, athleteId)))
      plan = {...plan, guardianAcceptedUid:null};
    if (action === "propose") {
      if (plan && planStatus(plan) === "pending")
        throw new HttpsError("failed-precondition", "A plan request is already pending.");
      const links = await tx.get(db.collection("parentAthleteLinks").where("athleteUid", "==", athleteId));
      if (!activeGuardianRecipients(links.docs.map(doc => doc.data())).some(parentUid => parentUid !== athlete.authUid && parentUid !== athleteId && parentUid !== uid))
        throw new HttpsError("failed-precondition", "Link an active parent before proposing a teen plan.");
      plan = { requestId:randomUUID(), goal, coachUid:uid, athleteOwnerUid:ownerUid, athleteAccepted:false, guardianAcceptedUid:null, declined:false };
      tx.set(ref, plan);
    }
    if (action === "respond") {
      if (plan?.coachUid === uid) throw deny();
      const next = plan && applyTeenPlanReply(plan, requestId, role, uid, reply);
      if (!next) throw new HttpsError("failed-precondition", "This request is no longer available to answer.");
      plan = next;
      tx.set(ref, plan);
    }
    if (plan && role === "coach" && plan.coachUid !== uid) plan = null;
    return { eligible:true, plan: plan ? {
      requestId:plan.requestId, goal:plan.goal, status:planStatus(plan),
      athleteAccepted:plan.athleteAccepted, guardianAccepted:Boolean(plan.guardianAcceptedUid),
      canRespond: role !== "coach" && plan.coachUid !== uid && planStatus(plan) === "pending" &&
        (role === "guardian" ? !plan.guardianAcceptedUid : !plan.athleteAccepted),
    } : null };
  });
});
