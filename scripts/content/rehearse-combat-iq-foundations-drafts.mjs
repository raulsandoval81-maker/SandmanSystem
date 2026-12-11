import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createFoundationsSessionDraw, gradeFoundationsQualifier} from "../../public/assets/js/combat-iq/foundations-next.js";
import {validateCombatIqQuestion} from "../../public/assets/js/combat-iq/question-bank.js";

// Rehearse draft data offline. Never write bank files or change publication status.
const root = new URL("../../", import.meta.url);
const spans = [
  ["usaw-kids-folkstyle-2027", 7, 13],
  ["cif-central-hs-folkstyle-2027", 14, 120],
  ["ifma-youth-core-2026", 8, 17],
  ["usa-boxing-core-2026", 14, 120],
];
const read = async path => JSON.parse(await readFile(new URL(path, root), "utf8"));
let count = 0;
for (const [id, min, max] of spans) {
  const {questions} = await read("docs/combat-iq/qualifier-candidates/" + id + ".json");
  assert.equal(questions.length, 25, id);
  assert.equal(new Set(questions.map(q => q.id)).size, 25, id);
  assert.equal(new Set(questions.map(q => q.prompt.trim().toLowerCase())).size, 25, id);
  for (const q of questions) {
    const report = validateCombatIqQuestion(q);
    assert(report.valid, q.id + " " + report.errors.join("; "));
    assert.equal(q.publicationStatus, "draft", q.id);
    assert.equal(q.answerOptions.filter(a => a.xp === 5).length, 1, q.id);
    assert(q.answerOptions.every(a => a.xp === 5 || a.xp === 0), q.id);
    assert(q.ageEligibility.minimum <= min && q.ageEligibility.maximum >= max, q.id);
  }
  for (let offset = 0; offset < 25; offset++) {
    const first = createFoundationsSessionDraw(questions, "beginner", {offset});
    const replay = createFoundationsSessionDraw(questions, "beginner", {offset, previous: first});
    const firstIds = new Set(first.classic.map(q => q.id));
    const replayIds = new Set(replay.classic.map(q => q.id));
    assert.equal(firstIds.size, 5, id);
    assert.equal(replayIds.size, 5, id);
    assert([...replayIds].every(key => !firstIds.has(key)), id);
    assert.equal(new Set(replay.qualifying.map(q => q.id)).size, 20, id);
    assert(replay.qualifying.every(q => !replayIds.has(q.id)), id);
    for (const [correct, passed] of [[16, false], [17, true]]) {
      const answers = replay.qualifying.map((q, i) => ({questionId: q.id, optionId: q.answerOptions.find(a => a.xp === (i < correct ? 5 : 0)).id}));
      const outcome = gradeFoundationsQualifier(replay.qualifying, answers, "beginner", false);
      assert.equal(outcome.passed, passed, id);
      assert.equal(outcome.unlockDifficulty, null, id + " draft does not include an Intermediate pool");
    }
    count++;
  }
  console.log(id + ": 25 draft questions, ages " + min + "–" + max + "; 5 + 20 and score boundaries pass");
}
console.log("PASS: " + count + " draft round rotations. No publication or staging implied.");
