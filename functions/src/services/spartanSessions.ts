import { HttpsError } from "firebase-functions/v2/https";
import { isAuthorizedStaffRecord, normalizeStaffRecord, requireCoachAthleteAccess } from "./staffAuthorization";

export const SPARTAN_SOURCE = "spartan-coach-verification";
export const SPARTAN_SESSION_COUNT = 120;

export function spartanSessionNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > SPARTAN_SESSION_COUNT) {
    throw new HttpsError("invalid-argument", "Choose an approved Spartan session.");
  }
  return value;
}

export function spartanLevel(sessionN: number): number {
  return Math.ceil(spartanSessionNumber(sessionN) / 40);
}

export function requireSpartanYouthEligibility(athlete: Record<string, any>) {
  const match = /^T([0-4])$/.exec(String(athlete.progressionTier ?? athlete.tier ?? "").trim().toUpperCase());
  const tier = match ? Number(match[1]) : -1;
  const stripes = Number(athlete.stripeCount ?? athlete.stripesEarned ?? 0);
  if (tier < 1 || (tier === 1 && !(stripes >= 1))) {
    throw new HttpsError("failed-precondition", "Youth Spartan Training requires Prospect Stripe 1.");
  }
}

export function spartanAward(track: "f4" | "f8", minutes: unknown): number {
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1
    || (track === "f8" ? minutes > 30 : minutes >= 30 && minutes !== 45)) {
    throw new HttpsError("failed-precondition", "This verified duration is outside the approved Strength XP policy.");
  }
  return minutes === 45 ? 10 : 5;
}

export function spartanRefs(db: FirebaseFirestore.Firestore, athleteId: string, sessionN: number) {
  const records = db.doc(`laneSubmissions/${athleteId}`).collection("spartanSessions");
  return { session: records.doc(String(sessionN)), progress: records.doc("progress") };
}

export async function requireSpartanCoach(
  tx: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  uid: string,
  athlete: Record<string, unknown>,
) {
  const data = (await tx.get(db.doc(`staff/${uid}`))).data() || {};
  if (!isAuthorizedStaffRecord(data, ["coach", "admin"])) {
    throw new HttpsError("permission-denied", "Active Coach access is required.");
  }
  const staff = normalizeStaffRecord(data);
  requireCoachAthleteAccess({ uid, role: staff.role, staff }, athlete);
}
