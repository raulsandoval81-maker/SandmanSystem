import { isIsoCalendarDate, normalizeCompetitionDiscipline } from "./competitionPolicy";

export type Division = {
  name: string;
  grade?: { min: number; max: number };
  birthYears?: readonly number[];
  bornOnOrAfter?: string;
  age?: { on: string; min?: number; max?: number };
  entry?: "qualified" | "selected";
  category?: "boys" | "girls";
};

export type VerifiedRules = {
  status: "verified" | "tentative" | "unverified";
  disciplineId: string;
  divisions: readonly Division[];
  spectatorOnly?: boolean;
};

export type AthleteFacts = {
  enrolledDisciplines: readonly string[];
  birthDate?: string;
  birthYear?: number;
  grade?: number;
  divisionCategory?: "boys" | "girls";
};

type MatchStatus = "match" | "review" | "other" | "spectator";

function ageOn(birthDate: string, cutoff: string): number {
  return Number(cutoff.slice(0, 4)) - Number(birthDate.slice(0, 4))
    - Number(cutoff.slice(5) < birthDate.slice(5));
}

// Call only after existing academy, team, publication and viewer checks.
// This is a division match for schedule display. Registration and weigh-in remain with the organizer.
export function evaluateCompetitionEligibility(
  event: VerifiedRules,
  athlete: AthleteFacts,
  // Division names with qualification or selection verified for this event by an authorized server.
  verifiedEntries: ReadonlySet<string> = new Set(),
): MatchStatus {
  const discipline = normalizeCompetitionDiscipline(event.disciplineId);
  if (!discipline || !athlete.enrolledDisciplines.some((id) => normalizeCompetitionDiscipline(id) === discipline)) {
    return "other";
  }
  if (event.status !== "verified") return "review";
  if (event.spectatorOnly) return "spectator";

  const birthDate = isIsoCalendarDate(athlete.birthDate) ? athlete.birthDate : undefined;
  const year = birthDate ? Number(birthDate.slice(0, 4)) : athlete.birthYear;
  if (birthDate && athlete.birthYear !== undefined && year !== athlete.birthYear) return "review";

  let needsReview = !event.divisions.length;
  for (const division of event.divisions) {
    const { grade, birthYears, bornOnOrAfter, age, entry, category } = division;
    if (!division.name.trim() || !(grade || birthYears || bornOnOrAfter || age)
      || (grade && (!Number.isInteger(grade.min) || !Number.isInteger(grade.max) || grade.min < 0 || grade.max > 12 || grade.min > grade.max))
      || (birthYears && (!birthYears.length || birthYears.some((y) => !Number.isInteger(y) || y < 1900 || y > 2200)))
      || (bornOnOrAfter && !isIsoCalendarDate(bornOnOrAfter))
      || (age && (!isIsoCalendarDate(age.on) || (age.min === undefined && age.max === undefined)
        || [age.min, age.max].some((n) => n !== undefined && (!Number.isInteger(n) || n < 0))
        || (age.min ?? 0) > (age.max ?? Infinity)))) {
      needsReview = true;
      continue;
    }
    let missing = false;
    if (category) {
      if (!athlete.divisionCategory) missing = true;
      else if (athlete.divisionCategory !== category) continue;
    }
    if (grade) {
      if (athlete.grade === undefined || !Number.isInteger(athlete.grade) || athlete.grade < 0 || athlete.grade > 12) missing = true;
      else if (athlete.grade < grade.min || athlete.grade > grade.max) continue;
    }
    if (birthYears) {
      if (year === undefined || !Number.isInteger(year)) missing = true;
      else if (!birthYears.includes(year)) continue;
    }
    if (bornOnOrAfter) {
      if (!birthDate) missing = true;
      else if (birthDate < bornOnOrAfter) continue;
    }
    if (age) {
      if (!birthDate) missing = true;
      else {
        const years = ageOn(birthDate, age.on);
        if (years < (age.min ?? 0) || years > (age.max ?? Infinity)) continue;
      }
    }
    if (missing || (entry && !verifiedEntries.has(division.name))) needsReview = true;
    else return "match";
  }
  return needsReview ? "review" : "other";
}

