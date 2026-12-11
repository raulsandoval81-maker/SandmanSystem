import { gradeMatchDecisionsQualifier, matchDecisionsDifficultyAccess, matchDecisionsPool, matchDecisionsBankReady,
  matchDecisionsProgressKey, planMatchDecisionsRound, MATCH_DIFFICULTIES } from "./match-decisions.mjs";

export function createMatchDecisionsSession({eligible, packId, rankTier, athleteId, storage, random = Math.random}) {
  const modePackKey = matchDecisionsProgressKey(packId);
  if (typeof athleteId !== "string" || !athleteId.trim()) throw new TypeError("Athlete context is required");
  const storageKey = "sandman-iq-matches:v1:" + encodeURIComponent(athleteId) + ":" + modePackKey;
  const draws = new Map();
  const volatile = {};

  function readPasses() {
    let saved;
    try { saved = JSON.parse(storage.getItem(storageKey) || "null"); } catch { /* Session works without storage. */ }
    const passes = {...volatile};
    for (const d of MATCH_DIFFICULTIES) if (saved?.[d] === true) passes[d] = true;
    return passes;
  }
  const access = () => matchDecisionsDifficultyAccess(eligible, packId, {rankTier, passes:readPasses()});
  function recordPass(difficulty) {
    const next = {...readPasses(), [difficulty]:true};
    volatile[difficulty] = true;
    try { storage.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep progress until this session ends. */ }
  }
  function start(difficulty, kind) {
    if (!access()[difficulty] || !["classic","qualifying"].includes(kind)) throw new RangeError("Round unavailable");
    let state = draws.get(difficulty);
    if (!state || (kind === "classic" && state.lastClassic.length)) {
      const lastClassic = state?.lastClassic || [];
      const offset = Math.floor(random() * matchDecisionsPool(eligible, packId, difficulty).length);
      state = { draw:planMatchDecisionsRound(eligible, packId, difficulty, offset, lastClassic), lastClassic };
      draws.set(difficulty, state);
    }
    const round = state.draw[kind];
    if (kind === "classic") state.lastClassic = round;
    let index = 0;
    const choices = [];
    let result = null;
    return Object.freeze({
      question: () => round[index] ?? null,
      progress: () => ({number:index+1,total:round.length}),
      answer(optionId) {
        const item = round[index];
        if (!item || choices.length !== index) return null;
        const answer = item.answerOptions.find(o => o.id === optionId);
        if (!answer) return null;
        choices.push({questionId:item.id,optionId,points:answer.points});
        return kind === "classic" ? {points:answer.points,feedback:answer.feedback} : {recorded:true};
      },
      next() { if (choices.length !== index+1 || result) return false; index++; return true; },
      finish() {
        if (result) return result;
        if (index !== round.length) throw new RangeError("Round is incomplete");
        if (kind === "qualifying") {
          const next = MATCH_DIFFICULTIES[MATCH_DIFFICULTIES.indexOf(difficulty)+1];
          const ready = Boolean(next && matchDecisionsBankReady(eligible,packId,next));
          result = gradeMatchDecisionsQualifier(round,choices,packId,difficulty,ready);
          if (result.passed) recordPass(difficulty);
          result = Object.freeze({...result, review: Object.freeze(choices.map((choice, i) => {
            const question = round[i];
            const option = question.answerOptions.find(o => o.id === choice.optionId);
            return Object.freeze({prompt:question.prompt, points:choice.points, feedback:option.feedback});
          }))});
        } else {
          result = Object.freeze({points:choices.reduce((n,c)=>n+c.points,0),possible:round.length*5});
        }
        return result;
      },
    });
  }
  return Object.freeze({access,start});
}
