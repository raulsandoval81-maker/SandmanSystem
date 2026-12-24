import { HttpsError } from "firebase-functions/v2/https";

// The current California academies share the schedule service's Pacific default.
// A new location must publish a zone before accepting routine Teen requests.
const pacific = new Set([
  "santa-ynez-valley",
  "lompoc",
  "elk-grove",
  "carmichael",
]);
export function academyDay(
  now: Date,
  location: string,
  schedule: Record<string, unknown>,
) {
  const published =
    schedule.status === "published" && schedule.locationId === location;
  const timeZone = published
    ? schedule.timezone
    : pacific.has(location)
      ? "America/Los_Angeles"
      : undefined;
  if (typeof timeZone === "string" && timeZone.includes("/")) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now);
      const day = ["year", "month", "day"]
        .map((key) => parts.find((part) => part.type === key)!.value)
        .join("-");
      return { day, timeZone };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  throw new HttpsError(
    "failed-precondition",
    "The academy needs a valid timezone for new Teen requests.",
  );
}
