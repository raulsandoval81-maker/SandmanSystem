import { FieldValue, getFirestore, type DocumentData } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { OPERATIONAL_STAFF_ROLES, requireActiveStaff, staffHasLocation } from "../services/staffAuthorization";
import { competitionAuditRole, normalizeCompetitionDiscipline } from "./competitionPolicy";

const db = getFirestore();

export const setCompetitionPublication = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
  const actor = await requireActiveStaff(req.auth.uid, OPERATIONAL_STAFF_ROLES, "Active Coach, Management, or Admin access required.");
  const auditRole = competitionAuditRole(actor.role);
  const eventId = String(req.data?.eventId || "").trim();
  const rawYear = req.data?.seasonYear;
  const seasonYear = Number(rawYear);
  const rawProgram = req.data?.programScope;
  const programScope = normalizeCompetitionDiscipline(rawProgram);
  const locationId = String(req.data?.locationId || "").trim();
  const publicationStatus = String(req.data?.publicationStatus || "").trim().toLowerCase();
  const management = actor.role === "management";
  if (eventId && !/^[a-z0-9][a-z0-9-]{2,159}$/.test(eventId)) {
    throw new HttpsError("invalid-argument", "Invalid eventId.");
  }
  if ((!eventId || rawYear != null) && (!Number.isInteger(seasonYear) || seasonYear < 2000 || seasonYear > 2200)
    || (!eventId || rawProgram != null) && !programScope) {
    throw new HttpsError("invalid-argument", "A valid seasonYear and programScope are required for schedule publication.");
  }
  if (!['draft', 'published'].includes(publicationStatus)) throw new HttpsError("invalid-argument", "publicationStatus must be draft or published.");
  if (management && !eventId && !locationId) {
    throw new HttpsError("invalid-argument", "Select an academy location.");
  }
  if (management && locationId && !staffHasLocation(actor.staff, locationId)) {
    throw new HttpsError("permission-denied", "Academy location is outside staff scope.");
  }

  function hasLocationAccess(event: DocumentData) {
    const locations = event.locationIds;
    if (!locationId && !management) return true;
    // A publication update affects the whole record and every location it serves.
    return Array.isArray(locations) && locations.length === 1
      && (!locationId || locations[0] === locationId)
      && (!management || staffHasLocation(actor.staff, locations[0]));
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
      if (hasLocationAccess(event)) return true;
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
