import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { OPERATIONAL_STAFF_ROLES, requireActiveStaff } from "../services/staffAuthorization";

// Internal planning only. Nothing in this module writes athlete progression,
// recognition, notifications, a public calendar, or the ceremony roster.

type Staff = { role: string };
type Plan = { date: string; revision: number };

function invalid(message: string): never {
  throw new HttpsError("invalid-argument", message);
}

function calendarDate(date: unknown): Date {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) invalid("Enter a valid date.");
  const parsed = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ||
      parsed.getUTCFullYear() < 2000 || parsed.getUTCFullYear() > 2100) invalid("Enter a valid date.");
  return parsed;
}

function quarterSlot(year: number, quarter: string) {
  return { id: `global--${year}--${quarter}`, year, quarter };
}

export function nextCeremonySlots(afterDate: string) {
  const date = calendarDate(afterDate);
  const year = date.getUTCFullYear(), quarter = Math.floor(date.getUTCMonth() / 3);
  const slots = [quarterSlot(year, `Q${quarter + 1}`)];
  if (quarter < 3) slots.push(quarterSlot(year, `Q${quarter + 2}`));
  else if (year < 2100) slots.push(quarterSlot(year + 1, "Q1"));
  return slots;
}

export function ceremonyCommand(data: any, actor: Staff) {
  if (!data || typeof data !== "object" || Array.isArray(data)) invalid("A schedule request is required.");
  const { action, year, quarter } = data;
  if ("locationId" in data || "track" in data || "time" in data) invalid("The national calendar uses dates only and is shared across locations and tracks.");
  if (action === "next") return { action: "next" as const, afterDate: data.afterDate as string, slots: nextCeremonySlots(data.afterDate) };
  if (action !== "load" && action !== "save") invalid("Choose load, save, or next.");
  if (action === "save" && actor.role !== "admin") {
    throw new HttpsError("permission-denied", "Only Admin can save the national ceremony date.");
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) invalid("Choose a valid year.");
  if (!["Q1", "Q2", "Q3", "Q4"].includes(quarter)) invalid("Choose a valid quarter.");
  const key = quarterSlot(year, quarter);
  if (action === "load") return { ...key, action: "load" as const };
  const { date, revision } = data;
  const parsed = calendarDate(date);
  if (parsed.getUTCFullYear() !== year || `Q${Math.floor(parsed.getUTCMonth() / 3) + 1}` !== quarter) {
    invalid("The ceremony date must be in the selected year and quarter.");
  }
  if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) invalid("Reload the schedule before saving.");
  return { ...key, action: "save" as const, date: date as string, revision: revision as number };
}

export function nextCeremonyPlan(current: Plan | null, requested: Plan): Plan {
  // Identical retries do not increment the revision or rewrite audit fields.
  if (current && current.date === requested.date) return current;
  if ((current?.revision ?? 0) !== requested.revision) {
    throw new HttpsError("aborted", "Another Admin changed this ceremony. Reload before saving.");
  }
  return { date: requested.date, revision: requested.revision + 1 };
}

function planFrom(data: FirebaseFirestore.DocumentData | undefined): Plan | null {
  if (!data) return null;
  if (typeof data.date !== "string" || !Number.isSafeInteger(data.revision) || data.revision < 1) {
    throw new HttpsError("failed-precondition", "This ceremony plan could not be read.");
  }
  return { date: data.date, revision: data.revision };
}

export const ceremonySchedule = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff sign-in required.");
  const actor = await requireActiveStaff(request.auth.uid, OPERATIONAL_STAFF_ROLES);
  const command = ceremonyCommand(request.data, actor);
  // Default-closed Firestore rules: only this callable can access the plan.
  const db = getFirestore();
  const schedules = db.collection("coachCeremonySchedules");
  if (command.action === "next") {
    // One consistent read, without storing the local graduation or reserving a spot.
    const snapshots = await db.getAll(...command.slots.map(slot => schedules.doc(slot.id)));
    const current = planFrom(snapshots[0].data());
    if (!current || current.date > command.afterDate) {
      return { plan: current, quarter: command.slots[0].quarter, year: command.slots[0].year };
    }
    return { plan: planFrom(snapshots[1]?.data()), quarter: command.slots[1]?.quarter, year: command.slots[1]?.year };
  }
  const ref = schedules.doc(command.id);
  if (command.action === "load") {
    return { plan: planFrom((await ref.get()).data()) };
  }
  const plan = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = planFrom(snapshot.data());
    const next = nextCeremonyPlan(current, command);
    if (next !== current) {
      transaction.set(ref, {
        scope: "global", year: command.year, quarter: command.quarter,
        ...next,
        updatedBy: actor.uid, updatedAt: FieldValue.serverTimestamp(),
        ...(snapshot.exists ? {} : { createdBy: actor.uid, createdAt: FieldValue.serverTimestamp() }),
      }, { merge: true });
    }
    return next;
  });
  return { plan };
});
