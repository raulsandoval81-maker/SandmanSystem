import assert from "node:assert/strict";
import test from "node:test";
import { foundationsWrestlingPack, gradeFoundationsQualifier, iqOneLabel, planFoundationsRound, rankUnlockedIqTier } from "../../public/assets/js/combat-iq/foundations-next.js";

const questions = Array.from({length: 25}, (_, i) => ({ id: "b" + i, difficulty: 1,
  answerOptions: [{ id: "right", xp: 5 }, {id: "wrong", xp: 0}] }));

test("the school ruleset starts at 14 without including club Folkstyle", () => {
  assert.equal(foundationsWrestlingPack(13), "usaw-kids-folkstyle-2027");
  assert.equal(foundationsWrestlingPack(14), "cif-central-hs-folkstyle-2027");
  assert.equal(foundationsWrestlingPack(null), null);
});

test("rank controls IQ modes for the active sport, not quiz or practice stats", () => {
  const athlete = { primaryDiscipline: "wrestling", progressionTier: "T3",
    disciplines: { boxing: { progressionTier: "T1" } }};
  assert.equal(rankUnlockedIqTier(athlete, "boxing", "full"), 1);
  assert.equal(rankUnlockedIqTier(athlete, "wrestling", "full"), 3);
  assert.equal(rankUnlockedIqTier({progressionTier:"T2"}, "wrestling", "mini"), 2);
  assert.equal(rankUnlockedIqTier({quizTier:4, stripeCount:4}, "boxing", "mini"), 0);
  assert.equal(iqOneLabel("wrestling"), "Style Switch");
  assert.equal(iqOneLabel("boxing"), "Ref’s Call");
});

test("Classic and qualifying draws are separate and never borrow another difficulty", () => {
  const {classic, qualifying} = planFoundationsRound(questions, "beginner");
  assert.equal(classic.length, 5);
  assert.equal(qualifying.length, 20);
  assert.equal(new Set([...classic, ...qualifying].map(({id}) => id)).size, 25);
  assert.equal(planFoundationsRound(questions.slice(0,24),"beginner").qualifying.length,0);
  assert.equal(planFoundationsRound(questions,"intermediate").classic.length,0);
});

test("17 of 20 qualifies; it unlocks only a ready difficulty, never a rank", () => {
  const { qualifying } = planFoundationsRound(questions, "beginner");
  const answers=(correct)=>qualifying.map(({id},index)=>({questionId:id,optionId:index<correct?"right":"wrong"}));
  assert.deepEqual(gradeFoundationsQualifier(qualifying,answers(17),"beginner",true),
    {passed:true,percent:85,correct:17,total:20,unlockDifficulty:"intermediate"});
  assert.equal(gradeFoundationsQualifier(qualifying,answers(16),"beginner",true).unlockDifficulty,null);
  assert.equal(gradeFoundationsQualifier(qualifying,answers(17),"beginner",false).unlockDifficulty,null);
  assert.equal(gradeFoundationsQualifier(qualifying,answers(20),"advanced",true).unlockDifficulty,null);
  assert.throws(()=>gradeFoundationsQualifier(qualifying,answers(17).slice(0,19),"beginner",true));
});
