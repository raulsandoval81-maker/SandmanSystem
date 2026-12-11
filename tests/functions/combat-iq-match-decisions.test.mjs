import test from "node:test";
import assert from "node:assert/strict";
import { gradeMatchDecisionsQualifier, matchDecisionsDifficultyAccess, matchDecisionsPool,
  matchDecisionsProgressKey, matchDecisionsBankReady, planMatchDecisionsRound } from "../../public/assets/js/combat-iq/match-decisions.mjs";

const pack = "usa-boxing-core-2026";
function fixture(difficulty, n = 25) {
  return Array.from({length:n}, (_, i) => ({
    id: difficulty + "-" + i, packId: pack, difficulty, decisionFamily: "test-case-" + i, roundUse:"assessment",
    prompt: "Test fixture " + i, reviewStatus: "coach-verified", publicationStatus: "published",
    answerOptions: (difficulty === "beginner" ? [0, 5] : [0, 3, 5])
      .map(points => ({id: String(points), text:"Option " + points, feedback:"Feedback", points}))
  }));
}

test("uses 5 Classic and 20 distinct qualifying scenarios; replays replace the 5", () => {
  const pool = fixture("beginner");
  for (let i = 0; i < 25; i++) {
    const first = planMatchDecisionsRound(pool, pack, "beginner", i);
    const replay = planMatchDecisionsRound(pool, pack, "beginner", i, first.classic);
    assert.equal(first.classic.length, 5);
    assert.equal(replay.classic.length, 5);
    assert.equal(replay.qualifying.length, 20);
    assert.equal(new Set([...replay.classic, ...replay.qualifying].map(q => q.id)).size, 25);
    assert.equal(new Set([...first.classic, ...replay.classic].map(q => q.id)).size, 10);
  }
});

test("84 fails, 85 passes with partial credit, and unready pools remain locked", () => {
  const round = fixture("intermediate", 20);
  const grade = (scores, ready) => gradeMatchDecisionsQualifier(round,
    round.map((q,i) => ({questionId:q.id, optionId:String(scores[i] ?? 0)})), pack, "intermediate", ready);
  assert.deepEqual(grade([...Array(15).fill(5), 3, 3, 3], true), {points:84,possible:100,passed:false,unlockDifficulty:null});
  assert.deepEqual(grade([...Array(14).fill(5), ...Array(5).fill(3)], true), {points:85,possible:100,passed:true,unlockDifficulty:"advanced"});
  assert.equal(grade(Array(17).fill(5), false).unlockDifficulty, null);
});

test("Beginner has two options and passes at 17 of 20 full credit", () => {
  const round = fixture("beginner", 20);
  for (const n of [16,17]) {
    const answers = round.map((q,i) => ({questionId:q.id,optionId:i<n?"5":"0"}));
    assert.equal(gradeMatchDecisionsQualifier(round, answers, pack, "beginner", true).passed, n===17);
  }
});

test("rank and independent passes gate access; incomplete, draft and foreign banks stay out", () => {
  const beginner = fixture("beginner"), intermediate = fixture("intermediate"), advanced = fixture("advanced");
  const all = [...beginner, ...intermediate, ...advanced];
  assert.deepEqual(matchDecisionsDifficultyAccess(all, pack, {rankTier:0,passes:{beginner:true,intermediate:true}}), {beginner:false,intermediate:false,advanced:false});
  assert.deepEqual(matchDecisionsDifficultyAccess(all, pack, {rankTier:1,passes:{beginner:true}}), {beginner:true,intermediate:true,advanced:false});
  assert.deepEqual(matchDecisionsDifficultyAccess(all, pack, {rankTier:1,passes:{beginner:true,intermediate:true}}), {beginner:true,intermediate:true,advanced:true});
  assert.equal(matchDecisionsDifficultyAccess(beginner.slice(1), pack, {rankTier:1}).beginner, false);
  assert.equal(matchDecisionsPool([beginner[0],beginner[0],{...beginner[1],publicationStatus:"draft"},{...beginner[2],packId:"other"}],pack,"beginner").length,1);
  assert.notEqual(matchDecisionsProgressKey(pack), pack);
});

test("rejects malformed scores, duplicate cards and wrong option IDs", () => {
  const bad = fixture("advanced", 20);
  const answers = bad.map(q => ({questionId:q.id,optionId:"bogus"}));
  assert.throws(() => gradeMatchDecisionsQualifier(bad, answers, pack, "advanced"), /Answer does not match/);
  bad[0].answerOptions[0].points = 5;
  assert.throws(() => gradeMatchDecisionsQualifier(bad, answers, pack, "advanced"), /distinct reviewed/);
});

import { foundationsStylePacks } from "../../public/assets/js/combat-iq/foundations-style-packs.mjs";
test("Foundations starts with age-specific folkstyle; Freestyle needs a reviewed pool, Greco also needs age 14+", () => {
  const packs = [
    ["usaw-kids-folkstyle-2027","folkstyle"], ["cif-central-hs-folkstyle-2027","folkstyle"],
    ["club-free","freestyle"], ["club-greco","greco-roman"],
  ].map(([id,style])=>({id,style,sport:"wrestling"}));
  const ids=(age, readyPackIds)=>foundationsStylePacks(packs,{age,activeDiscipline:"wrestling",readyPackIds}).map(p=>p.id);
  assert.deepEqual(ids(13, ["club-free","club-greco"]), ["usaw-kids-folkstyle-2027","club-free"]);
  assert.deepEqual(ids(14, ["club-free","club-greco"]), ["cif-central-hs-folkstyle-2027","club-free","club-greco"]);
  assert.deepEqual(ids(14, []), ["cif-central-hs-folkstyle-2027"]);
  assert.deepEqual(ids(null, ["club-greco"]), []);
  assert.deepEqual(foundationsStylePacks(packs.slice(0,1), {age:14,activeDiscipline:"wrestling"}), []);
  assert.deepEqual(foundationsStylePacks([...packs,{id:"boxing",sport:"boxing"}],{age:14,activeDiscipline:"boxing"}), [{id:"boxing",sport:"boxing"}]);
});

import { createMatchDecisionsSession } from "../../public/assets/js/combat-iq/match-decisions-session.mjs";
test("qualifying progress is isolated from Classic, Foundations and other athletes", () => {
  const state = new Map();
  const storage = {getItem:key=>state.get(key),setItem:(key,value)=>state.set(key,value)};
  state.set("sandman-combat-iq-progress:a", JSON.stringify({packs:{[pack]:{difficultyPasses:{beginner:true}}}}));
  const eligible = [...fixture("beginner"),...fixture("intermediate")];
  const make=(athleteId,rankTier=1)=>createMatchDecisionsSession({eligible,packId:pack,rankTier,athleteId,storage,random:()=>0});
  const a = make("a");
  assert.equal(a.access().intermediate,false);
  const play = (run, n) => {
    let i=0;
    while(run.question()) {
      const response = run.answer(i++<n?"5":"0");
      assert.notEqual(response,null);
      assert.equal(run.answer("5"),null);
      assert.equal(run.next(),true);
    }
    return run.finish();
  };
  const classic = a.start("beginner","classic");
  assert.equal(play(classic,5).points,25);
  assert.equal(a.access().intermediate,false);
  const qualifier = a.start("beginner","qualifying");
  assert.throws(()=>qualifier.finish(),/incomplete/);
  assert.equal(qualifier.question().id,"beginner-5");
  assert.equal(play(qualifier,17).points,85);
  assert.equal(make("a").access().intermediate,true);
  assert.equal(make("b").access().intermediate,false);
  assert.equal(make("a",0).access().intermediate,false);
  assert.equal(state.size,2);
});

test("related short-bank cards cannot open a difficulty even with unique prompts and IDs", () => {
  const related = fixture("beginner").map((q, i) => ({...q, decisionFamily: "same-decision-" + (i % 10)}));
  assert.equal(matchDecisionsPool(related, pack, "beginner").length, 25);
  assert.equal(matchDecisionsBankReady(related, pack, "beginner"), false);
  assert.equal(matchDecisionsDifficultyAccess(related, pack, {rankTier:1}).beginner, false);
  assert.deepEqual(planMatchDecisionsRound(related, pack, "beginner", 2), {classic:[],qualifying:[]});
});

test("all offsets and replays keep one family per card; practice variants never enter qualifying", () => {
  const base = fixture("advanced");
  const variants = base.map((q, i) => ({...q, id:"practice-"+i, prompt:"Variation "+i, roundUse:"practice"}));
  const all = [...base, ...variants, {...base[0],id:"duplicate-assessment"}];
  for(let i = 0; i < 25; i++) {
    const draw = planMatchDecisionsRound(all, pack, "advanced", i);
    const replay = planMatchDecisionsRound(all, pack, "advanced", i, draw.classic);
    assert.equal(new Set([...draw.classic, ...draw.qualifying].map(q => q.decisionFamily)).size, 25);
    assert.equal(new Set([...draw.classic, ...replay.classic].map(q => q.decisionFamily)).size, 10);
    assert.equal(new Set([...replay.classic, ...replay.qualifying].map(q => q.decisionFamily)).size, 25);
    assert.ok(draw.qualifying.every(q=>q.roundUse==="assessment"));
    assert.ok(replay.qualifying.every(q=>q.roundUse==="assessment"));
    if (i%2) assert.ok(draw.classic.every(q=>q.roundUse==="practice"));
  }
});

test("grader independently rejects repeat families, missing tags and practice-only cards", () => {
  const base = fixture("advanced", 20);
  const answers = base.map(q=>({questionId:q.id,optionId:"5"}));
  for (const tweak of [{decisionFamily:base[1].decisionFamily},{decisionFamily:undefined},{roundUse:"practice"}]) {
    assert.throws(()=>gradeMatchDecisionsQualifier([{...base[0],...tweak},...base.slice(1)],answers,pack,"advanced"), /distinct reviewed/);
  }
});

test("Classic explains immediately; qualifier saves feedback until the submitted result", () => {
  const eligible=fixture("beginner");
  const session=createMatchDecisionsSession({eligible,packId:pack,rankTier:1,athleteId:"synthetic",random:()=>0});
  assert.equal(session.start("beginner","classic").answer("5").feedback,"Feedback");
  const run=session.start("beginner","qualifying");
  for(let i=0;i<20;i++){
    assert.deepEqual(run.answer("5"),{recorded:true});
    assert.ok(run.next());
  }
  const result=run.finish();
  assert.equal(result.points,100);
  assert.equal(result.review.length,20);
  assert.equal(result.review[0].feedback,"Feedback");
});
