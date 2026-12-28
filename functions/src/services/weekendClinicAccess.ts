import { HttpsError } from "firebase-functions/v2/https";
import { getFirestore } from "firebase-admin/firestore";
import { athleteCanonicalCombatDisciplines, normalizeLifetimeCombatDiscipline } from "../policy/lifetimeCombatDisciplinePolicy";
import { classifyPracticeAthleteEligibility, normalizeScheduleLocationId } from "../schedules/crossTrainingPolicy";
import { COACH_STAFF_ROLES, isAuthorizedStaffRecord, normalizeStaffRecord, requireStaffLocation } from "./staffAuthorization";

type Staff = { uid: string; role: string; staff: Record<string, unknown> };
export function clinicContext(actor: Staff, input: any) {
  const hostLocationId = normalizeScheduleLocationId(input?.hostLocationId);
  if (!/^[a-z0-9][a-z0-9-]{0,100}$/.test(hostLocationId)) {
    throw new HttpsError("invalid-argument", "CLINIC_HOST_ACADEMY_REQUIRED");
  }
  requireStaffLocation(actor, hostLocationId);
  let discipline: string;
  try { discipline = normalizeLifetimeCombatDiscipline(input?.discipline); }
  catch { throw new HttpsError("invalid-argument", "CLINIC_DISCIPLINE_REQUIRED"); }
  return { hostLocationId, discipline };
}

export function clinicAthleteEligibility(args: {
  athleteId: string; athlete: Record<string, any>; hostLocationId: string; discipline: string;
  assignments: Array<Record<string, any>>; now: Date;
}) {
  const eligibility = classifyPracticeAthleteEligibility({
    ...args, disciplineId: args.discipline,
  });
  // A visitor assignment is not a new discipline enrollment or roster activation.
  if (!athleteCanonicalCombatDisciplines(args.athlete).includes(args.discipline as any)) {
    return { ...eligibility, eligible: false, kind: "unauthorized" as const,
      assignmentId: "", reason: "CLINIC_DISCIPLINE_NOT_ENROLLED" };
  }
  return eligibility;
}

export async function requireClinicAwardAccess(
  tx: FirebaseFirestore.Transaction, db: FirebaseFirestore.Firestore, coachUid: string,
  athleteId: string, athlete: Record<string, any>, meta: Record<string, any>, now: Date
) {
  // The clinic-only exception must recheck trusted staff and visitor assignment
  // inside the same transaction as the XP award, not trust a browser roster.
  const staffSnap = await tx.get(db.doc(`staff/${coachUid}`));
  const raw = staffSnap.data() || {};
  if (!staffSnap.exists || !isAuthorizedStaffRecord(raw, COACH_STAFF_ROLES)) {
    throw new HttpsError("permission-denied", "Active Coach access required.");
  }
  const staff = normalizeStaffRecord(raw);
  const actor = { uid: coachUid, role: staff.role, staff };
  const context = clinicContext(actor, meta);
  const snap = await tx.get(db.collection("athleteCrossTrainingAssignments")
    .where("athleteId", "==", athleteId));
  const eligibility = clinicAthleteEligibility({
    athleteId, athlete, ...context, now,
    assignments: snap.docs.map(d => ({ id: d.id, ...d.data() })),
  });
  if (!eligibility.eligible) {
    throw new HttpsError("permission-denied", `CLINIC_ATHLETE_NOT_AUTHORIZED:${eligibility.reason}`);
  }
  return { ...context, homeLocationId: eligibility.homeLocationId,
    attendanceEligibility: eligibility.kind, crossTrainingAssignmentId: eligibility.assignmentId };
}

export async function listWeekendClinicRoster(actor: Staff, input: any, db = getFirestore(), now = new Date()) {
  const context = clinicContext(actor, input);
  const { hostLocationId } = context;
  const [localSnap, assignmentSnap] = await Promise.all([
    db.collection("athletes").where("locationId", "==", hostLocationId).get(),
    db.collection("athleteCrossTrainingAssignments").where("hostLocationId", "==", hostLocationId)
      .where("status", "==", "active").get(),
  ]);
  const assignments = new Map<string, Array<Record<string, any>>>();
  for (const doc of assignmentSnap.docs) {
    const item = { id: doc.id, ...doc.data() } as Record<string, any>;
    const id = String(item.athleteId || item.athleteUid || "").trim();
    if (id && !id.includes("/")) assignments.set(id, [...(assignments.get(id) || []), item]);
  }
  const local = new Map(localSnap.docs.map(d => [d.id, d]));
  const visitorIds = [...assignments.keys()].filter(id => !local.has(id));
  const visitors = visitorIds.length ? await db.getAll(...visitorIds.map(id => db.doc(`athletes/${id}`))) : [];
  const candidates = [...local.values(), ...visitors].filter(d => d.exists);
  const athletes = candidates.flatMap(doc => {
    const athlete = doc.data() || {};
    const eligibility = clinicAthleteEligibility({ athleteId: doc.id, athlete, ...context,
      assignments: assignments.get(doc.id) || [], now });
    if (!eligibility.eligible) return [];
    // Minimize returned data: only the fields the award screen displays.
    return [{ id: doc.id, uid: doc.id,
      publicName: String(athlete.publicName || athlete.fullName || athlete.name || doc.id),
      trackBase: String(athlete.trackBase || ""), trackCode: String(athlete.trackCode || athlete.track || ""),
      rankName: String(athlete.rankName || athlete.tierName || athlete.tier || ""),
      tier: String(athlete.tier || ""), xp: Number(athlete.xp || 0),
      xpCap: Number(athlete.xpCap || 0), stripeCount: Math.min(4, Math.max(0, Number(athlete.stripeCount || 0))),
      strengthXp: Number(athlete.strengthXp || 0), honorXp: Number(athlete.honorXp || 0),
      homeLocationId: eligibility.homeLocationId, attendanceEligibility: eligibility.kind }];
  }).sort((a,b) => a.publicName.localeCompare(b.publicName));
  return { ok: true, ...context, athletes };
}
