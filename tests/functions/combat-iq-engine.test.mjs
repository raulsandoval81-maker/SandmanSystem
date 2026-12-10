import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createCombatIqRun, CombatIqRunError } from "../../public/assets/js/combat-iq/engine.js";
import { selectPlayableQuestions, validateCombatIqQuestion } from "../../public/assets/js/combat-iq/question-bank.js";

const bank = JSON.parse(await readFile(new URL("../../public/data/combat-iq/v1/wrestling-pilot.json", import.meta.url), "utf8"));
const playable = selectPlayableQuestions(bank, { sport: "wrestling", audience: "Athlete IQ" }).questions;

test("both modes consume the same published, source-verified bank", () => {
  assert.equal(playable.length, bank.questions.length);
  const learn = createCombatIqRun({ mode: "learn", questions: playable }).snapshot();
  const corner = createCombatIqRun({ mode: "corner-challenge", questions: playable }).snapshot();
  assert.equal(learn.currentQuestion.id, corner.currentQuestion.id);
  assert.equal(learn.durationMs, null);
  assert.equal(learn.timeRemainingMs, null);
  assert.equal(corner.durationMs, 60_000);
});

test("invalid, draft, and unpublished questions never enter the playable bank", () => {
  const invalid = { ...playable[0], id: "synthetic-invalid", difficulty: 9 };
  const draft = { ...playable[0], id: "synthetic-draft", reviewStatus: "draft", publicationStatus: "draft" };
  const unpublished = { ...playable[0], id: "synthetic-unpublished", publicationStatus: "unpublished" };
  const selected = selectPlayableQuestions({ questions: [invalid, draft, unpublished] });
  assert.equal(selected.questions.length, 0);
  assert.equal(selected.rejected.length, 3);
  assert.equal(validateCombatIqQuestion(invalid).valid, false);
});

test("Corner Challenge rejects duplicate and late answers", () => {
  let time = 0;
  const run = createCombatIqRun({ mode: "corner-challenge", questions: playable, now: () => time });
  const first = playable[0];
  run.answer(first.id, first.answerOptions[0].id);
  assert.throws(() => run.answer(first.id, first.answerOptions[0].id), (error) => error instanceof CombatIqRunError && error.code === "duplicate-answer");
  time = 60_000;
  assert.throws(() => run.answer(playable[1].id, playable[1].answerOptions[0].id), (error) => error instanceof CombatIqRunError && error.code === "late-answer");
  assert.equal(run.snapshot().finished, true);
});

test("replay creates fresh state", () => {
  const firstRun = createCombatIqRun({ mode: "learn", questions: playable });
  firstRun.answer(playable[0].id, playable[0].answerOptions[0].id);
  const replay = createCombatIqRun({ mode: "learn", questions: playable }).snapshot();
  assert.equal(replay.totalXp, 0);
  assert.equal(replay.questionIndex, 0);
  assert.equal(replay.breakdown.length, 0);
});

test("perfect streak bonuses stack once per configured milestone and 0 or 3 resets", () => {
  const optimal = Array.from({ length: 20 }, (_, index) => ({ ...playable[0], id: `synthetic-optimal-${index}` }));
  const run = createCombatIqRun({ mode: "learn", questions: optimal });
  for (const question of optimal) run.answer(question.id, question.answerOptions.find((option) => option.xp === 5).id);
  const result = run.snapshot();
  assert.deepEqual(result.awardedMilestones, [5, 10, 15, 20]);
  assert.equal(result.answerXp, 100);
  assert.equal(result.bonusXp, 50);
  assert.equal(result.totalXp, 150);

  const resetQuestions = [
    { ...playable[0], id: "synthetic-five" },
    { ...playable[4], id: "synthetic-three" },
    { ...playable[0], id: "synthetic-zero" },
  ];
  const resetRun = createCombatIqRun({ mode: "learn", questions: resetQuestions });
  resetRun.answer(resetQuestions[0].id, resetQuestions[0].answerOptions.find((option) => option.xp === 5).id);
  assert.equal(resetRun.snapshot().perfectStreak, 1);
  resetRun.answer(resetQuestions[1].id, resetQuestions[1].answerOptions.find((option) => option.xp === 3).id);
  assert.equal(resetRun.snapshot().perfectStreak, 0);
  resetRun.answer(resetQuestions[2].id, resetQuestions[2].answerOptions.find((option) => option.xp === 0).id);
  assert.equal(resetRun.snapshot().perfectStreak, 0);
});
