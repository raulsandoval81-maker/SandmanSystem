import { getApp, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { isSupportedLocation, getLocationName } from "./gatekeeper/appointment/appointmentLocations";
import { isAuthorizedStaffRecord, normalizeStaffRecord, OPERATIONAL_STAFF_ROLES, requireActiveStaff, requireStaffLocation } from "../services/staffAuthorization";

const knownLocations = ["santa-ynez-valley", "lompoc", "elk-grove"].filter(isSupportedLocation);
const fields = ["address", "firstAid", "aed", "exits", "hospital", "contacts"] as const;
type Details = Record<typeof fields[number], string>;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpsError("invalid-argument", "Invalid facility information.");
  return value as Record<string, unknown>;
}
function detailFields(value: unknown, strict = false): Details {
  const source = object(value);
  if (strict && Object.keys(source).some(key => !fields.includes(key as typeof fields[number]))) throw new HttpsError("invalid-argument", "Unexpected facility detail.");
  return Object.fromEntries(fields.map(key => {
    const v = source[key];
    if (strict && (typeof v !== "string" || v.length > 500)) throw new HttpsError("invalid-argument", "Each facility detail must be text (maximum 500 characters).");
    return [key, typeof v === "string" && v.length <= 500 ? v.trim() : ""];
  })) as Details;
}
function dbHandle() {
  try { return getFirestore(getApp()); }
  catch (error) {
    if ((error as { code?: string })?.code !== "app/no-app") throw error;
    return getFirestore(initializeApp());
  }
}
// Private location extension, keyed by the existing appointment/academy location ID.
// No direct client writes or reads. Default-deny rules remain unchanged.
export const facilitySafety = onCall({ region: "us-central1", maxInstances: 10 }, async req => {
  if (!req.auth?.uid || req.auth.token?.firebase?.sign_in_provider === "anonymous") throw new HttpsError("unauthenticated", "Sign-in required.");
  const input = object(req.data);
  const actor = await requireActiveStaff(req.auth.uid, OPERATIONAL_STAFF_ROLES);
  const canEdit = actor.role === "management" || actor.role === "admin";
  if (input.action === "locations") {
    const allowed = knownLocations.filter(id => actor.role === "admin" || actor.scope.locationIds.includes(id));
    return { locations: allowed.map(id => ({ id, name: getLocationName(id) })), canEdit };
  }
  if (input.action !== "get" && input.action !== "save") throw new HttpsError("invalid-argument", "Unknown facility safety action.");
  if (typeof input.locationId !== "string" || !isSupportedLocation(input.locationId)) throw new HttpsError("invalid-argument", "Select an existing training location.");
  const locationId = requireStaffLocation(actor, input.locationId);
  const db = dbHandle(), ref = db.doc(`facility_safety/${locationId}`);
  if (input.action === "get") {
    const snapshot = await ref.get();
    const record = snapshot.data();
    if (!record) return { locationId, revision: 0, details: detailFields({}), reviewedAt: null, canEdit };
    if (record.locationId !== locationId || !Number.isSafeInteger(record.revision) || record.revision < 1 || !record.reviewedAt || typeof record.reviewedAt.toMillis !== "function")
      throw new HttpsError("failed-precondition", "Facility details require Management review.");
    return { locationId, revision: record.revision, details: detailFields(record.details), reviewedAt: record.reviewedAt.toMillis(), canEdit };
  }
  if (!canEdit) throw new HttpsError("permission-denied", "Only Management can maintain facility details.");
  if (input.confirmed !== true || !Number.isSafeInteger(input.revision) || Number(input.revision) < 0)
    throw new HttpsError("invalid-argument", "Confirm the review of these details before saving.");
  const details = detailFields(input.details, true);
  return db.runTransaction(async tx => {
    // Verify staff authorization again inside the write transaction.
    const staffSnap = await tx.get(db.doc(`staff/${actor.uid}`));
    const staff = staffSnap.data() || {};
    if (!isAuthorizedStaffRecord(staff, ["management", "admin"])) throw new HttpsError("permission-denied", "Management access required.");
    const normalized = normalizeStaffRecord(staff);
    requireStaffLocation({ role: normalized.role, staff }, locationId);
    const existing = await tx.get(ref);
    const previous = existing.data();
    if (previous && (previous.locationId !== locationId || !Number.isSafeInteger(previous.revision) || previous.revision < 1))
      throw new HttpsError("failed-precondition", "Facility record requires repair.");
    const revision = previous?.revision ?? 0;
    if (input.revision !== revision) throw new HttpsError("aborted", "Details changed. Reload and review before saving again.");
    tx.set(ref, { locationId, details, revision: revision + 1, reviewedAt: FieldValue.serverTimestamp(), reviewedBy: actor.uid });
    return { locationId, revision: revision + 1 };
  });
});
