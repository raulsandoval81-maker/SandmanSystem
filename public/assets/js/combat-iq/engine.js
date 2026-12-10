const DEFAULT_MILESTONES = Object.freeze({ 5: 5, 10: 10, 15: 15, 20: 20 });

export class CombatIqRunError extends Error {
  constructor(code, message) { super(message); this.name = "CombatIqRunError"; this.code = code; }
}

export function createCombatIqRun({ mode, questions, now = () => Date.now(), durationMs = 60_000, milestones = DEFAULT_MILESTONES }) {
  if (!['learn', 'corner-challenge'].includes(mode)) throw new TypeError("Unsupported COMBAT_IQ mode");
  if (!Array.isArray(questions) || questions.length === 0) throw new TypeError("A playable question bank is required");
  const startedAt = now();
  const limit = mode === "learn" ? null : durationMs;
  let index = 0;
  let answerXp = 0;
  let bonusXp = 0;
  let perfectStreak = 0;
  let finished = false;
  const answered = new Set();
  const awardedMilestones = new Set();
  const breakdown = [];

  function elapsed() { return Math.max(0, now() - startedAt); }
  function expired() { return limit !== null && elapsed() >= limit; }
  function currentQuestion() { return finished || expired() ? null : questions[index] || null; }
  function finishIfNeeded() { if (expired() || index >= questions.length) finished = true; }

  return Object.freeze({
    answer(questionId, optionId) {
      if (finished) throw new CombatIqRunError("run-ended", "This run has ended.");
      if (expired()) { finished = true; throw new CombatIqRunError("late-answer", "Time expired before this answer was received."); }
      if (answered.has(questionId)) throw new CombatIqRunError("duplicate-answer", "This question was already answered.");
      const question = questions[index];
      if (!question || question.id !== questionId) throw new CombatIqRunError("out-of-order", "Answer the current question first.");
      const option = question.answerOptions.find((candidate) => candidate.id === optionId);
      if (!option) throw new CombatIqRunError("invalid-answer", "Choose an available answer.");
      answered.add(questionId);
      answerXp += option.xp;
      let awardedBonus = 0;
      if (option.xp === 5) {
        perfectStreak += 1;
        const configured = Number(milestones[perfectStreak] || 0);
        if (configured > 0 && !awardedMilestones.has(perfectStreak)) {
          awardedMilestones.add(perfectStreak);
          awardedBonus = configured;
          bonusXp += configured;
        }
      } else perfectStreak = 0;
      const result = Object.freeze({ questionId, optionId, xp: option.xp, bonusXp: awardedBonus, perfectStreak, explanation: question.explanation });
      breakdown.push(result);
      index += 1;
      finishIfNeeded();
      return result;
    },
    finish() { finished = true; return this.snapshot(); },
    snapshot() {
      finishIfNeeded();
      return Object.freeze({
        mode, startedAt, finished, questionIndex: index,
        questionCount: questions.length, currentQuestion: currentQuestion(),
        durationMs: limit, timeRemainingMs: limit === null ? null : Math.max(0, limit - elapsed()),
        answerXp, bonusXp, totalXp: answerXp + bonusXp, perfectStreak,
        awardedMilestones: Object.freeze([...awardedMilestones]),
        breakdown: Object.freeze([...breakdown]),
      });
    },
  });
}
