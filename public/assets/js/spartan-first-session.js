import { olderPillarAvailability } from "./athlete-cleanup-copy.js";
import { normalizeDisciplineId, resolveAthleteDisciplineContext } from "./discipline-policy.js";
import { normalizeSpartanSession, resolveSpartanEntry } from "./spartan-curriculum.js";

export function isUnstartedSpartan(state) {
  return state?.level === 1 && state.nextSessionN === 1 &&
    state.complete === false && state.session === null;
}

export function canPreviewFirstSpartan(athleteId, athlete, discipline) {
  if (!/^F4_/i.test(athleteId || "") || !athlete || athlete.active === false ||
      String(athlete.rosterStatus || "").toLowerCase() === "suspended") return false;
  const context = resolveAthleteDisciplineContext(athlete, discipline);
  const listed = Array.isArray(athlete.disciplineIds) && athlete.disciplineIds.some(id =>
    normalizeDisciplineId(id) === context.discipline);
  if (!context.discipline || !(context.isPrimary || context.hasNestedProgression || listed)) return false;
  if (String(context.progression.state || context.progression.status || "").toLowerCase() === "suspended") return false;
  return olderPillarAvailability(athlete, context.progression).strength;
}

export async function loadFirstSpartanWorkout(fetcher = fetch) {
  const source = resolveSpartanEntry("f4");
  const response = await fetcher(source.sourcePath, { cache: "no-store" });
  if (!response.ok) throw new Error("Spartan Session 1 is unavailable");
  const data = await response.json();
  const rows = Array.isArray(data?.sessions) ? data.sessions.filter(row => row?.n === 1) : [];
  const workout = rows.length === 1 ? normalizeSpartanSession(rows[0], source) : null;
  if (!workout) throw new Error("Spartan Session 1 is unavailable");
  return workout;
}
