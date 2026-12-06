import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { OPERATIONAL_STAFF_ROLES, requireActiveStaff, staffHasLocation } from "../services/staffAuthorization";

// Internal planning only. Nothing in this module writes athlete progression,
// recognition, notifications, a public calendar, or the ceremony roster.
export const CEREMONY_TIME_ZONE = "America/Los_Angeles";
const ADMIN_LOCATIONS = ["santa-ynez-valley", "lompoc", "elk-grove"];

type Staff = { role: string; staff: Record<string, unknown> };
type Plan = { date: string; time: string; revision: number };

function invalid(message: string): never {
  throw new HttpsError("invalid-argument", message);
}

export function ceremonyCommand(data: any, actor: Staff) {
  if (!data || typeof data !== "object" || Array.isArray(data)) invalid("A schedule request is required.");
  const { action, locationId, year, quarter, track } = data;
  if (action !== "load" && action !== "save") invalid("Choose load or save.");
  if (action === "save" && actor.role !== "management") {
    throw new HttpsError("permission-denied", "Only Management can save ceremony dates.");
  }
  if (typeof locationId !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(locationId)) invalid("Choose a valid location.");
  const inScope = staffHasLocation(actor.staff, locationId);
  if (!inScope && !(actor.role === "admin" && ADMIN_LOCATIONS.includes(locationId))) {
    throw new HttpsError("permission-denied", "This location is outside your ceremony scheduling scope.");
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) invalid("Choose a valid year.");
  if (!["Q1", "Q2", "Q3", "Q4"].includes(quarter)) invalid("Choose a valid quarter.");
  if (!["f4", "f8", "lead"].includes(track)) invalid("Choose a valid track.");
  const id = `${locationId}--${year}--${quarter}--${track}`;
  const key = { id, locationId: locationId as string, year: year as number, quarter: quarter as string, track: track as string };
  if (action === "load") return { ...key, action: "load" as const };
  const { date, time, revision } = data;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) invalid("Enter a valid ceremony date.");
  const parsed = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) invalid("Enter a valid ceremony date.");
  if (parsed.getUTCFullYear() !== year || `Q${Math.floor(parsed.getUTCMonth() / 3) + 1}` !== quarter) {
    invalid("The ceremony date must be in the selected year and quarter.");
  }
  if (typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) invalid("Enter a valid Pacific start time.");
  // The event is stored and shown as local time, not converted through the
  // operator's browser zone. Reject the missing/repeated hour on DST Sundays.
  const month = parsed.getUTCMonth(), day = parsed.getUTCDate(), sunday = parsed.getUTCDay() === 0;
  if (sunday && ((month === 2 && day >= 8 && day <= 14 && time.startsWith("02:"))
    || (month === 10 && day <= 7 && time.startsWith("01:")))) {
    invalid("Choose a different start time on this daylight saving transition.");
  }
  if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) invalid("Reload the schedule before saving.");
  return { ...key, action: "save" as const, date, time, revision: revision as number };
}

export function nextCeremonyPlan(current: Plan | null, requested: Plan): Plan {
  // Identical retries do not increment the revision or rewrite audit fields.
  if (current && current.date === requested.date && current.time === requested.time) return current;
  if ((current?.revision ?? 0) !== requested.revision) {
    throw new HttpsError("aborted", "Another coach changed this ceremony. Reload before saving.");
  }
  return { date: requested.date, time: requested.time, revision: requested.revision + 1 };
}

function planFrom(data: FirebaseFirestore.DocumentData | undefined): Plan | null {
  if (!data) return null;
  if (typeof data.date !== "string" || typeof data.time !== "string" ||
      !Number.isSafeInteger(data.revision) || data.revision < 1 || data.timeZone !== CEREMONY_TIME_ZONE) {
    throw new HttpsError("failed-precondition", "This ceremony plan could not be read.");
  }
  return { date: data.date, time: data.time, revision: data.revision };
}

export const ceremonySchedule = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff sign-in required.");
  const actor = await requireActiveStaff(request.auth.uid, OPERATIONAL_STAFF_ROLES);
  const command = ceremonyCommand(request.data, actor);
  // Default-closed Firestore rules: only this callable can access the plan.
  const db = getFirestore();
  const ref = db.collection("coachCeremonySchedules").doc(command.id);
  if (command.action === "load") {
    return { plan: planFrom((await ref.get()).data()), timeZone: CEREMONY_TIME_ZONE };
  }
  const plan = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = planFrom(snapshot.data());
    const next = nextCeremonyPlan(current, command);
    if (next !== current) {
      transaction.set(ref, {
        locationId: command.locationId, year: command.year, quarter: command.quarter,
        track: command.track, timeZone: CEREMONY_TIME_ZONE, ...next,
        updatedBy: actor.uid, updatedAt: FieldValue.serverTimestamp(),
        ...(snapshot.exists ? {} : { createdBy: actor.uid, createdAt: FieldValue.serverTimestamp() }),
      }, { merge: true });
    }
    return next;
  });
  return { plan, timeZone: CEREMONY_TIME_ZONE };
});
