import { resolveAthleteDisciplineContext } from "../discipline-policy.js";

export const IQ_LEVELS = Object.freeze([0, 1, 2, 3, 4]);
export const IQ_TIMED_STRIPE = 3;

export function wrestlingIqStripe(athlete) {
  const { progression } = resolveAthleteDisciplineContext(athlete, "wrestling");
  const raw = progression?.stripeCount ?? progression?.stripesEarned ?? progression?.stripes;
  const stripe = typeof raw === "number" || (typeof raw === "string" && /^[0-4]$/.test(raw.trim()))
    ? Number(raw) : NaN;
  return IQ_LEVELS.includes(stripe) ? stripe : 0;
}

// Unknown ages get no questions. An enrolled minor never receives the adult pilot.
export function combatIqAthleteAge(athlete, now = new Date()) {
  const profile = String(athlete?.profileType ?? "").trim().toLowerCase();
  const ageGroup = String(athlete?.ageGroup ?? "").trim().toLowerCase();
  const minor = [profile, ageGroup].some((value) => ["youth", "mini", "child", "junior", "teen"].includes(value));
  const validAge = (age) => Number.isInteger(age) && age >= 0 && age <= (minor ? 19 : 120) ? age : null;
  const raw = athlete?.dateOfBirth || athlete?.dob || athlete?.birthDate;
  if (raw) {
    const birth = typeof raw.toDate === "function" ? raw.toDate()
      : typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(raw) : null;
    if (!birth || !Number.isFinite(birth.getTime()) ||
        (typeof raw === "string" && birth.toISOString().slice(0, 10) !== raw)) return null;
    const beforeBirthday = now.getUTCMonth() < birth.getUTCMonth() ||
      (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate());
    const age = now.getUTCFullYear() - birth.getUTCFullYear() - Number(beforeBirthday);
    return validAge(age);
  }
  const value = athlete?.age ?? athlete?.athleteAge ?? athlete?.currentAge;
  const age = typeof value === "number" || (typeof value === "string" && /^\d{1,3}$/.test(value.trim()))
    ? Number(value) : NaN;
  return validAge(age);
}

export function iqQuestionLevel(question) {
  return question?.level ?? 0;
}

export function selectIqRun({ mode, level, stripe, questions }) {
  if (!IQ_LEVELS.includes(stripe) || !IQ_LEVELS.includes(level) || level > stripe) {
    return { reason: "level-locked", questions: [] };
  }
  if (mode !== "learn" && mode !== "corner-challenge") return { reason: "unknown-mode", questions: [] };
  if (mode === "corner-challenge" && stripe < IQ_TIMED_STRIPE) {
    return { reason: "timed-locked", questions: [] };
  }
  const selected = questions.filter((q) => {
    const questionLevel = iqQuestionLevel(q);
    return IQ_LEVELS.includes(questionLevel)
      && (mode === "learn" ? questionLevel === level : questionLevel <= stripe);
  });
  return { reason: selected.length ? null : "no-pack", questions: selected };
}
