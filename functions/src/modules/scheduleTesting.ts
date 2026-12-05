import {
  onCall,
  HttpsError
} from "firebase-functions/v2/https";

import {
  getFirestore,
  FieldValue
} from "firebase-admin/firestore";

import {
  createTestingEvent
} from "./testing-events/createTestingEvent";

import {
  createParentSignal,
  PARENT_SIGNAL_TYPES
} from "./parent/createParentSignal";
import {
  COACH_STAFF_ROLES,
  requireActiveStaff,
  requireCoachAthleteAccess,
} from "../services/staffAuthorization";

import { assertMayScheduleTesting } from "../policy/testingEntryPolicy";

export const scheduleTesting = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
  const actor = await requireActiveStaff(req.auth.uid, COACH_STAFF_ROLES, "Active Coach access required.");
  const db = getFirestore();

  const uid =
    String(req.data?.uid || "").trim();

  const scheduledDate =
    String(req.data?.scheduledDate || "").trim();

  if (!uid) {
    throw new HttpsError(
      "invalid-argument",
      "Missing uid"
    );
  }

  if (!scheduledDate) {
    throw new HttpsError(
      "invalid-argument",
      "Missing scheduledDate"
    );
  }

  const athleteRef =
    db.collection("athletes").doc(uid);

  const athlete = await db.runTransaction(async tx => {
    const snap = await tx.get(athleteRef);
    if (!snap.exists) throw new HttpsError("not-found", "Athlete not found");
    const athlete = snap.data() || {};
    requireCoachAthleteAccess(actor, athlete);
    assertMayScheduleTesting(athlete.testing);
    tx.update(athleteRef, {
      "testing.state": "READY",
      "testing.preReadyState":
        athlete?.testing?.state || null,
      "testing.coachReady": true,
      "testing.scheduledDate": scheduledDate,
      "testing.scheduledAt":
        FieldValue.serverTimestamp(),
      "testing.coachReadyAt":
        FieldValue.serverTimestamp(),
      updatedAt:
        FieldValue.serverTimestamp(),
    });
    return athlete;
  });

  const athleteName =
    athlete.publicName ||
    athlete.fullName ||
    uid;

  const parentUid =
    athlete.parentUid || null;

  const eventPayload = {
    uid,
    type: "TEST_SCHEDULED" as const,
    tier: athlete.tier ?? null,
    parentUid,
    publicName: athleteName,
    scheduledDate,
  };

  await createTestingEvent(eventPayload);

  await createParentSignal({
    athleteId: uid,
    athleteName,
    type: PARENT_SIGNAL_TYPES.TEST_SCHEDULED,
    testingDate: scheduledDate,
    source: "scheduleTesting",
    sourceId: uid,
  });

  return {
    ok: true,
    uid,
    scheduledDate,
  };
});
