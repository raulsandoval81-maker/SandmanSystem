export const MATCH_DIFFICULTIES = Object.freeze(["beginner", "intermediate", "advanced"]);
export const MATCH_CLASSIC_COUNT = 5;
export const MATCH_QUALIFIER_COUNT = 20;
export const MATCH_POOL_MINIMUM = 25;
export const MATCH_PASS_POINTS = 85;

export function matchDecisionsProgressKey(packId) {
  if (typeof packId !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(packId)) {
    throw new TypeError("A valid ruleset ID is required");
  }
  return "match-decisions:" + packId;
}

function validScenario(q, difficulty, packId) {
  const options = q?.answerOptions;
  const expected = difficulty === "beginner" ? 2 : 3;
  const scores = difficulty === "beginner" ? [0, 5] : [0, 3, 5];
  return q?.packId === packId && q.difficulty === difficulty
    && typeof q.id === "string" && !!q.id.trim()
    && typeof q.prompt === "string" && !!q.prompt.trim()
    && Array.isArray(options) && options.length === expected
    && new Set(options.map(o => o?.id)).size === expected
    && options.every(o => typeof o?.id === "string" && o.id.trim()
      && typeof o.text === "string" && o.text.trim()
      && typeof o.feedback === "string" && o.feedback.trim())
    && scores.every(score => options.filter(o => o.points === score).length === 1);
}

export function matchDecisionsFamily(q) {
  return typeof q?.decisionFamily === "string" && /^[a-z0-9][a-z0-9-]*$/.test(q.decisionFamily)
    ? q.decisionFamily : null;
}

export function matchDecisionsPool(eligible, packId, difficulty) {
  matchDecisionsProgressKey(packId);
  if (!MATCH_DIFFICULTIES.includes(difficulty)) throw new TypeError("Unknown difficulty");
  const seen = new Set();
  return eligible.filter(q => (q?.reviewStatus === "coach-verified" || q?.reviewStatus === "owner-authorized-post-launch-review") && q.publicationStatus === "published"
    && validScenario(q, difficulty, packId) && matchDecisionsFamily(q)
    && ["assessment", "practice"].includes(q.roundUse) && !seen.has(q.id) && seen.add(q.id));
}

function assessmentRepresentatives(pool) {
  const family = new Set();
  return pool.filter(q => q.roundUse === "assessment" && !family.has(q.decisionFamily) && family.add(q.decisionFamily));
}

export function matchDecisionsBankReady(eligible, packId, difficulty) {
  return assessmentRepresentatives(matchDecisionsPool(eligible, packId, difficulty)).length >= MATCH_POOL_MINIMUM;
}

export function planMatchDecisionsRound(eligible, packId, difficulty, offset = 0, previous = []) {
  if (!Number.isSafeInteger(offset)) throw new TypeError("Invalid draw offset");
  const pool = matchDecisionsPool(eligible, packId, difficulty);
  const assessment = assessmentRepresentatives(pool);
  if (assessment.length < MATCH_POOL_MINIMUM) return { classic: [], qualifying: [] };
  // Rotate assessment families first. Their extra practice variants cannot fill
  // a hole in the graded bank or leak an answer from Classic into qualifying.
  const index = ((offset % assessment.length) + assessment.length) % assessment.length;
  const ordered = [...assessment.slice(index), ...assessment.slice(0, index)];
  const played = new Set(previous.map(matchDecisionsFamily));
  const classicFamilies = [...ordered.filter(q => !played.has(q.decisionFamily)),
    ...ordered.filter(q => played.has(q.decisionFamily))].slice(0, MATCH_CLASSIC_COUNT);
  const classic = classicFamilies.map(q => {
    const variants = [q, ...pool.filter(card => card.roundUse === "practice" && card.decisionFamily === q.decisionFamily)];
    const variantIndex = ((offset % variants.length) + variants.length) % variants.length;
    return variants[variantIndex];
  });
  const reserved = new Set(classic.map(q => q.decisionFamily));
  const qualifying = ordered.filter(q => !reserved.has(q.decisionFamily)).slice(0, MATCH_QUALIFIER_COUNT);
  return { classic, qualifying };
}

export function gradeMatchDecisionsQualifier(round, answers, packId, difficulty, nextPoolReady = false) {
  if (round.length !== MATCH_QUALIFIER_COUNT || matchDecisionsPool(round, packId, difficulty).length !== MATCH_QUALIFIER_COUNT
      || assessmentRepresentatives(round).length !== MATCH_QUALIFIER_COUNT
      || answers.length !== MATCH_QUALIFIER_COUNT
      || new Set(answers.map(a => a.questionId)).size !== MATCH_QUALIFIER_COUNT) {
    throw new RangeError("A qualifier requires 20 distinct reviewed scenarios and answers");
  }
  const selected = new Map(answers.map(a => [a.questionId, a.optionId]));
  const points = round.reduce((total, q) => {
    const option = q.answerOptions.find(o => o.id === selected.get(q.id));
    if (!option) throw new RangeError("Answer does not match the qualifying round");
    return total + option.points;
  }, 0);
  const passed = points >= MATCH_PASS_POINTS;
  const next = MATCH_DIFFICULTIES[MATCH_DIFFICULTIES.indexOf(difficulty) + 1] ?? null;
  return Object.freeze({ points, possible: 100, passed, unlockDifficulty: passed && nextPoolReady === true ? next : null });
}

export function matchDecisionsDifficultyAccess(eligible, packId, { rankTier = 0, passes = {} } = {}) {
  const ready = difficulty => matchDecisionsBankReady(eligible, packId, difficulty);
  const beginner = Number.isInteger(rankTier) && rankTier >= 1 && ready("beginner");
  const intermediate = beginner && passes.beginner === true && ready("intermediate");
  const advanced = intermediate && passes.intermediate === true && ready("advanced");
  return Object.freeze({ beginner, intermediate, advanced });
}
