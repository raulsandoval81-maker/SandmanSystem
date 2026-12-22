import { HttpsError } from "firebase-functions/v2/https";

export function requireCompetitionAcademy(scope: { locationIds: string[] }): string {
  const [academy] = scope.locationIds;
  if (scope.locationIds.length !== 1 || !academy) {
    throw new HttpsError("failed-precondition", "Competition scheduling requires exactly one assigned academy location.");
  }
  return academy;
}

export function isAcademyCompetition(locations: unknown, academy: string): boolean {
  return Array.isArray(locations) && locations.length === 1 && locations[0] === academy;
}
