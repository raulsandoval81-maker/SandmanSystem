import { runHonorSubmission } from "../../services/honorSubmission";
import { normalizeSpartanScheduleOverride, resolveScheduledSpartanDelivery, spartanProgramCadence, spartanScheduleFromRecord } from "../../services/spartanDeliverySchedule";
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
  if (data.action === "honor-open" || data.action === "honor-submit") {
    return runHonorSubmission(db, uid, athleteId, data);
  }
  if (data.action === "coach-schedule") {
    // This is a separate document: the XP transaction continues to own the
    // progress document and cannot overwrite a coach's delivery preference.
    const scheduleRef = spartanRefs(db, athleteId, 1).progress.parent.doc("scheduleOverride");
    const auditRef = scheduleRef.collection("changes").doc();
    return db.runTransaction(async tx => {
      const athlete = (await tx.get(db.doc(`athletes/${athleteId}`))).data();
      if (!athlete || (athlete.authUid ?? athleteId) === uid) {
        throw new HttpsError("permission-denied", "Coach authority is required.");
      }
      await requireSpartanCoach(tx, db, uid, athlete);
      const track = classifyAthlete(athlete, athleteId) === "F8" ? "f8" : "f4";
      const [currentSnap, policySnap] = await Promise.all([
        tx.get(scheduleRef), tx.get(db.doc("spartanDeliverySettings/system")),
      ]);
      const currentDoc = currentSnap.data();
      const policy = policySnap.data();
      const programDefault = spartanProgramCadence(track, policy?.calendars?.[track]);
      const stored = spartanScheduleFromRecord(currentDoc);
      const current = stored?.endsAt !== undefined && stored.endsAt <= Date.now() ? null : stored;
      const priorChange = currentDoc?.schemaVersion === 2 ? {
        updatedBy: currentDoc.updatedBy ?? "", reason: currentDoc.reason ?? "",
      } : null;
      const response = (schedule: typeof current, lastChange = priorChange) => ({
        schedule,
        programDefault,
        limits: { minSessionsPerWeek: 1, maxSessionsPerWeek: track === "f8" ? 3 : 4 },
        lastChange,
      });
      if (data.schedule === undefined) return response(current);
      const reason = typeof data.reason === "string" ? data.reason.trim() : "";
      if (reason.length < 5 || reason.length > 500) {
        throw new HttpsError("invalid-argument", "Explain the cadence exception in 5–500 characters.");
      }
      const effectiveAt = Date.now();
      let setting: ReturnType<typeof normalizeSpartanScheduleOverride>;
      try {
        setting = normalizeSpartanScheduleOverride(data.schedule, track, effectiveAt);
      } catch (error) {
        throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid schedule.");
      }
      const record = setting ?? { kind: "default" as const, effectiveAt };
      const changedAt = FieldValue.serverTimestamp();
      // Replace the Spartan map so a cleared expiry cannot survive the next save.
      // Keep legacy top-level schedule fields for the separate Honor reader.
      tx.set(scheduleRef, { schemaVersion: 2, spartan: record, track, reason,
        updatedBy: uid, updatedAt: changedAt },
        { mergeFields: ["schemaVersion", "spartan", "track", "reason", "updatedBy", "updatedAt"] });
      tx.create(auditRef, { athleteId, lane: "spartan", track, reason, changedBy: uid,
        changedAt, previous: current ?? { kind: "default" }, next: record });
      return response(setting, { updatedBy: uid, reason });
    });
  }

  // Shared personal release calendar; authenticated owner only, no writes.
  if (data.action === "delivery-calendar") {
    return db.runTransaction(async tx => {
      const athlete = (await tx.get(db.doc(`athletes/${athleteId}`))).data();
      if (!athlete || (athlete.authUid ?? athleteId) !== uid) {
        throw new HttpsError("permission-denied", "Athletes may read only their own calendar.");
      }
      const track = classifyAthlete(athlete, athleteId) === "F8" ? "f8" : "f4";
      const [settingSnap, policySnap] = await Promise.all([
        tx.get(spartanRefs(db, athleteId, 1).progress.parent.doc("scheduleOverride")),
        tx.get(db.doc("spartanDeliverySettings/system")),
      ]);
      const setting = settingSnap.data();
      const policy = policySnap.data();
      if (policy?.enabled !== true || !Number.isSafeInteger(policy.enabledAt)) return { enabled: false };
      const programDefault = spartanProgramCadence(track, policy?.calendars?.[track]);
      return { enabled: true, enabledAt: policy.enabledAt,
        days: programDefault,
        override: spartanScheduleFromRecord(setting),
        programDefault };
    });
  }

  // Owner-only delivery is intentionally distinct from coach/parent review.
  if (data.action === "delivery") {
    return db.runTransaction(async tx => {
      const athlete = (await tx.get(db.doc(`athletes/${athleteId}`))).data();
      if (!athlete || (athlete.authUid ?? athleteId) !== uid) {
        throw new HttpsError("permission-denied", "Athletes may open only their own workout.");
      }
      const program = classifyAthlete(athlete, athleteId);
      const track = program === "F8" ? "f8" : "f4";
      const base = spartanRefs(db, athleteId, 1);
      const records = base.progress.parent;
      const [progressSnap, cursorSnap, settingSnap, policySnap] = await Promise.all([
        tx.get(base.progress), tx.get(records.doc("deliveryProgress")), tx.get(records.doc("scheduleOverride")),
        tx.get(db.doc("spartanDeliverySettings/system")),
      ]);
      const nextReviewN = progressSnap.data()?.nextSessionN ?? 1;
      const n = Math.max(nextReviewN, cursorSnap.data()?.nextWorkoutN ?? 1);
      if (!Number.isSafeInteger(n) || n < 1 || n > 121) throw new HttpsError("failed-precondition", "Invalid Spartan progression.");
      const ref = n <= 120 ? spartanRefs(db, athleteId, n).session : null;
      const [currentSnap, previousSnap, reviewSnap] = await Promise.all([
        ref ? tx.get(ref) : Promise.resolve(null),
        n > 1 ? tx.get(spartanRefs(db, athleteId, n - 1).session) : Promise.resolve(null),
        nextReviewN < n ? tx.get(spartanRefs(db, athleteId, nextReviewN).session) : Promise.resolve(null),
      ]);
      const current = currentSnap?.data();
      const previous = previousSnap?.data();
      const policy = policySnap.data();
      // Explicit release activation, no implicit enrollment or retroactive assignment.
      const active = athlete.active !== false && String(athlete.rosterStatus ?? "").toLowerCase() !== "suspended";
      let eligible = active && track === "f8";
      if (eligible) {
        try { requireSpartanYouthEligibility(athlete); } catch { eligible = false; }
      }
      if (active && track === "f4" && (/^F4_/i.test(athleteId) || program === "ADULT")) {
        const primary = String(athlete.primaryDiscipline ?? athlete.discipline ?? athlete.art ?? athlete.sport ?? athlete.activeDiscipline ?? "").trim().toLowerCase();
        const nested = athlete.disciplines?.[primary];
        const progression = nested ?? athlete;
        const stripes = Number(progression.stripeCount ?? progression.stripesEarned ?? progression.stripes ?? 0);
        eligible = !!primary && String(progression.state ?? progression.status ?? "").toLowerCase() !== "suspended" &&
          (athlete.unlocks?.strength === true || stripes >= (athlete.legacyAthlete === true || athlete.legacy === true ? 2 : 1));
      }
      const firstSubmittedAt = previous?.firstSubmittedAt?.toMillis?.() ?? previous?.submittedAt?.toMillis?.();
      const decision = resolveScheduledSpartanDelivery({
        now:Date.now(), track, eligible, supervisedDelivery:true,
        sessionCount:120, nextWorkoutN:n,
        policy:policy?.enabled === true ? { enabledAt:policy.enabledAt,
          calendars:{f8:spartanProgramCadence("f8",policy?.calendars?.f8),
            f4:spartanProgramCadence("f4",policy?.calendars?.f4)} } : undefined,
        override:spartanScheduleFromRecord(settingSnap.data()),
        current:current as any, previous:previous ? {...previous,firstSubmittedAt} as any : undefined,
      });
      const review = reviewSnap?.data() ?? (nextReviewN === n ? current : undefined);
      const revisionSession = eligible && review?.status === "needs_revision" &&
        review.track === track && review.sessionN === nextReviewN ? sessionView(review) : null;
      const state = {nextSessionN:n,level:spartanLevel(Math.min(n, 120)),complete:n === 121,
        session:sessionView(current),revisionSession,delivery:decision};
      // Reopening prior evidence is read-only and must not open the following workout.
      if (!ref || revisionSession || decision.state !== "ready" || data.open !== true) return state;
      const row = {status:"assigned",track,sessionN:n,level:spartanLevel(n),
        delivery:"coach-supervised",assignedAt:FieldValue.serverTimestamp(),assignedBy:"scheduled-delivery"};
      tx.create(ref,row);
      return {...state,session:sessionView(row)};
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
    const cursorRef = refs.progress.parent.doc("deliveryProgress");
    const [athleteSnap, sessionSnap, progress, cursor, policy] = await Promise.all([
      tx.get(db.doc(`athletes/${athleteId}`)), tx.get(refs.session), tx.get(refs.progress), tx.get(cursorRef), tx.get(db.doc("spartanDeliverySettings/system")),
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
    const reviewN = progress.data()?.nextSessionN ?? 1;
    const workoutN = Math.max(reviewN,cursor.data()?.nextWorkoutN ?? 1);
    const permitted = data.action === "submit" ? (sessionN === workoutN || (sessionN >= reviewN && sessionN < workoutN && ["submitted","needs_revision"].includes(sessionSnap.data()?.status))) : sessionN === reviewN;
    if (!permitted) {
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
    if (session.status === "needs_revision") {
      if (data.revision !== session.revision || !Number.isSafeInteger(session.revision) || session.revision < 1) {
        throw new HttpsError("failed-precondition", "Reload the coach-requested revision before resubmitting.");
      }
      tx.create(refs.session.collection("revisions").doc(String(session.revision)), session);
    }
    const revision = (session.revision ?? 0) + 1;
    tx.update(refs.session, { status: "submitted", revision, evidence, submittedAt: now, submittedBy: uid,
      ...(session.status === "assigned"
        ? { firstSubmittedAt: now }
        : !session.firstSubmittedAt && session.submittedAt ? { firstSubmittedAt: session.submittedAt } : {}) });
    if (session.status === "assigned" && sessionN === workoutN && (policy.data()?.enabled === true || cursor.exists)) tx.set(cursorRef,{nextWorkoutN:sessionN+1,updatedAt:now});
    return { status: "submitted", revision };
  });
});
