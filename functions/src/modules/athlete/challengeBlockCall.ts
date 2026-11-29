import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { classifyAthlete } from "../../services/authoritativeXpService";
import { challengeHonorIdentity, challengePillars, evaluateChallengeBlock } from "../../services/challengeBlock";
import { requireSpartanCoach, spartanRefs } from "../../services/spartanSessions";

export const challengeBlockCall = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid || request.auth?.token.firebase?.sign_in_provider === "anonymous") {
    throw new HttpsError("unauthenticated", "Sign-in required.");
  }
  const input = request.data || {};
  const athleteId = typeof input.athleteId === "string" ? input.athleteId : "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(athleteId)) throw new HttpsError("invalid-argument", "Valid Athlete ID required.");
  if (!["load", "record-honor"].includes(input.action)) throw new HttpsError("invalid-argument", "Unknown Challenge action.");

  const db = getFirestore();
  const submissions = db.doc(`laneSubmissions/${athleteId}`);
  const honorEvidence = submissions.collection("challengeHonorCompletions");
  const pointer = honorEvidence.doc("latest");
  return db.runTransaction(async tx => {
    const athlete = (await tx.get(db.doc(`athletes/${athleteId}`))).data();
    if (!athlete) throw new HttpsError("permission-denied", "Athlete access denied.");
    const self = (athlete.authUid ?? athleteId) === uid;
    if (input.action === "load" && !self) {
      throw new HttpsError("permission-denied", "Only the Athlete can load Challenge access.");
    }
    if (input.action === "record-honor") {
      if (self) throw new HttpsError("permission-denied", "A Coach must confirm Honor evidence.");
      await requireSpartanCoach(tx, db, uid, athlete);
    }
    const base = classifyAthlete(athlete, athleteId);
    const required = challengePillars(athlete, base === "F8");
    if (input.action === "load") {
      const { progress } = spartanRefs(db, athleteId, 1);
      const [progressSnap, honorSnap] = await Promise.all([tx.get(progress), tx.get(pointer)]);
      const next = progressSnap.data()?.nextSessionN ?? 1;
      const [last, upcoming] = await Promise.all([
        next > 1 ? tx.get(spartanRefs(db, athleteId, next - 1).session) : null,
        next <= 120 ? tx.get(spartanRefs(db, athleteId, next).session) : null,
      ]);
      const previous = last?.data();
      const receipt = previous?.status === "approved" && typeof previous.awardReceiptId === "string"
        ? (await tx.get(db.collection("xpAwardReceipts").doc(previous.awardReceiptId))).data() : null;
      return evaluateChallengeBlock(required, {
        strength: receipt && receipt.uid === athleteId && receipt.kind === "STRENGTH"
          && receipt.source === "spartan-coach-verification"
          && receipt.awardIdentity === `spartan-strength:spartan-session-${next - 1}`
          ? previous?.verifiedAt : undefined,
        honor: honorSnap.data()?.verifiedAt,
      }, Date.now(), Boolean(upcoming?.exists));
    }

    const identity = challengeHonorIdentity(input.submissionKey);
    if (!identity || typeof input.reviewedBody !== "string" || !input.reviewedBody.trim()
      || input.reviewedBody.length > 16000) {
      throw new HttpsError("invalid-argument", "Reviewed Honor lesson evidence is required.");
    }
    if (!required.includes("honor")) throw new HttpsError("failed-precondition", "Honor is locked.");
    const completion = honorEvidence.doc(identity.key);
    const [saved, submissionSnap, archiveSnap, latest] = await Promise.all([
      tx.get(completion), tx.get(submissions), tx.get(db.doc(`laneHistory/${athleteId}__${identity.key}`)), tx.get(pointer),
    ]);
    if (saved.exists) return { recorded: true, idempotent: true };
    const entry = submissionSnap.data()?.[identity.key];
    const archive = archiveSnap.data();
    if (entry?.lane !== "honor" || entry.athleteUid !== athleteId
      || entry.segmentId !== identity.segmentId || entry.sessionN !== identity.sessionN
      || !["pending", "closed"].includes(entry.status)
      || entry.body !== input.reviewedBody || !(entry.submittedAt instanceof Timestamp)
      || archive?.status !== "closed" || archive.lane !== "honor"
      || archive.sourceAthleteId !== athleteId || archive.athleteId !== athleteId
      || archive.sourceKey !== identity.key || archive.submissionText !== entry.body
      || !(archive.submittedAt instanceof Timestamp) || !archive.submittedAt.isEqual(entry.submittedAt)
      || !(archive.closedAt instanceof Timestamp)
      || archive.closedAt.toMillis() < archive.submittedAt.toMillis()
      || archive.closedAt.toMillis() > Date.now()) {
      throw new HttpsError("failed-precondition", "The reviewed submission and Coach archive do not match.");
    }
    const verifiedAt = archive.closedAt;
    tx.create(completion, { ...identity, verifiedBy: uid, verifiedAt });
    if ((latest.data()?.verifiedAt?.toMillis() ?? 0) < verifiedAt.toMillis()) {
      tx.set(pointer, { sourceKey: identity.key, verifiedAt });
    }
    return { recorded: true, idempotent: false };
  });
});
