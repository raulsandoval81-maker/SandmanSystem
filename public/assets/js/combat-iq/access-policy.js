import { DISCIPLINE_LABELS, normalizeDisciplineId } from "../discipline-policy.js";

export const IQ_TIERS = Object.freeze([
  Object.freeze({ tier: 0, modes: Object.freeze(["learn", "classic"]), available: true }),
  Object.freeze({ tier: 1, modes: Object.freeze(["head-to-head"]), available: false }),
  Object.freeze({ tier: 2, modes: Object.freeze(["survival"]), available: false }),
  Object.freeze({ tier: 3, modes: Object.freeze(["corner-challenge"]), available: false }),
  Object.freeze({ tier: 4, modes: Object.freeze(["ranked"]), available: false }),
]);

export function combatIqPackSupportsMode(mode, questionCount) {
  if (!Number.isInteger(questionCount) || questionCount < 1) return false;
  if (mode === "learn") return true;
  if (mode === "classic" || mode === "qualifying") return questionCount >= 10;
  return false;
}

export function modeTier(mode) { return IQ_TIERS.find((entry) => entry.modes.includes(mode)) || null; }
export function combatIqModeAccess(mode) {
  const tier = modeTier(mode);
  return Object.freeze({ tier: tier?.tier ?? null, available: tier?.available === true, reason: tier ? (tier.available ? null : "coming-soon") : "unknown-mode" });
}
export function combatIqAthleteAge(athlete = {}, now = new Date()) {
  const profile = String(athlete.profileType || athlete.ageGroup || "").trim().toLowerCase();
  const maximum = ["youth", "mini", "child", "junior", "teen"].includes(profile) ? 19 : 120;
  const rawBirth = [athlete.dateOfBirth, athlete.dob, athlete.birthDate,
    athlete.profile?.dob, athlete.profile?.dateOfBirth].find((value) => value != null
      && (typeof value !== "string" || value.trim() !== ""));
  if (rawBirth != null) {
    let dateOfBirth;
    try {
      dateOfBirth = typeof rawBirth?.toDate === "function"
        ? rawBirth.toDate().toISOString().slice(0, 10) : String(rawBirth).trim();
    } catch { return null; }
    const dateOnly = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z)?$/.exec(dateOfBirth);
    if (!dateOnly || (dateOnly[1] !== dateOfBirth && !Number.isFinite(Date.parse(dateOfBirth)))) return null;
    const [year, month, day] = dateOnly[1].split("-").map(Number);
    const birth = new Date(Date.UTC(year, month - 1, day));
    if (birth.getUTCFullYear() !== year || birth.getUTCMonth() !== month - 1 || birth.getUTCDate() !== day) return null;
    let age = now.getUTCFullYear() - year;
    if (now.getUTCMonth() + 1 < month || (now.getUTCMonth() + 1 === month && now.getUTCDate() < day)) age -= 1;
    return age >= 0 && age <= maximum ? age : null;
  }
  const recordedAge = athlete.age ?? athlete.athleteAge ?? athlete.currentAge;
  if (recordedAge == null || (typeof recordedAge !== "number" && typeof recordedAge !== "string") || String(recordedAge).trim() === "") return null;
  const age = Number(recordedAge);
  return Number.isInteger(age) && age >= 0 && age <= maximum ? age : null;
}
export function combatIqAgeAccess(athlete = {}, now = new Date()) {
  const age = combatIqAthleteAge(athlete, now);
  return Object.freeze({ age, allowed: age !== null && age >= 9 });
}
export function athleteSportSuggestions(athlete = {}) {
  const records = athlete.disciplines && typeof athlete.disciplines === "object"
    ? Object.keys(athlete.disciplines) : [];
  const values = [...(Array.isArray(athlete.disciplineIds) ? athlete.disciplineIds : []), ...records,
    athlete.activeDiscipline, athlete.primaryDiscipline, athlete.discipline, athlete.art, athlete.sport]
    .map(normalizeDisciplineId).filter(Boolean);
  const legacySport = normalizeDisciplineId(athlete.track);
  if (!values.length && Object.hasOwn(DISCIPLINE_LABELS, legacySport)) values.push(legacySport);
  return Object.freeze([...new Set(values)]);
}
export function combatIqActiveDiscipline(athlete = {}, profileSelection = "") {
  const enrolled = athleteSportSuggestions(athlete);
  const saved = normalizeDisciplineId(profileSelection);
  if (enrolled.includes(saved)) return saved;
  const preferred = [athlete.activeDiscipline, athlete.primaryDiscipline, athlete.discipline, athlete.art, athlete.sport]
    .map(normalizeDisciplineId).find(Boolean);
  return preferred || enrolled[0] || "";
}
export function eligiblePacks(catalog, athlete = {}, profileSelection = "") {
  const sport = combatIqActiveDiscipline(athlete, profileSelection);
  const age = Number(athlete.age ?? athlete.athleteAge ?? athlete.currentAge);
  return Object.freeze((catalog?.packs || []).filter((pack) => pack.publicationStatus === "published"
    && pack.reviewStatus === "source-verified"
    && Number.isInteger(age) && age >= 9 && age >= pack.ageEligibility.minimum && age <= pack.ageEligibility.maximum
    && (!pack.athleteExperience || pack.athleteExperience === athlete.experience)
    && normalizeDisciplineId(pack.sport) === sport)
    .map((pack) => Object.freeze({ ...pack, suggested: true }))
    .sort((a, b) => a.label.localeCompare(b.label)));
}
