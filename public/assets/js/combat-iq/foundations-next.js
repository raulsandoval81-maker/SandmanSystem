import { evaluateQualification } from "./engine.js";
import { resolveAthleteDisciplineContext } from "../discipline-policy.js";

export const IQ_DIFFICULTIES = Object.freeze(["beginner", "intermediate", "advanced"]);
export const IQ_NEW_MODES = Object.freeze(["Foundations", "Rules Challenge", "Head-to-Head", "Survival", "Ranked"]);
export const IQ_CLASSIC_COUNT = 5;
export const IQ_QUALIFYING_COUNT = 20;
export const IQ_MINIMUM_PER_DIFFICULTY = IQ_CLASSIC_COUNT + IQ_QUALIFYING_COUNT;

export function foundationsWrestlingPack(age) {
  if (!Number.isInteger(age) || age < 0) return null;
  return age < 14 ? "usaw-kids-folkstyle-2027" : "cif-central-hs-folkstyle-2027";
}

export function rankUnlockedIqTier(athlete, discipline, experience) {
  const lane = experience === "mini" ? athlete
    : resolveAthleteDisciplineContext(athlete, discipline).progression;
  const fields = experience === "mini" ? [lane.progressionTier, lane.tier, lane.tierNum, lane.rankNum]
    : [lane.tier, lane.progressionTier, lane.tierCode];
  for (const value of fields) {
    const match = /^(?:T|R)?([0-4])$/i.exec(String(value ?? "").trim());
    if (match) return Number(match[1]);
  }
  return 0;
}

export function iqOneLabel(sport) {
  return sport === "wrestling" ? "Style Switch" : "Ref’s Call";
}

function balanced(question) {
  return Array.isArray(question?.answerOptions) && question.answerOptions.length >= 2
    && question.answerOptions.filter(({ xp }) => xp === 5).length === 1
    && question.answerOptions.every(({ xp }) => xp === 0 || xp === 5);
}

export function questionsForDifficulty(eligibleQuestions, difficulty) {
  if (!IQ_DIFFICULTIES.includes(difficulty)) throw new TypeError("Unknown difficulty");
  const bucket = difficulty === "beginner" ? [1, 2] : difficulty === "intermediate" ? [3] : [4, 5];
  const byId = new Map();
  for (const q of eligibleQuestions) {
    if (q?.id && bucket.includes(q.difficulty) && !byId.has(q.id)) byId.set(q.id, q);
  }
  return [...byId.values()];
}

export function planFoundationsRound(eligibleQuestions, difficulty, offset = 0) {
  const pool = questionsForDifficulty(eligibleQuestions, difficulty);
  const start = pool.length ? ((offset % pool.length) + pool.length) % pool.length : 0;
  const ordered = [...pool.slice(start), ...pool.slice(0, start)];
  const classic = [...ordered.filter((q) => !balanced(q)), ...ordered.filter(balanced)].slice(0, IQ_CLASSIC_COUNT);
  const reserved = new Set(classic.map(({ id }) => id));
  const qualifying = ordered.filter((q) => !reserved.has(q.id) && balanced(q)).slice(0, IQ_QUALIFYING_COUNT);
  return Object.freeze({
    classic: Object.freeze(classic.length === IQ_CLASSIC_COUNT ? classic : []),
    qualifying: Object.freeze(qualifying.length === IQ_QUALIFYING_COUNT ? qualifying : [])
  });
}

export function gradeFoundationsQualifier(questions, answers, currentDifficulty, nextPoolReady) {
  if (!IQ_DIFFICULTIES.includes(currentDifficulty) || questions.length !== IQ_QUALIFYING_COUNT
    || questions.some((q) => !balanced(q)) || new Set(questions.map(({ id }) => id)).size !== IQ_QUALIFYING_COUNT
    || answers.length !== IQ_QUALIFYING_COUNT || new Set(answers.map(({ questionId }) => questionId)).size !== IQ_QUALIFYING_COUNT) {
    throw new RangeError("Qualifying requires 20 distinct fully scored questions");
  }
  const selected = new Map(answers.map(({ questionId, optionId }) => [questionId, optionId]));
  const score = questions.map((q) => {
    const option = q.answerOptions.find(({ id }) => id === selected.get(q.id));
    if (!option) throw new RangeError("Answer does not match the qualifying round");
    return option.xp;
  }).reduce((sum, xp) => sum + xp, 0);
  const result = evaluateQualification({ earnedBaseXp: score, availableBaseXp: 100 });
  const next = IQ_DIFFICULTIES[IQ_DIFFICULTIES.indexOf(currentDifficulty) + 1] ?? null;
  return Object.freeze({ ...result, correct: score / 5, total: IQ_QUALIFYING_COUNT,
    unlockDifficulty: result.passed && nextPoolReady === true ? next : null });
}

export function foundationsDifficultyAccess(questions, previousPasses = {}) {
  const intermediate = previousPasses.beginner === true
    && planFoundationsRound(questions, "intermediate").qualifying.length === IQ_QUALIFYING_COUNT;
  const advanced = intermediate && previousPasses.intermediate === true
    && planFoundationsRound(questions, "advanced").qualifying.length === IQ_QUALIFYING_COUNT;
  return Object.freeze({ beginner: true, intermediate, advanced });
}

// Only approved questions returned by the normal eligibility filter may enter these rounds.
export function planRefCall(eligible, difficulty) {
  const items = questionsForDifficulty(eligible, difficulty).filter((q) =>
    q.reviewStatus === "source-verified" && q.publicationStatus === "published" &&
    q.category === "ref-call" && balanced(q));
  return Object.freeze(items.length >= IQ_CLASSIC_COUNT ? items.slice(0, IQ_CLASSIC_COUNT) : []);
}

export function planStyleSwitch(styles, difficulty) {
  const keys = ["folkstyle", "freestyle", "greco-roman"];
  const byStyle = keys.map((style) => questionsForDifficulty(styles[style] || [], difficulty).filter((q) =>
    q.reviewStatus === "source-verified" && q.publicationStatus === "published" && balanced(q)));
  if (byStyle.some((bank) => bank.length < 2)) return Object.freeze([]);
  const mixed = [0, 1].flatMap((i) => keys.map((style, k) => Object.freeze({
    ...byStyle[k][i], id: style + ":" + byStyle[k][i].id, iqQuestionStyle: style
  })));
  return Object.freeze(mixed);
}

export function createFoundationsSessionDraw(eligibleQuestions, difficulty, { offset = 0, previous = null } = {}) {
  const size = questionsForDifficulty(eligibleQuestions, difficulty).length;
  if (!previous || size <= IQ_CLASSIC_COUNT) {
    return Object.freeze({ ...planFoundationsRound(eligibleQuestions, difficulty, offset), offset });
  }
  const played = new Set(previous.classic.map(({ id }) => id));
  // Try the next block first; if eligibility or partial-credit constraints limit variety,
  // use the draw that differs most without reducing the qualifying pool.
  let best = previous;
  let overlap = played.size;
  for (let n = 0; n < size; n += 1) {
    const nextOffset = (previous.offset + IQ_CLASSIC_COUNT + n) % size;
    const next = planFoundationsRound(eligibleQuestions, difficulty, nextOffset);
    if (!next.classic.length || next.qualifying.length < previous.qualifying.length) continue;
    const repeats = next.classic.filter(({id}) => played.has(id)).length;
    if (repeats < overlap) { best = Object.freeze({ ...next, offset: nextOffset }); overlap = repeats; }
    if (!overlap) break;
  }
  return best;
}
