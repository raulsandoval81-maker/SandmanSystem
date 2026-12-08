import { normalizeSpartanScheduleOverride } from "../../services/spartanDeliverySchedule";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { classifyAthlete, verifySpartanStrengthXp } from "../../services/authoritativeXpService";
import { requireAthleteProfileRead } from "../../services/athleteProfileReadAuthorization";
import { requireSpartanCoach, requireSpartanYouthEligibility, spartanLevel, spartanRefs, spartanSessionNumber } from "../../services/spartanSessions";

function sessionView(row: FirebaseFirestore.DocumentData | undefined) {
  if (!row) return null;
  const { status, track, sessionN, level, revision, evidence, feedback, awardedXp } = row;
  return { status, track, sessionN, level, revision: revision ?? null,
    evidence: evidence ?? "", feedback: feedback ?? "", awardedXp: awardedXp ?? null };
}

export const spartanSessionCall = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid || request.auth?.token.firebase?.sign_in_provider === "anonymous") {
    throw new HttpsError("unauthenticated", "Sign-in required.");
  }
  const data = request.data || {};
  const athleteId = typeof data.athleteId === "string" ? data.athleteId : "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(athleteId)) {
    throw new HttpsError("invalid-argument", "A valid Athlete ID is required.");
  }

  const db = getFirestore();
  if (data.action === "coach-schedule") {
    // This is a separate document: the XP transaction continues to own the
    // progress document and cannot overwrite a coach's delivery preference.
    const scheduleRef = spartanRefs(db, athleteId, 1).progress.parent.doc("scheduleOverride");
    return db.runTransaction(async tx => {
      const athlete = (await tx.get(db.doc(`athletes/${athleteId}`))).data();
      if (!athlete || (athlete.authUid ?? athleteId) === uid) {
        throw new HttpsError("permission-denied", "Coach authority is required.");
      }
      await requireSpartanCoach(tx, db, uid, athlete);
      if (data.schedule === undefined) {
        const current = (await tx.get(scheduleRef)).data();
        return { schedule: current ? {
          kind: current.kind, days: current.days ?? null, paused: current.paused ?? false,
          effectiveAt: current.effectiveAt,
        } : null };
      }
      const track = classifyAthlete(athlete, athleteId) === "F8" ? "f8" : "f4";
      const effectiveAt = Date.now();
      let setting: ReturnType<typeof normalizeSpartanScheduleOverride>;
      try {
        setting = normalizeSpartanScheduleOverride(data.schedule, track, effectiveAt);
      } catch (error) {
        throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid schedule.");
      }
      const record = setting ?? { kind: "default" as const, effectiveAt };
      tx.set(scheduleRef, { ...record, track, updatedBy: uid, updatedAt: FieldValue.serverTimestamp() });
      return { schedule: record };
    });
  }

  if (data.action === "load") {
    await requireAthleteProfileRead(request.auth, athleteId);
    const { progress } = spartanRefs(db, athleteId, 1);
    const nextSessionN = (await progress.get()).data()?.nextSessionN ?? 1;
    const numericSession = nextSessionN > 120 ? 120 : spartanSessionNumber(nextSessionN);
    const current = await spartanRefs(db, athleteId, numericSession).session.get();
    const previous = nextSessionN > 1 && nextSessionN <= 120
      ? await spartanRefs(db, athleteId, nextSessionN - 1).session.get() : null;
    return { nextSessionN, level: spartanLevel(numericSession), complete: nextSessionN > 120,
      session: sessionView(current.data()), lastVerified: sessionView(previous?.data()) };
  }

  if (!["assign", "submit", "revision", "approve"].includes(data.action)) {
    throw new HttpsError("invalid-argument", "Choose a supported Spartan action.");
  }
  const sessionN = spartanSessionNumber(data.sessionN);
  if (["approve", "revision"].includes(data.action)
    && (!Number.isSafeInteger(data.revision) || data.revision < 1)) {
    throw new HttpsError("invalid-argument", "Reload and review the current submission.");
  }
  if (data.action === "approve") {
    return verifySpartanStrengthXp(uid, athleteId, sessionN, data.verifiedMinutes, data.revision);
  }

  const refs = spartanRefs(db, athleteId, sessionN);
  return db.runTransaction(async tx => {
    const [athleteSnap, sessionSnap, progress] = await Promise.all([
      tx.get(db.doc(`athletes/${athleteId}`)), tx.get(refs.session), tx.get(refs.progress),
    ]);
    const athlete = athleteSnap.data();
    if (!athlete) throw new HttpsError("permission-denied", "Athlete access could not be verified.");
    const isAthlete = (athlete.authUid ?? athleteId) === uid;
    if (data.action === "submit") {
      if (!isAthlete) throw new HttpsError("permission-denied", "Athletes can submit only their own evidence.");
    } else {
      if (isAthlete) throw new HttpsError("permission-denied", "Coach authority is required.");
      await requireSpartanCoach(tx, db, uid, athlete);
    }
    const track = classifyAthlete(athlete, athleteId) === "F8" ? "f8" : "f4";
    if (track === "f8") requireSpartanYouthEligibility(athlete);
    if ((progress.data()?.nextSessionN ?? 1) !== sessionN) {
      throw new HttpsError("failed-precondition", "This is not the next Spartan session.");
    }
    const session = sessionSnap.data();
    const now = FieldValue.serverTimestamp();
    if (data.action === "assign") {
      if (session?.status === "assigned" && session.assignedBy === uid && session.track === track) {
        return { status: "assigned", idempotent: true };
      }
      if (session) throw new HttpsError("already-exists", "This session already has a record.");
      // Youth Spartan assignments require Coach supervision. Do not consume
      // or expand the legacy remote-conditioning allowance.
      tx.create(refs.session, { status: "assigned", track, sessionN, level: spartanLevel(sessionN),
        delivery: "coach-supervised", assignedAt: now, assignedBy: uid });
      return { status: "assigned" };
    }

    if (!session || session.track !== track) {
      throw new HttpsError("failed-precondition", "A matching Coach assignment is required.");
    }
    if (data.action === "revision") {
      const feedback = typeof data.feedback === "string" ? data.feedback.trim() : "";
      if (session.status !== "submitted" || session.revision !== data.revision || !feedback || feedback.length > 2000) {
        throw new HttpsError("failed-precondition", "A pending submission and Coach feedback are required.");
      }
      tx.update(refs.session, { status: "needs_revision", feedback, reviewedBy: uid, reviewedAt: now });
      return { status: "needs_revision" };
    }

    const evidence = typeof data.evidence === "string" ? data.evidence.trim() : "";
    if (!evidence || evidence.length > 4000) {
      throw new HttpsError("invalid-argument", "Describe the workout completed with your Coach.");
    }
    if (session.status === "submitted" && session.evidence === evidence && session.submittedBy === uid) {
      return { status: "submitted", revision: session.revision, idempotent: true };
    }
    if (!["assigned", "needs_revision"].includes(session.status)) {
      throw new HttpsError("failed-precondition", "This session is already submitted or verified.");
    }
    const revision = (session.revision ?? 0) + 1;
    tx.update(refs.session, { status: "submitted", revision, evidence, submittedAt: now, submittedBy: uid });
    return { status: "submitted", revision };
  });
});
