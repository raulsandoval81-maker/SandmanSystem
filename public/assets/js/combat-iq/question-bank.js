export const COMBAT_IQ_FORMATS = new Set([
  "multiple-choice", "true-false", "multiple-selection",
  "situational-judgment", "rules-interpretation",
]);
export const COMBAT_IQ_SCORES = new Set([0, 3, 5]);

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateCombatIqQuestion(question) {
  const errors = [];
  const strings = ["id", "sport", "ruleset", "rulesEdition", "division", "audience", "category", "format", "prompt", "explanation", "contentVersion", "reviewStatus", "publicationStatus"];
  for (const field of strings) if (!nonEmpty(question?.[field])) errors.push(`${field} is required`);
  if (question?.level !== undefined && (!Number.isInteger(question.level) || question.level < 0 || question.level > 4)) errors.push("level must be an integer from 0 to 4");
  if (!Number.isInteger(question?.difficulty) || question.difficulty < 1 || question.difficulty > 5) errors.push("difficulty must be an integer from 1 to 5");
  if (!Number.isInteger(question?.ageEligibility?.minimum) || !Number.isInteger(question?.ageEligibility?.maximum) || question.ageEligibility.minimum > question.ageEligibility.maximum) errors.push("ageEligibility must contain an ordered integer range");
  if (!COMBAT_IQ_FORMATS.has(question?.format)) errors.push("format is unsupported");
  if (!Array.isArray(question?.answerOptions) || question.answerOptions.length < 2) errors.push("answerOptions must contain at least two choices");
  const optionIds = new Set();
  for (const option of question?.answerOptions || []) {
    if (!nonEmpty(option?.id) || !nonEmpty(option?.label)) errors.push("each answer option needs an id and label");
    if (!COMBAT_IQ_SCORES.has(option?.xp)) errors.push("each answer option XP must be 0, 3, or 5");
    if (optionIds.has(option?.id)) errors.push(`duplicate option id: ${option?.id}`);
    optionIds.add(option?.id);
  }
  if (!question?.answerOptions?.some((option) => option.xp === 5)) errors.push("at least one optimal answer is required");
  if (!nonEmpty(question?.source?.organization) || !nonEmpty(question?.source?.title) || !nonEmpty(question?.source?.url) || !nonEmpty(question?.source?.locator)) errors.push("an attributable source is required");
  else {
    try { if (new URL(question.source.url).protocol !== "https:") errors.push("source URL must use HTTPS"); }
    catch { errors.push("source URL must be valid"); }
  }
  return { valid: errors.length === 0, errors };
}

export function selectPlayableQuestions(bank, filters = {}) {
  const seen = new Set();
  const rejected = [];
  const questions = [];
  for (const question of bank?.questions || []) {
    const validation = validateCombatIqQuestion(question);
    if (seen.has(question?.id)) validation.errors.push(`duplicate question id: ${question?.id}`);
    if (question?.id) seen.add(question.id);
    const eligible = (!filters.sport || question?.sport === filters.sport)
      && (!filters.audience || question?.audience === filters.audience)
      && (!Number.isInteger(filters.age) || (filters.age >= question?.ageEligibility?.minimum && filters.age <= question?.ageEligibility?.maximum));
    const ownerAuthorized = ["usaw-freestyle-iq1-2027", "usaw-greco-roman-iq1-2027"].includes(filters.ownerAuthorizedFoundationsBankId)
      && filters.ownerAuthorizedFoundationsBankId === bank.bankId
      && bank.releaseAuthorization === "owner-authorized-post-launch-review"
      && question?.reviewStatus === "owner-authorized-post-launch-review";
    const publishable = question?.publicationStatus === "published" && (question?.reviewStatus === "source-verified" || ownerAuthorized);
    if (validation.errors.length || !eligible || !publishable) {
      rejected.push({ id: question?.id || null, reasons: [...validation.errors, ...(!eligible ? ["outside requested pathway"] : []), ...(!publishable ? ["not published and source-verified"] : [])] });
    } else questions.push(Object.freeze(question));
  }
  return { questions: Object.freeze(questions), rejected: Object.freeze(rejected) };
}

export async function loadCombatIqBank(url = "/data/combat-iq/v1/wrestling-pilot.json", filters = {}) {
  const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new Error(`Question bank unavailable (${response.status})`);
  const bank = await response.json();
  return { bank, ...selectPlayableQuestions(bank, filters) };
}

export async function loadCombatIqCatalog(url = "/data/combat-iq/v2/catalog.json") {
  const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new Error(`Question catalog unavailable (${response.status})`);
  return response.json();
}
