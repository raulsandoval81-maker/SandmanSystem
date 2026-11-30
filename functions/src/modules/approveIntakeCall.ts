import { requireVerifiedCashCheckIntakePayment } from "../enrollment/requireVerifiedCashCheckIntakePayment";
import {
  onCall,
  HttpsError,
} from "firebase-functions/v2/https";
import {
  getFirestore,
  FieldValue,
} from "firebase-admin/firestore";
import admin from "firebase-admin";

import { sendParentWelcomeEmail } from "./sendParentWelcomeEmail";
import {
  MANAGEMENT_STAFF_ROLES,
  requireActiveStaff,
  requireStaffLocation,
} from "../services/staffAuthorization";

if (!admin.apps.length) {
  admin.initializeApp();
}

export const approveIntakeCall = onCall(async (req) => {
  if (!req.auth) {
    throw new HttpsError(
      "unauthenticated",
      "Sign-in required"
    );
  }

  const db = getFirestore();

  const actor = await requireActiveStaff(
    req.auth.uid,
    MANAGEMENT_STAFF_ROLES,
    "Active Management access required"
  );

  const { intakeId, approvedUid, note } = req.data || {};

  if (!intakeId || !approvedUid) {
    throw new Error("missing fields");
  }

  const intakeRef =
    db.collection("intakes").doc(String(intakeId));

  const intakeSnap =
    await intakeRef.get();

  if (!intakeSnap.exists) {
    throw new HttpsError("not-found", "Intake not found.");
  }

  const intake = intakeSnap.data() || {};
  requireStaffLocation(actor, intake.locationId, "This intake is outside your authorized location scope.");
  const normalizedApprovedUid = String(approvedUid).trim().toUpperCase();
  const assignedExistingUid = String(intake.existingAthleteUid || "").trim().toUpperCase();
  if (assignedExistingUid && normalizedApprovedUid !== assignedExistingUid) {
    throw new HttpsError("failed-precondition", "This intake is assigned to a different verified athlete.");
  }
  const athleteSnap = await db.collection("athletes").doc(normalizedApprovedUid).get();
  const athleteLocation = String(athleteSnap.get("locationId") || athleteSnap.get("team.locationId") || "").trim();
  if (!athleteSnap.exists || athleteLocation !== String(intake.locationId || "").trim()) {
    throw new HttpsError("failed-precondition", "The existing athlete was not found at this intake location.");
  }

  const parentEmail =
    String(intake.parent?.email || "")
      .trim()
      .toLowerCase();

  let parentUid = "";

  if (parentEmail) {
    try {
      const user =
        await admin.auth().getUserByEmail(parentEmail);

      parentUid = user.uid;
    } catch {
      parentUid = "";
    }
  }

  await db.runTransaction(async (tx) => {
    const latest = await tx.get(intakeRef);
    if (!latest.exists) throw new HttpsError("not-found", "Intake not found.");
    const current = latest.data() || {};
    requireStaffLocation(actor, current.locationId, "This intake is outside your authorized location scope.");
    const currentAssignedUid = String(current.existingAthleteUid || "").trim().toUpperCase();
    if (currentAssignedUid && currentAssignedUid !== normalizedApprovedUid) {
      throw new HttpsError("failed-precondition", "This intake's verified athlete assignment changed.");
    }
    const currentAthlete = await tx.get(db.collection("athletes").doc(normalizedApprovedUid));
    const currentAthleteLocation = String(currentAthlete.get("locationId") || currentAthlete.get("team.locationId") || "").trim();
    if (!currentAthlete.exists || currentAthleteLocation !== String(current.locationId || "").trim()) {
      throw new HttpsError("failed-precondition", "The existing athlete changed or is no longer at this intake location.");
    }
    await requireVerifiedCashCheckIntakePayment(db, tx, current);
    tx.update(intakeRef, {
      status: "approved",
      approvedUid: normalizedApprovedUid,
      approvedAt: FieldValue.serverTimestamp(),
      note: note || null,
      linkedParentUid: parentUid || null,
      parentLinked: !!parentUid,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  if (parentUid) {
    await db
      .collection("parentAthleteLinks")
      .doc(`${parentUid}_${normalizedApprovedUid}`)
      .set(
        {
          parentUid,
          athleteUid: normalizedApprovedUid,
          status: "active",
          intakeId,
          source: "approve_intake_existing_athlete",
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

    await db.collection("parents").doc(parentUid).set(
      {
        uid: parentUid,
        email: parentEmail,
        athleteUid: normalizedApprovedUid,
        primaryAthleteUid: normalizedApprovedUid,
        status: "active",
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  //
  // Parent Welcome Email
  //

  let welcomeEmailSent = false;
  let welcomeEmailError: string | null = null;

  if (parentEmail) {
    try {
      await sendParentWelcomeEmail({
        parentEmail,

        parentName:
          intake.parent?.name ||
          intake.parentName ||
          "",

        athleteName:
          intake.athlete?.name ||
          intake.athleteName ||
          "",

        athleteUid:
          normalizedApprovedUid,

        lang:
          intake.lang === "es" ||
          intake.language === "es" ||
          intake.languagePreference === "es" ||
          intake.parent?.lang === "es" ||
          intake.parent?.language === "es" ||
          intake.parent?.languagePreference === "es"
            ? "es"
            : "en",
      });

      welcomeEmailSent = true;

      await intakeRef.update({
        welcomeEmailStatus: "sent",
        welcomeEmailSentAt:
          FieldValue.serverTimestamp(),
        welcomeEmailError: null,
      });
    } catch (err) {
      welcomeEmailError =
        err instanceof Error
          ? err.message
          : String(err);

      console.error(
        "[approveIntakeCall] Parent welcome email failed:",
        welcomeEmailError
      );

      await intakeRef.update({
        welcomeEmailStatus: "failed",
        welcomeEmailError,
      });
    }
  }

  return {
    ok: true,
    intakeId,
    approvedUid: normalizedApprovedUid,
    parentLinked: !!parentUid,
    parentUid: parentUid || null,
    welcomeEmailSent,
    welcomeEmailError,
  };
});
