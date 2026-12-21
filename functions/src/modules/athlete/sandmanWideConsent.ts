import {randomBytes, randomUUID} from "node:crypto";
import {getAuth} from "firebase-admin/auth";
import {FieldValue, getFirestore, type Firestore, type Transaction} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {guardianLinkDecision, guardianRelationshipQuery} from "../../services/guardianRelationship";
import {belongsToCaller, disciplineIdsOf, eligible} from "../../services/athleteLeaderboard";
import {ageVerifiedForSandmanWide, allowedConsentAction, consentView, CONSENT_VERSION, SPORTS, validApproval,
  type Consent, type ConsentAction} from "../../services/leaderboardConsentPolicy";

const POOL_LIMIT = 200;
const ID = /^F4_[A-Za-z0-9_-]{1,124}$/i;
const sportSet = new Set<string>(SPORTS);
const actions = new Set(["status", "request", "approve", "revoke"]);
const denied = () => new HttpsError("permission-denied", "Sandman-wide access denied.");
export const wideAvailable = () => process.env.SANDMAN_WIDE_LEADERBOARD_ENABLED === "true";
const consentEntries = (db: Firestore, sport: string) => db.collection("sandmanWideConsent").doc(sport).collection("entries");

async function linked(db: Firestore, parentUid: string, athleteId: string, tx?: Transaction) {
  const query = guardianRelationshipQuery(db, parentUid, athleteId);
  const result = await (tx ? tx.get(query) : query.get());
  // A legacy parentUid field can grant existing Parent reads, but cannot consent to new sharing.
  return guardianLinkDecision(result.docs.map(d => d.data())) === true;
}

const localDay = new Intl.DateTimeFormat("en-CA", {timeZone: "America/Los_Angeles",
  year: "numeric", month: "2-digit", day: "2-digit"});

async function ageEligible(db: Firestore, id: string, verifiedAdult = false, tx?: Transaction) {
  if (!ID.test(id)) return false;
  if (verifiedAdult) return true;
  const query = db.collection("intakes").where("approvedUid", "==", id).where("minted", "==", true)
    .select("status", "approved", "approvedAt", "dob").limit(6);
  const snapshot = await (tx ? tx.get(query) : query.get());
  if (snapshot.size > 5) return false;
  const birthDates = snapshot.docs.map(doc => doc.data())
    .filter(row => row.status === "approved" && row.approved === true && row.approvedAt != null)
    .map(row => row.dob);
  const calendar = Object.fromEntries(localDay.formatToParts().map(part => [part.type, part.value]));
  return ageVerifiedForSandmanWide(id, birthDates, false, `${calendar.year}-${calendar.month}-${calendar.day}`);
}

async function approved(db: Firestore, id: string, ownerUid: unknown, record?: Consent) {
  if (!record || !validApproval(record, ownerUid) || !record.approvedBy) return false;
  if (record.approvalKind === "guardian") {
    return await ageEligible(db, id) && linked(db, record.approvedBy, id);
  }
  try {
    const user = await getAuth().getUser(record.approvedBy);
    return !user.disabled && user.customClaims?.sandmanVerifiedAdult === true;
  } catch {
    return false;
  }
}

export const manageSandmanWideConsent = onCall(async ({auth, data}) => {
  if (!auth?.uid || auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new HttpsError("unauthenticated", "Sign in to manage Sandman-wide approval.");
  }
  if (!wideAvailable()) return {enabled: false};
  const athleteId = typeof data?.athleteId === "string" ? data.athleteId : "";
  const action = data?.action as ConsentAction;
  const sport = typeof data?.discipline === "string" ? data.discipline : "";
  if (/^F8_[A-Za-z0-9_-]{1,124}$/i.test(athleteId) && action === "status") return {enabled: false};
  const guardianList = action === "status" && data?.guardian === true && sport === "";
  if (!ID.test(athleteId) || !actions.has(action) || (!guardianList && !sportSet.has(sport))) {
    throw new HttpsError("invalid-argument", "Invalid Sandman-wide request.");
  }
  const db = getFirestore();
  const athleteRef = db.collection("athletes").doc(athleteId);
  const uid = auth.uid;
  if (guardianList) {
    const athlete = await athleteRef.get();
    if (!athlete.exists || !await linked(db, uid, athleteId)) throw denied();
    if (!await ageEligible(db, athleteId)) return {enabled: false};
    const row = athlete.data() ?? {};
    const ownerUid = typeof row.authUid === "string" ? row.authUid : athleteId;
    const sports = disciplineIdsOf(row).filter(s => sportSet.has(s));
    const entries = await Promise.all(sports.map(async discipline => {
      const record = (await consentEntries(db, discipline).doc(athleteId).get()).data() as Consent | undefined;
      const view = consentView(record, ownerUid);
      if (view.state === "approved" && !await approved(db, athleteId, ownerUid, record)) {
        return {discipline, ...view, state: "revoked"};
      }
      return {discipline, ...view};
    }));
    return {enabled: true, entries: entries.filter(e => e.state === "pending" || e.state === "approved")};
  }
  const recordRef = consentEntries(db, sport).doc(athleteId);
  if (action === "status") {
    const athlete = await athleteRef.get();
    const row = athlete.data() ?? {};
    if (!athlete.exists || !belongsToCaller({id: athleteId, data: row}, uid) || !disciplineIdsOf(row).includes(sport)) throw denied();
    if (!await ageEligible(db, athleteId, auth.token.sandmanVerifiedAdult === true)) return {enabled: false};
    const record = (await recordRef.get()).data() as Consent | undefined;
    const view = consentView(record, uid);
    const state = view.state === "approved" && !await approved(db, athleteId, uid, record) ? "revoked" : view.state;
    return {enabled: true, ...view, state, canSelfApprove: auth.token.sandmanVerifiedAdult === true};
  }

  return db.runTransaction(async tx => {
    const athlete = await tx.get(athleteRef);
    const row = {id: athleteId, data: athlete.data() ?? {}};
    const ownerUid = typeof row.data.authUid === "string" ? row.data.authUid : athleteId;
    const owner = athlete.exists && belongsToCaller(row, uid);
    const guardian = athlete.exists && !owner && await linked(db, uid, athleteId, tx);
    const adult = owner && auth.token.sandmanVerifiedAdult === true;
    const record = (await tx.get(recordRef)).data() as Consent | undefined;
    const current = record?.ownerUid === ownerUid ? record : undefined;
    if (!athlete.exists || !allowedConsentAction(action, current, {owner, linked: guardian, adult}, data?.requestId)
      || (action !== "revoke" && (!eligible(row) || !disciplineIdsOf(row.data).includes(sport)
        || !await ageEligible(db, athleteId, adult, tx)))) throw denied();

    if (action === "revoke") {
      if (current && current.state !== "revoked") {
        tx.set(recordRef, {state: "revoked", version: CONSENT_VERSION, ownerUid,
          alias: current.alias, requestId: current.requestId, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid});
      }
      return {enabled: true, state: "revoked"};
    }

    if (action === "request") {
      const liveApproval = current?.state === "approved" && validApproval(current, ownerUid)
        && (current.approvalKind === "verified-adult"
          ? adult
          : Boolean(current.approvedBy && await linked(db, current.approvedBy, athleteId, tx)));
      if (liveApproval || (current?.state === "pending" && current.version === CONSENT_VERSION)) {
        return {enabled: true, ...consentView(current, ownerUid), canSelfApprove: adult};
      }
      const next: Consent = {state: "pending", version: CONSENT_VERSION, ownerUid,
        alias: "Athlete " + randomBytes(6).toString("hex").toUpperCase(), requestId: randomUUID()};
      tx.set(recordRef, {...next, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid});
      return {enabled: true, ...consentView(next, ownerUid), canSelfApprove: adult};
    }

    const next: Consent = {...current!, state: "approved", approvedBy: uid,
      approvalKind: adult ? "verified-adult" : "guardian"};
    if (!validApproval(next, ownerUid)) throw denied();
    tx.set(recordRef, {...next, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid});
    return {enabled: true, ...consentView(next, ownerUid)};
  });
});

export async function sandmanWideRoster(db: Firestore, athleteId: string, callerUid: string, sport: string, fields: string[]) {
  if (!wideAvailable() || !ID.test(athleteId) || !sportSet.has(sport)) throw denied();
  const entries = consentEntries(db, sport);
  const owner = (await entries.doc(athleteId).get()).data() as Consent | undefined;
  if (!await approved(db, athleteId, callerUid, owner)) throw denied();

  const enrolled = await entries.where("state", "==", "approved").limit(POOL_LIMIT + 1).get();
  if (enrolled.size > POOL_LIMIT) throw new HttpsError("resource-exhausted", "Sandman-wide is temporarily unavailable.");
  const out: {id: string; data: FirebaseFirestore.DocumentData}[] = [];
  const rows = enrolled.docs.filter(doc => ID.test(doc.id));
  for (let i = 0; i < rows.length; i += 12) {
    const chunk = rows.slice(i, i + 12);
    const masked = fields.filter(f => !["publicName", "fullName", "name", "firstName", "lastName", "locationId", "academyId"].includes(f));
    const snapshots = await db.getAll(...chunk.map(r => db.collection("athletes").doc(r.id)),
      {fieldMask: [...new Set([...masked, "authUid"])]});
    const records = new Map(chunk.map(r => [r.id, r.data() as Consent]));
    const checked = await Promise.all(snapshots.map(async snapshot => {
      const data = snapshot.data();
      const record = records.get(snapshot.id);
      if (!data || !record || !await approved(db, snapshot.id, data.authUid ?? snapshot.id, record)) return null;
      return {id: snapshot.id, data: {...data, publicName: record.alias}};
    }));
    for (const row of checked) if (row) out.push(row);
  }
  // Recheck the requester before returning any other athlete's standings.
  const current = (await entries.doc(athleteId).get()).data() as Consent | undefined;
  if (!current || current.requestId !== owner?.requestId || !out.some(row => row.id === athleteId)
    || !await approved(db, athleteId, callerUid, current)) throw denied();
  return out;
}
