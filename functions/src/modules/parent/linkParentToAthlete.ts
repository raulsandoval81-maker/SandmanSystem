import { guardianActivationBlocked, guardianRelationshipQuery } from "../../services/guardianRelationship";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as admin from "firebase-admin";
import {
  OPERATIONAL_STAFF_ROLES,
  requireActiveStaff,
  requireCoachAthleteAccess,
  requireStaffLocation,
} from "../../services/staffAuthorization";

export const linkParentToAthlete = onCall(async (req) => {
  if (!req.auth) {
    throw new HttpsError("unauthenticated", "Staff sign-in required.");
  }

  const actor = await requireActiveStaff(
    req.auth.uid,
    OPERATIONAL_STAFF_ROLES,
    "Active Admin, Management, or Coach access required."
  );

  const db = getFirestore();
  const action = req.data?.action ?? "link";
  if (action !== "link" && action !== "revoke") {
    throw new HttpsError("invalid-argument", "Unknown Parent link action.");
  }
  if (action === "revoke" && actor.role !== "admin" && actor.role !== "management") {
    throw new HttpsError("permission-denied", "Only Admin or scoped Management can revoke Parent access.");
  }

  const athleteUid =
    String(req.data?.athleteUid || "").trim();

  const parentEmail =
    String(req.data?.parentEmail || "")
      .trim()
      .toLowerCase();

  if (!athleteUid || athleteUid.includes("/")) {
    throw new HttpsError("invalid-argument", "athleteUid required.");
  }

  if (!parentEmail) {
    throw new HttpsError("invalid-argument", "parentEmail required.");
  }

  const athleteSnap =
    await db.collection("athletes").doc(athleteUid).get();

  if (!athleteSnap.exists) {
    throw new HttpsError("not-found", "Athlete not found.");
  }

  const athlete =
    athleteSnap.data() || {};

  const athleteLocationId = String(
    athlete.locationId || ""
  ).trim();

  if (!athleteLocationId) {
    throw new HttpsError(
      "failed-precondition",
      "Athlete is missing canonical location ownership."
    );
  }

  if (actor.role === "management") {
    requireStaffLocation(
      actor,
      athleteLocationId,
      "This athlete is outside the Management staff member's authorized scope."
    );
  } else if (actor.role === "coach") {
    requireCoachAthleteAccess(
      actor,
      athlete,
      "This athlete is outside the Coach's authorized training scope."
    );
  } else if (actor.role !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "Active Admin, Management, or Coach access required."
    );
  }

  let parentUid: string | null = null;

  try {
    const user =
      await admin.auth().getUserByEmail(parentEmail);

    parentUid = user.uid;
  } catch (error) {
    if ((error as { code?: string }).code !== "auth/user-not-found") throw error;
  }
  if (action === "revoke" && !parentUid) {
    throw new HttpsError("not-found", "Parent account not found.");
  }

  const linkKey =
    String(parentUid || parentEmail)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_@.-]/g, "_");

  const linkId = action === "revoke" ? `${parentUid}_${athleteUid}` : `${linkKey}_${athleteUid}`;
  const linkRef = db.collection("parentAthleteLinks").doc(linkId);

  await db.runTransaction(async tx => {
    const latestAthlete = await tx.get(athleteSnap.ref);
    if (!latestAthlete.exists || String(latestAthlete.get("locationId") ?? "").trim() !== athleteLocationId) {
      throw new HttpsError("failed-precondition", "Athlete ownership changed.");
    }
    if (actor.role === "coach") {
      requireCoachAthleteAccess(actor, latestAthlete.data() ?? {}, "Athlete is outside Coach scope.");
    }
    const existing = await tx.get(linkRef);
    const existingData = existing.data();
    if (existingData && (existingData.athleteUid !== athleteUid ||
        (existingData.parentUid && existingData.parentUid !== parentUid))) {
      throw new HttpsError("failed-precondition", "Parent relationship key conflicts with an existing record.");
    }
    if (parentUid) {
      const linked = await tx.get(guardianRelationshipQuery(db, parentUid, athleteUid));
      if (action === "revoke") {
        if (linked.empty && latestAthlete.get("parentUid") !== parentUid) {
          throw new HttpsError("not-found", "Parent relationship not found.");
        }
        if (existingData?.status === "revoked" && existingData.revokedAt != null) return;
        // Both Firestore Rules and callable authorization recognize this
        // deterministic record even when the original link uses an email key.
        tx.set(linkRef, { parentUid, athleteUid, status: "revoked", role: "parent",
          revokedBy: actor.uid, revokedAt: FieldValue.serverTimestamp() }, { merge: true });
        return;
      }
      if (guardianActivationBlocked(linked.docs.map(link => link.data()))) {
        throw new HttpsError("permission-denied", "Parent access was revoked.");
      }
    }

    tx.set(linkRef,
      {
        athleteUid,
        athleteName:
          athlete.publicName ||
          athlete.fullName ||
          athlete.name ||
          athleteUid,

        parentUid,
        parentEmail,

        role: "parent",
        status: parentUid ? "active" : "pending",

        source: "coach_repair_link",
        updatedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });

  return {
    ok: true,
    linkId,
    athleteUid,
    parentEmail,
    parentUid,
    status: action === "revoke" ? "revoked" : parentUid ? "active" : "pending",
  };
});
