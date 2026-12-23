import { FieldValue, getFirestore, type DocumentData } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { OPERATIONAL_STAFF_ROLES, requireActiveStaff } from "../services/staffAuthorization";
import { isAcademyCompetition, requireCompetitionAcademy, requireSyntheticStaging } from "./competitionAcademy";
import { competitionAuditRole, normalizeCompetitionDiscipline } from "./competitionPolicy";

const db = getFirestore();

export const setCompetitionPublication = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
  requireSyntheticStaging(req);
  const actor = await requireActiveStaff(req.auth.uid, OPERATIONAL_STAFF_ROLES, "Active Coach, Management, or Admin access required.");
  const auditRole = competitionAuditRole(actor.role);
  const eventId = String(req.data?.eventId || "").trim();
  const rawYear = req.data?.seasonYear;
  const seasonYear = Number(rawYear);
  const rawProgram = req.data?.programScope;
  const programScope = normalizeCompetitionDiscipline(rawProgram);
  const requestedLocation = String(req.data?.locationId || "").trim();
  const academy = requireCompetitionAcademy(actor, requestedLocation);
  if (academy && requestedLocation && requestedLocation !== academy) {
    throw new HttpsError("permission-denied", "Schedule is outside the assigned academy.");
  }
  const locationId = academy || requestedLocation;
  const publicationStatus = String(req.data?.publicationStatus || "").trim().toLowerCase();
  if (eventId && !/^[a-z0-9][a-z0-9-]{2,159}$/.test(eventId)) {
    throw new HttpsError("invalid-argument", "Invalid eventId.");
  }
  if ((!eventId || rawYear != null) && (!Number.isInteger(seasonYear) || seasonYear < 2000 || seasonYear > 2200)
    || (!eventId || rawProgram != null) && !programScope) {
    throw new HttpsError("invalid-argument", "A valid seasonYear and programScope are required for schedule publication.");
  }
  if (!['draft', 'published'].includes(publicationStatus)) throw new HttpsError("invalid-argument", "publicationStatus must be draft or published.");
  function hasLocationAccess(event: DocumentData) {
    // A publication update affects the whole record and every location it serves.
    return isAcademyCompetition(event.locationIds, locationId);
  }

  function isEligible(event: DocumentData) {
    return event.eventType === "competition" && event.visibility === "internal" && event.status === "active"
      && (rawYear == null || Number(event.seasonYear) === seasonYear)
      && (!programScope || (Array.isArray(event.programScopes) && event.programScopes.includes(programScope)));
  }

  const updatedCount = await db.runTransaction(async (tx) => {
    const candidates = eventId
      ? [await tx.get(db.doc(`events/${eventId}`))]
      : (await tx.get(db.collection("events").where("eventType", "==", "competition"))).docs;
    const snapshots = candidates.filter((snap) => {
      const event = snap.data();
      if (!event || !isEligible(event)) return false;
      if (hasLocationAccess(event)) {
        if (event.synthetic !== true) throw new HttpsError("permission-denied", "Non-synthetic event in publication scope.");
        return true;
      }
      if (eventId) throw new HttpsError("permission-denied", "Event is outside the selected or authorized academy location.");
      return false;
    });
    if (!snapshots.length) throw new HttpsError("not-found", "No eligible competition events found.");
    if (snapshots.length > 450) throw new HttpsError("resource-exhausted", "Competition schedule is too large for one publication action.");
    const changes = snapshots.filter((snap) => snap.data()?.publicationStatus !== publicationStatus);
    for (const snap of changes) tx.update(snap.ref, {
      publicationStatus,
      publishedAt: publicationStatus === "published" ? FieldValue.serverTimestamp() : null,
      publishedBy: publicationStatus === "published" ? actor.uid : null,
      publishedByRole: publicationStatus === "published" ? auditRole : null,
      updatedBy: actor.uid,
      updatedByRole: auditRole,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return changes.length;
  });
  return { ok: true, eventId: eventId || null, seasonYear: eventId ? null : seasonYear, programScope: eventId ? null : programScope, publicationStatus, updatedCount };
});
