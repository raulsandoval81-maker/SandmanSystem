import {
  randomBytes,
} from "node:crypto";

import {
  HttpsError,
  onCall,
} from "firebase-functions/v2/https";

import {
  FieldValue,
  getFirestore,
} from "firebase-admin/firestore";

import {
  requireProposalStaffAccess,
  requireProposalLocationAccess,
} from "../proposals/proposalAccess";

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function normalizeAudience(value: unknown): string {
  return clean(value)
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

export const supersedeEnrollmentIntakeInvites =
  onCall(async (req) => {
    if (!req.auth) {
      throw new HttpsError(
        "unauthenticated",
        "You must be signed in to update enrollment intake handoffs."
      );
    }

    const proposalId =
      clean(req.data?.proposalId);

    const audience =
      normalizeAudience(
        req.data?.intakeAudience
      );

    if (!proposalId) {
      throw new HttpsError(
        "invalid-argument",
        "proposalId is required."
      );
    }

    if (
      audience !== "adult_athlete" &&
      audience !== "parent_guardian"
    ) {
      throw new HttpsError(
        "invalid-argument",
        "A valid intakeAudience is required."
      );
    }

    const staffAccess =
      await requireProposalStaffAccess(
        req.auth.uid
      );

    const db =
      getFirestore();

    const proposalRef =
      db.collection("proposals")
        .doc(proposalId);

    const proposalSnap =
      await proposalRef.get();

    if (!proposalSnap.exists) {
      throw new HttpsError(
        "not-found",
        `Proposal ${proposalId} was not found.`
      );
    }

    const proposal =
      proposalSnap.data() || {};

    const existingAthleteUid = clean(proposal.existingAthleteUid).toUpperCase();
    let existingAthleteName: string | null = null;
    if (existingAthleteUid) {
      const athlete = await db.collection("athletes").doc(existingAthleteUid).get();
      const athleteLocation = clean(athlete.get("locationId") || athlete.get("team.locationId"));
      if (!athlete.exists || athleteLocation !== clean(proposal.locationId)) {
        throw new HttpsError("failed-precondition", "The proposal's existing athlete link is no longer valid for this location.");
      }
      existingAthleteName = clean(athlete.get("fullName") || athlete.get("publicName") || athlete.get("name")) || null;
    }

    requireProposalLocationAccess(
      staffAccess,
      proposal.locationId
    );

    if (
      clean(proposal.status).toUpperCase() !==
      "PAID"
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Only paid proposals may update intake handoffs."
      );
    }

    const oppositeAudience =
      audience === "adult_athlete"
        ? "parent_guardian"
        : "adult_athlete";

    const historySnapshot =
      await proposalRef
        .collection("history")
        .get();

    const tokenIds =
      [...new Set(
        historySnapshot.docs
          .map((historyDoc) =>
            historyDoc.data() || {}
          )
          .filter((record) =>
            clean(record.event)
              .toUpperCase() ===
              "INTAKE_INVITE_CREATED" &&
            normalizeAudience(
              record.intakeAudience
            ) === oppositeAudience &&
            clean(record.intakeTokenId)
          )
          .map((record) =>
            clean(record.intakeTokenId)
          )
      )];

    let supersededCount = 0;

    for (const tokenId of tokenIds) {
      const tokenRef =
        db.collection("intakeTokens")
          .doc(tokenId);

      await db.runTransaction(
        async (tx) => {
          const tokenSnap =
            await tx.get(tokenRef);

          if (!tokenSnap.exists) {
            return;
          }

          const token =
            tokenSnap.data() || {};

          if (
            clean(token.proposalId) !==
              proposalId ||
            normalizeAudience(
              token.intakeAudience
            ) !== oppositeAudience ||
            clean(token.source)
              .toLowerCase() !==
              "management_enrollment" ||
            token.used === true
          ) {
            return;
          }

          tx.set(
            tokenRef,
            {
              used: true,
              status: "superseded",
              supersededAt:
                FieldValue.serverTimestamp(),
              supersededByAudience:
                audience,
              supersededBy:
                req.auth!.uid,
              updatedAt:
                FieldValue.serverTimestamp(),
            },
            { merge: true }
          );

          supersededCount += 1;
        }
      );
    }

    const rawPrefill =
      req.data?.prefill &&
      typeof req.data.prefill === "object" &&
      !Array.isArray(req.data.prefill)
        ? req.data.prefill as Record<string, unknown>
        : {};

    const prefill =
      Object.fromEntries(
        Object.entries(rawPrefill)
          .map(([key, value]) => [
            key,
            clean(value),
          ])
          .filter(([, value]) =>
            Boolean(value)
          )
      );

    const connectLeadId =
      clean(
        req.data?.connectLeadId
      ) || null;

    const tokenId =
      randomBytes(8)
        .toString("hex");

    const tokenRef =
      db.collection("intakeTokens")
        .doc(tokenId);

    const exp =
      Date.now() +
      48 * 60 * 60 * 1000;

    await tokenRef.set({
      createdAt:
        FieldValue.serverTimestamp(),
      updatedAt:
        FieldValue.serverTimestamp(),
      exp,
      used: false,
      status: "invited",
      mode: "new_athlete",
      intakeAudience:
        audience,
      intakeRoute:
        audience === "adult_athlete"
          ? "athlete"
          : "parent",
      existingAthleteUid,
      forTrack: null,
      forLane: null,
      requestedTrackCode: null,
      requestedDiscipline: null,
      existingAthleteName,
      proposalId,
      connectLeadId,
      locationId:
        clean(proposal.locationId),
      prefill,
      source:
        "management_enrollment",
      workflowVersion:
        "intake-v2",
      createdBy:
        req.auth.uid,
    });

    return {
      ok: true,
      proposalId,
      intakeAudience: audience,
      supersededCount,
      tokenId,
      exp,
    };
  });
