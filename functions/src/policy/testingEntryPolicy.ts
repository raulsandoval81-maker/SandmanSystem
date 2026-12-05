import { HttpsError } from "firebase-functions/v2/https";

export function assertMayScheduleTesting(testing: any): void {
  const state = String(testing?.state ?? "").trim().toUpperCase();
  if (!["TEMPLE", "ELIGIBLE", "READY"].includes(state)) {
    throw new HttpsError("failed-precondition", "TEST_SCHEDULING_REQUIRES_TEMPLE_OR_ELIGIBLE");
  }
}

export function assertMayStartTesting(testing: any, activeXp: number, activeCap: number): void {
  if (String(testing?.state ?? "").trim().toUpperCase() !== "READY") {
    throw new HttpsError("failed-precondition", "TEST_MUST_BE_SCHEDULED_BEFORE_START");
  }
  if (!Number.isFinite(activeXp) || !Number.isFinite(activeCap) || activeCap <= 0 || activeXp < activeCap) {
    throw new HttpsError("failed-precondition", "ACTIVE_RANK_XP_REQUIREMENT_NOT_REACHED");
  }
}
