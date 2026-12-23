import { evaluateCompetitionEligibility, type VerifiedRules, type Division, type AthleteFacts } from "./competitionEligibility";
import { isIsoCalendarDate } from "./competitionPolicy";

const location = "santa-ynez-valley";
const scope = (event: Record<string, any>) => event.eventType === "competition" &&
  event.visibility === "internal" && event.disciplineId === "wrestling" &&
  Array.isArray(event.locationIds) && event.locationIds.length === 1 && event.locationIds[0] === location &&
  Array.isArray(event.programScopes) && event.programScopes.length === 1 && event.programScopes[0] === "wrestling";

function identity(event: Record<string, any>) {
  return {
    eventId: event.eventId, name: event.name, startDate: event.startDate, endDate: event.endDate ?? null,
    locationName: event.locationName, seasonYear: event.seasonYear,
    locationIds: event.locationIds, programScopes: event.programScopes, teamIds: event.teamIds ?? [],
    disciplineId: event.disciplineId, eventType: event.eventType, visibility: event.visibility,
  };
}
function sameIdentity(left: Record<string, any>, right: unknown) {
  if (!right || typeof right !== "object" || Array.isArray(right)) return false;
  const expected = identity(left);
  const bound = right as Record<string, unknown>;
  return Object.entries(expected).every(([key, value]) =>
    JSON.stringify(value) === JSON.stringify(bound[key]));
}
const str = (v: unknown, max: number, optional = false): string => {
  if (optional && (v === undefined || v === null || v === "")) return "";
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new Error("Invalid competition review text.");
  return v.trim();
};
const integer = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
const fail = (message = "Invalid competition division.") : never => { throw new Error(message); };
function normalizeDivision(raw: any): Division {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail();
  const d: Division = { name: str(raw.name, 80) };
  if (raw.grade !== undefined) {
    if (!raw.grade || !integer(raw.grade.min,0,12) || !integer(raw.grade.max,0,12) || raw.grade.min > raw.grade.max) return fail();
    d.grade = {min:raw.grade.min,max:raw.grade.max};
  }
  if (raw.birthYears !== undefined) {
    if (!Array.isArray(raw.birthYears) || !raw.birthYears.length || raw.birthYears.length > 20 ||
      raw.birthYears.some((year: unknown) => !integer(year,1900,2200))) return fail();
    d.birthYears = [...new Set<number>(raw.birthYears)];
  }
  if (raw.bornOnOrAfter !== undefined) {
    if (!isIsoCalendarDate(raw.bornOnOrAfter)) return fail();
    d.bornOnOrAfter = raw.bornOnOrAfter;
  }
  if (raw.age !== undefined) {
    const a = raw.age;
    if (!a || !isIsoCalendarDate(a.on) || (a.min === undefined && a.max === undefined) ||
      (a.min !== undefined && !integer(a.min,0,120)) || (a.max !== undefined && !integer(a.max,0,120)) ||
      (a.min ?? 0) > (a.max ?? 120)) return fail();
    d.age = {on:a.on,...(a.min===undefined?{}:{min:a.min}),...(a.max===undefined?{}:{max:a.max})};
  }
  if (!d.grade && !d.birthYears && !d.bornOnOrAfter && !d.age) return fail();
  if (raw.entry !== undefined) {
    if (raw.entry !== "qualified" && raw.entry !== "selected") return fail();
    d.entry = raw.entry;
  }
  if (raw.category !== undefined) {
    if (raw.category !== "boys" && raw.category !== "girls") return fail();
    d.category = raw.category;
  }
  return d;
}
export function normalizeCompetitionReview(raw: unknown, event: Record<string, any>) {
  if (!scope(event)) throw new Error("Competition review outside the approved Santa Ynez Wrestling scope.");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Invalid competition review.");
  const input = raw as Record<string, any>;
  const organization = str(input.organization,100,true);
  const note = str(input.note,500);
  if (!Array.isArray(input.groups) || input.groups.length > 30) return fail("Invalid competition review groups.");
  const groups = [...new Set<string>(input.groups.map((g: unknown) => str(g,100)))];
  const r = input.rules;
  if (!r || !["verified","tentative","unverified"].includes(r.status) ||
      r.disciplineId !== event.disciplineId || !Array.isArray(r.divisions) || r.divisions.length > 30) return fail();
  if (r.spectatorOnly !== undefined && typeof r.spectatorOnly !== "boolean") return fail();
  if (input.planningOnly !== undefined && typeof input.planningOnly !== "boolean") return fail();
  const divisions: Division[] = r.divisions.map(normalizeDivision);
  if (new Set(divisions.map(d => d.name)).size !== divisions.length) return fail("Duplicate division labels.");
  if (r.status === "verified" && (!organization || (!divisions.length && !r.spectatorOnly) || input.planningOnly)) return fail();
  const rules: VerifiedRules = { status:r.status, disciplineId: event.disciplineId, divisions, spectatorOnly:r.spectatorOnly === true };
  return { organization, groups, note, rules, planningOnly:input.planningOnly === true, reviewedFor: identity(event) };
}
export function reviewedCompetitionMetadata(event: Record<string, any>, athlete?: AthleteFacts) {
  if (!scope(event)) return undefined;
  const missing = (note: string) => ({organization:"",groups:[] as string[],note,verification:"unverified",match:"review"});
  const raw = event.competitionReview;
  if (!raw) return missing("Coach review needed; event divisions are not verified.");
  if (!sameIdentity(event, raw.reviewedFor)) return missing("Event details changed; coach review required.");
  try {
    const reviewed = normalizeCompetitionReview(raw,event);
    const match = reviewed.planningOnly ? "planning" : athlete ? evaluateCompetitionEligibility(reviewed.rules, athlete) : undefined;
    return {organization:reviewed.organization,groups:reviewed.groups,note:reviewed.note,
      verification:reviewed.rules.status,...(match?{match}:{})};
  } catch { return missing("Invalid or incomplete competition review; contact Coach."); }
}

// Read only the saved athlete DOB. Grade, division category and registration proof
// require a separate authoritative source; do not infer them from names, age or a
// client request. No birth date or other private facts are returned to the viewer.
export function competitionAthleteFacts(athlete: Record<string, any>, disciplineIds: readonly string[]): AthleteFacts {
  const birthDate = typeof athlete.dob === "string" ? athlete.dob : undefined;
  return {enrolledDisciplines:disciplineIds,birthDate};
}
