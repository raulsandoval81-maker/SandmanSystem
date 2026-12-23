import { normalizeCompetitionReview } from "./competitionStage1Review";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { OPERATIONAL_STAFF_ROLES, requireActiveStaff, staffHasLocation } from "../services/staffAuthorization";
import { competitionAuditRole, competitionEventId, normalizeCompetitionEvent } from "./competitionPolicy";

const db = getFirestore();

function timestamp(value: unknown): Timestamp | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value as string | number);
  if (Number.isNaN(date.getTime())) throw new HttpsError("invalid-argument", "Invalid competition date/time.");
  return Timestamp.fromDate(date);
}

export const upsertCompetitionEvent = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
  const owner = await requireActiveStaff(req.auth.uid, OPERATIONAL_STAFF_ROLES, "Active Coach, Management, or Admin access required.");
  const auditRole = competitionAuditRole(owner.role);
  let event;
  try { event = normalizeCompetitionEvent(req.data || {}); }
  catch (error) { throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid competition event."); }
  if (!/^[a-z0-9][a-z0-9-]{2,159}$/.test(event.eventId)) throw new HttpsError("invalid-argument", "Invalid eventId.");
  const createOnly = req.data?.createOnly === true;
  if (createOnly && (req.data?.eventId || !["dual-meet", "league-round-robin"].includes(event.competitionFormat || ""))) {
    throw new HttpsError("invalid-argument", "A quick draft requires a canonical new dual or league round robin.");
  }
  const ref = db.doc(`events/${event.eventId}`);
  let savedPublicationStatus = "draft";
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (createOnly && snap.exists) {
      throw new HttpsError("already-exists", "This meet already exists. Find it on the schedule instead.");
    }
    const existing = snap.data() || {};
    if (!snap.exists && event.eventId !== competitionEventId(event.name, event.startDate)) {
      throw new HttpsError("invalid-argument", "New competition eventId must use the canonical name/date identity.");
    }
    if (snap.exists && existing.eventType && existing.eventType !== "competition") {
      throw new HttpsError("failed-precondition", "This eventId belongs to another event type.");
    }
    const format = existing.competitionFormat || event.competitionFormat;
    if (format === "dual-meet" || format === "league-round-robin" || event.competitionFormat === "dual-meet" || event.competitionFormat === "league-round-robin") {
      if (existing.competitionFormat && event.competitionFormat && existing.competitionFormat !== event.competitionFormat) {
        throw new HttpsError("failed-precondition", "The event already has an assigned format.");
      }
      const locations = snap.exists ? existing.locationIds || [] : event.locationIds;
      if (owner.role !== "admin" && ((locations.length && !locations.some((id: string) => staffHasLocation(owner.staff, id)))
        || (snap.exists && !locations.length && existing.createdBy !== owner.uid))) {
        throw new HttpsError("permission-denied", "Event outside staff ownership.");
      }
      if (snap.exists) {
        event.locationIds = locations;
        event.teamIds = existing.teamIds || [];
      }
      if (format !== "regular") {
        // Older scheduler clients can omit the format on edit.
        normalizeCompetitionEvent({ ...event, competitionFormat: format });
      }
    }
    // Saving event details never publishes them. Existing publication state is
    // preserved; new records are always drafts until the explicit publish call.
    const publicationStatus = snap.exists ? String(existing.publicationStatus || "draft") : "draft";
    savedPublicationStatus = publicationStatus;
    // The approved review is a metadata-only extension of the existing authorized save path.
    // Never accept review data for a new event, another academy or another sport.
    let competitionReview;
    if (req.data?.competitionReview !== undefined) {
      if (!snap.exists || existing.eventType !== "competition" ||
        !Array.isArray(existing.locationIds) || existing.locationIds.length !== 1 ||
        existing.locationIds[0] !== "santa-ynez-valley" ||
        (owner.role !== "admin" && !staffHasLocation(owner.staff, "santa-ynez-valley"))) {
        throw new HttpsError("permission-denied", "Competition review requires authorized ownership of the existing event.");
      }
      if (existing.disciplineId !== "wrestling" || existing.visibility !== "internal" ||
        event.name !== existing.name || event.startDate !== existing.startDate ||
        event.endDate !== existing.endDate || event.locationName !== existing.locationName ||
        event.seasonYear !== existing.seasonYear || event.status !== existing.status ||
        event.disciplineId !== existing.disciplineId ||
        JSON.stringify(event.programScopes) !== JSON.stringify(existing.programScopes) ||
        JSON.stringify(event.locationIds) !== JSON.stringify(existing.locationIds) ||
        JSON.stringify(event.teamIds) !== JSON.stringify(existing.teamIds || [])) {
        throw new HttpsError("failed-precondition", "Save the reviewed metadata separately without changing event identity or scope.");
      }
      try { competitionReview = normalizeCompetitionReview(req.data.competitionReview, event); }
      catch (error) { throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid competition review."); }
    }
    tx.set(ref, {
      ...event,
      ...(competitionReview !== undefined ? { competitionReview } : {}),
      publicationStatus,
      publishedAt: existing.publishedAt || null,
      publishedBy: existing.publishedBy || null,
      publishedByRole: existing.publishedByRole || null,
      startAt: event.timePrecision === "datetime" ? timestamp(event.startAt) : null,
      endAt: event.timePrecision === "datetime" ? timestamp(event.endAt) : null,
      createdBy: existing.createdBy || owner.uid,
      createdByRole: existing.createdByRole || auditRole,
      createdAt: existing.createdAt || FieldValue.serverTimestamp(),
      updatedBy: owner.uid,
      updatedByRole: auditRole,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
  return { ok: true, eventId: event.eventId, status: event.status, publicationStatus: savedPublicationStatus };
});

