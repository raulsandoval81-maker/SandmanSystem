"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCoachSafetyProfile = void 0;
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const staffAuthorization_1 = require("../services/staffAuthorization");
const denied = "Safety profile access denied.";
function data(value) {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value : {};
}
function clean(...values) {
    for (const value of values) {
        if (typeof value === "string" && value.trim())
            return value.trim();
    }
    return "";
}
function fields(record) {
    const emergency = data(record.emergency);
    const safety = data(record.safety);
    return {
        name: clean(emergency.name, record.emergencyName, safety.emergencyContactName),
        phone: clean(emergency.phoneDigits, emergency.phone, record.emergencyPhoneDigits, record.emergencyPhone, safety.emergencyPhoneDigits),
        medical: clean(record.medical, record.medicalNotes, safety.medical),
    };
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
// Read only: the client cannot supply an intake ID, location, staff role or
// authorization. Existing approved new-member enrollment is the fallback;
// add-sport, pending or ambiguous intake records are never used.
exports.getCoachSafetyProfile = (0, https_1.onCall)(async (request) => {
    if (!request.auth?.uid || request.auth.token?.firebase?.sign_in_provider === "anonymous") {
        throw new https_1.HttpsError("unauthenticated", "Sign-in required.");
    }
    const athleteId = typeof request.data?.athleteId === "string" ? request.data.athleteId.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(athleteId)) {
        throw new https_1.HttpsError("invalid-argument", "A valid athlete ID is required.");
    }
    const uid = request.auth.uid;
    const db = dbHandle();
    return db.runTransaction(async (tx) => {
        const staff = (await tx.get(db.collection("staff").doc(uid))).data();
        if (!staff || !(0, staffAuthorization_1.isAuthorizedStaffRecord)(staff, staffAuthorization_1.COACH_STAFF_ROLES)) {
            throw new https_1.HttpsError("permission-denied", denied);
        }
        const actor = (0, staffAuthorization_1.normalizeStaffRecord)(staff);
        const athlete = (await tx.get(db.collection("athletes").doc(athleteId))).data();
        if (!athlete)
            throw new https_1.HttpsError("permission-denied", denied);
        (0, staffAuthorization_1.requireCoachAthleteAccess)({ uid, role: actor.role, staff }, athlete, denied);
        const current = fields(athlete);
        let emergency = { name: current.name, phone: current.phone };
        let emergencySource = current.name || current.phone ? "athlete" : "missing";
        let medical = current.medical;
        let medicalSource = medical ? "athlete" : "missing";
        let enrollmentStatus = "not-needed";
        if (emergencySource === "missing" || medicalSource === "missing") {
            // Equality-only query on the trusted, immutable activation linkage.
            const matches = await tx.get(db.collection("intakes")
                .where("approvedUid", "==", athleteId).where("minted", "==", true).limit(2));
            if (matches.size > 1) {
                enrollmentStatus = "ambiguous";
            }
            else {
                const intake = matches.docs[0]?.data();
                if (intake && intake.approvedUid === athleteId && intake.minted === true
                    && intake.status === "approved" && intake.approved === true && intake.used === true
                    && intake.mode !== "add_sport" && intake.attachedSport !== true) {
                    enrollmentStatus = "matched";
                    const saved = fields(intake);
                    // Never combine a newer/partial contact with someone's old phone.
                    if (emergencySource === "missing" && (saved.name || saved.phone)) {
                        emergency = { name: saved.name, phone: saved.phone };
                        emergencySource = "enrollment";
                    }
                    if (medicalSource === "missing" && saved.medical) {
                        medical = saved.medical;
                        medicalSource = "enrollment";
                    }
                }
                else {
                    enrollmentStatus = "not-found";
                }
            }
        }
        return { athleteId, emergency, emergencySource, medical, medicalSource, enrollmentStatus };
    }, { readOnly: true });
});
