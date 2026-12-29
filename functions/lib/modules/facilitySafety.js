"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.facilitySafety = void 0;
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const appointmentLocations_1 = require("./gatekeeper/appointment/appointmentLocations");
const staffAuthorization_1 = require("../services/staffAuthorization");
const knownLocations = ["santa-ynez-valley", "lompoc", "elk-grove"].filter(appointmentLocations_1.isSupportedLocation);
const fields = ["address", "firstAid", "aed", "exits", "hospital", "contacts"];
function object(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new https_1.HttpsError("invalid-argument", "Invalid facility information.");
    return value;
}
function detailFields(value, strict = false) {
    const source = object(value);
    if (strict && Object.keys(source).some(key => !fields.includes(key)))
        throw new https_1.HttpsError("invalid-argument", "Unexpected facility detail.");
    return Object.fromEntries(fields.map(key => {
        const v = source[key];
        if (strict && (typeof v !== "string" || v.length > 500))
            throw new https_1.HttpsError("invalid-argument", "Each facility detail must be text (maximum 500 characters).");
        return [key, typeof v === "string" && v.length <= 500 ? v.trim() : ""];
    }));
}
function dbHandle() {
    try {
        return (0, firestore_1.getFirestore)((0, app_1.getApp)());
    }
    catch (error) {
        if (error?.code !== "app/no-app")
            throw error;
        return (0, firestore_1.getFirestore)((0, app_1.initializeApp)());
    }
}
// Private location extension, keyed by the existing appointment/academy location ID.
// No direct client writes or reads. Default-deny rules remain unchanged.
exports.facilitySafety = (0, https_1.onCall)({ region: "us-central1", maxInstances: 10 }, async (req) => {
    if (!req.auth?.uid || req.auth.token?.firebase?.sign_in_provider === "anonymous")
        throw new https_1.HttpsError("unauthenticated", "Sign-in required.");
    const input = object(req.data);
    const actor = await (0, staffAuthorization_1.requireActiveStaff)(req.auth.uid, staffAuthorization_1.OPERATIONAL_STAFF_ROLES);
    const canEdit = actor.role === "management" || actor.role === "admin";
    if (input.action === "locations") {
        const allowed = knownLocations.filter(id => actor.role === "admin" || actor.scope.locationIds.includes(id));
        return { locations: allowed.map(id => ({ id, name: (0, appointmentLocations_1.getLocationName)(id) })), canEdit };
    }
    if (input.action !== "get" && input.action !== "save")
        throw new https_1.HttpsError("invalid-argument", "Unknown facility safety action.");
    if (typeof input.locationId !== "string" || !(0, appointmentLocations_1.isSupportedLocation)(input.locationId))
        throw new https_1.HttpsError("invalid-argument", "Select an existing training location.");
    const locationId = (0, staffAuthorization_1.requireStaffLocation)(actor, input.locationId);
    const db = dbHandle(), ref = db.doc(`facility_safety/${locationId}`);
    if (input.action === "get") {
        const snapshot = await ref.get();
        const record = snapshot.data();
        if (!record)
            return { locationId, revision: 0, details: detailFields({}), reviewedAt: null, canEdit };
        if (record.locationId !== locationId || !Number.isSafeInteger(record.revision) || record.revision < 1 || !record.reviewedAt || typeof record.reviewedAt.toMillis !== "function")
            throw new https_1.HttpsError("failed-precondition", "Facility details require Management review.");
        return { locationId, revision: record.revision, details: detailFields(record.details), reviewedAt: record.reviewedAt.toMillis(), canEdit };
    }
    if (!canEdit)
        throw new https_1.HttpsError("permission-denied", "Only Management can maintain facility details.");
    if (input.confirmed !== true || !Number.isSafeInteger(input.revision) || Number(input.revision) < 0)
        throw new https_1.HttpsError("invalid-argument", "Confirm the review of these details before saving.");
    const details = detailFields(input.details, true);
    return db.runTransaction(async (tx) => {
        // Verify staff authorization again inside the write transaction.
        const staffSnap = await tx.get(db.doc(`staff/${actor.uid}`));
        const staff = staffSnap.data() || {};
        if (!(0, staffAuthorization_1.isAuthorizedStaffRecord)(staff, ["management", "admin"]))
            throw new https_1.HttpsError("permission-denied", "Management access required.");
        const normalized = (0, staffAuthorization_1.normalizeStaffRecord)(staff);
        (0, staffAuthorization_1.requireStaffLocation)({ role: normalized.role, staff }, locationId);
        const existing = await tx.get(ref);
        const previous = existing.data();
        if (previous && (previous.locationId !== locationId || !Number.isSafeInteger(previous.revision) || previous.revision < 1))
            throw new https_1.HttpsError("failed-precondition", "Facility record requires repair.");
        const revision = previous?.revision ?? 0;
        if (input.revision !== revision)
            throw new https_1.HttpsError("aborted", "Details changed. Reload and review before saving again.");
        tx.set(ref, { locationId, details, revision: revision + 1, reviewedAt: firestore_1.FieldValue.serverTimestamp(), reviewedBy: actor.uid });
        return { locationId, revision: revision + 1 };
    });
});
