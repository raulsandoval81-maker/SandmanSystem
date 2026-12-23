import { HttpsError } from "firebase-functions/v2/https";

// Isolated staging prerequisite only. No production deployment entry point.
export function requireSyntheticStaging(req: { auth?: { token?: Record<string, unknown> } }): void {
  const ids = [process.env.GCLOUD_PROJECT, process.env.GOOGLE_CLOUD_PROJECT].filter(Boolean);
  if (!ids.length || ids.some(id => id !== "sandman-combat-staging"))
    throw new HttpsError("failed-precondition", "Staging project required.");
  if (req.auth?.token?.synthetic !== true)
    throw new HttpsError("permission-denied", "Verified synthetic staging account required.");
}

type Actor = { role: string; scope: { locationIds: string[] } };
const SAFE_ACADEMIES = new Set(["santa-ynez-valley", "lompoc", "elk-grove"]);
export function academyOptions(actor: Actor): string[] {
  const ids = [...new Set(actor.scope.locationIds)].filter(id => SAFE_ACADEMIES.has(id));
  if (actor.role !== "admin" && (ids.length !== 1 || actor.scope.locationIds.length !== 1))
    throw new HttpsError("failed-precondition", "Exactly one authorized academy is required.");
  if (!ids.length) throw new HttpsError("permission-denied", "No authorized academy.");
  return ids;
}

export function requireCompetitionAcademy(actor: Actor, requested: unknown): string {
  const choices = academyOptions(actor);
  const selected = String(requested ?? "").trim() || (choices.length === 1 ? choices[0] : "");
  if (!selected || !choices.includes(selected))
    throw new HttpsError("permission-denied", "Select an authorized academy.");
  return selected;
}

export function isAcademyCompetition(locations: unknown, academy: string): boolean {
  return Array.isArray(locations) && locations.length === 1 && locations[0] === academy;
}
