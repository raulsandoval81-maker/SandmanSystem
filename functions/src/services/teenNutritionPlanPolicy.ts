// A teen proposal records consent only. It never activates a nutrition target.
export const teenPlanGoals = ["lean", "maintain", "gain"] as const;
export type TeenPlanGoal = typeof teenPlanGoals[number];
export type ConsentSide = "athlete" | "guardian";
export type ConsentReply = "accept" | "decline";
export type TeenPlanRequest = {
  requestId: string;
  goal: TeenPlanGoal;
  coachUid: string;
  athleteOwnerUid: string;
  athleteAccepted: boolean;
  guardianAcceptedUid: string | null;
  declined: boolean;
};
export function isTeenPlanGoal(value: unknown): value is TeenPlanGoal {
  return typeof value === "string" && (teenPlanGoals as readonly string[]).includes(value);
}
function parseIsoDay(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}
export function eligibleTeen(athlete: Record<string, unknown>, today: string): boolean {
  if (!parseIsoDay(today)) return false;
  const profile = athlete.profile && typeof athlete.profile === "object" ?
    athlete.profile as Record<string, unknown> : {};
  const days = [athlete.dateOfBirth, athlete.dob, athlete.birthDate, profile.dob, profile.dateOfBirth, profile.birthDate]
    .filter(value => value !== undefined && value !== null && value !== "");
  if (!days.length) return false;
  const date = parseIsoDay(days[0]);
  if (!date || date > today || days.some(value => parseIsoDay(value) !== date)) return false;
  const age = Number(today.slice(0, 4)) - Number(date.slice(0, 4)) -
    Number(today.slice(5) < date.slice(5));
  return age >= 14 && age < 18;
}
export function planStatus(plan: TeenPlanRequest) {
  if (plan.declined) return "declined" as const;
  return plan.athleteAccepted && plan.guardianAcceptedUid ? "accepted" as const : "pending" as const;
}
export function applyTeenPlanReply(plan: TeenPlanRequest, requestId: string, side: ConsentSide,
  actorUid: string, reply: ConsentReply): TeenPlanRequest | null {
  if (plan.requestId !== requestId || planStatus(plan) !== "pending") return null;
  if (side === "athlete" && plan.athleteAccepted) return null;
  if (side === "guardian" && plan.guardianAcceptedUid) return null;
  if (reply === "decline") return {...plan, declined:true};
  if (side === "athlete") return {...plan, athleteAccepted:true};
  return {...plan, guardianAcceptedUid:actorUid};
}

export function canUseTeenPlanRole(role: "athlete" | "guardian" | "coach", actorUid: string,
    athleteOwnerUid: string, linkedGuardian: boolean): boolean {
  if (role === "athlete") return actorUid === athleteOwnerUid;
  if (actorUid === athleteOwnerUid) return false;
  return role === "coach" || linkedGuardian;
}
export function belongsToCurrentTeenOwner(plan: TeenPlanRequest | undefined, ownerUid: string) {
  return plan?.athleteOwnerUid === ownerUid ? plan : null;
}
