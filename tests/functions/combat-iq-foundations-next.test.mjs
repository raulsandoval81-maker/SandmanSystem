import assert from "node:assert/strict";
import test from "node:test";
import { createFoundationsSessionDraw, foundationsDifficultyAccess, foundationsWrestlingPack, gradeFoundationsQualifier, iqOneLabel, planFoundationsRound, planRefCall, planStyleSwitch, rankUnlockedIqTier } from "../../public/assets/js/combat-iq/foundations-next.js";

import { loadCombatIqProgress, recordCombatIqRound } from "../../public/assets/js/combat-iq/progress.js";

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

test("difficulty passes persist without importing any old local IQ tier", () => {
  const map = new Map();
  const storage = {getItem: key => map.get(key) || null, setItem: (key, value) => map.set(key,value)};
  const prior = {schemaVersion:1,tier:4,packs:{test:{reviewQueue:["prior"]}}};
  recordCombatIqRound(storage,"synthetic",prior,{packId:"test",breakdown:[{questionId:"miss",xp:0}],
    verifiedDifficulty:"beginner"});
  const current = loadCombatIqProgress(storage,"synthetic");
  assert.equal(current.tier,0);
  assert.deepEqual(current.packs.test.reviewQueue,["prior","miss"]);
  assert.deepEqual(current.packs.test.difficultyPasses,{beginner:true});
  const intermediate = questions.map(q => ({...q,difficulty:3}));
  const advanced = questions.map(q => ({...q,difficulty:5}));
  assert.deepEqual(foundationsDifficultyAccess(intermediate,{beginner:true}),{beginner:true,intermediate:true,advanced:false});
  assert.deepEqual(foundationsDifficultyAccess(advanced,{beginner:true,intermediate:true}),{beginner:true,intermediate:false,advanced:false});
  assert.deepEqual(foundationsDifficultyAccess([...intermediate,...advanced],{beginner:true,intermediate:true}),{beginner:true,intermediate:true,advanced:true});
});

test("a partial-credit question cannot sneak into the binary qualifier", () => {
  const incomplete = questions.map((q,i) => i<6 ? {...q, answerOptions:[...q.answerOptions,{id:"partial",xp:3}]} : q);
  assert.equal(planFoundationsRound(incomplete,"beginner").qualifying.length,0);
  assert.equal(planFoundationsRound(questions,"beginner",6).qualifying.length,20);
});

test("IQ 1 uses reviewed Ref's Call cards and requires all three styles for Style Switch", () => {
  const q = questions.slice(0, 5).map(row => ({...row, category:"ref-call",
    reviewStatus:"source-verified", publicationStatus:"published"}));
  assert.equal(planRefCall(q,"beginner").length,5);
  assert.equal(planRefCall(q.map(row=>({...row,publicationStatus:"draft"})),"beginner").length,0);
  assert.equal(planStyleSwitch({folkstyle:q,freestyle:q},"beginner").length,0);
  const mixed = planStyleSwitch({folkstyle:q,freestyle:q,"greco-roman":q},"beginner");
  assert.deepEqual(mixed.map(({iqQuestionStyle})=>iqQuestionStyle),["folkstyle","freestyle","greco-roman","folkstyle","freestyle","greco-roman"]);
  assert.equal(new Set(mixed.map(({id})=>id)).size,6);
});

test("Classic replay rotates the five, leaving a separate qualifier every time", () => {
  for (let offset = 0; offset < 25; offset += 1) {
    const first = createFoundationsSessionDraw(questions, "beginner", {offset});
    const next = createFoundationsSessionDraw(questions, "beginner", {previous:first});
    assert.equal(next.classic.length,5);
    assert.equal(next.qualifying.length,20);
    assert.equal(next.classic.filter(q=>first.classic.some(old=>q.id===old.id)).length,0);
    assert.equal(next.classic.filter(q=>next.qualifying.some(test=>q.id===test.id)).length,0);
  }
});
