import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { repCount, bestReps, workoutEvidence, splitSpartanEvidence, recordedRoundTotals } from "../../public/assets/js/spartan-workout-results.js";
test("accepts one clear count, including zero, and rejects ambiguous speech", () => {
  for (const [words,expected] of [["eighteen reps",18],["twenty-one",21],["zero",0],["52.",52],["18 or 20",null],["I have 6",null],[-2,null],[1000,null],["",null]]) {
    assert.equal(repCount(words),expected);
  }
});
test("round summaries preserve blanks and highlight only the best set per movement", () => {
  const moves=["Push-ups","Rows"], rows=[[15,null],[18,0],[17,22],[null,20]];
  assert.deepEqual(bestReps(moves,rows),["Push-ups: 18","Rows: 22"]);
  const unrecorded = workoutEvidence(moves,[[null,null]]);
  assert.match(unrecorded,/Best per move: None recorded/);
  assert.match(unrecorded,/Round 1: —, —/);
  assert.deepEqual(splitSpartanEvidence(unrecorded).rows,[[null,null]]);
  const evidence="Q1: Kept pace\n\n"+workoutEvidence(moves,rows)+"\n\nBest Set: Rows 22";
  assert.deepEqual(splitSpartanEvidence(evidence),{response:"Q1: Kept pace",manual:"Rows 22",rows});
  assert.deepEqual(splitSpartanEvidence("Only notes\n\nBest Set: 14 push-ups"),{response:"Only notes",manual:"14 push-ups",rows:[]});
});
test("both travel paths submit existing text evidence, not audio or automatic XP",()=>{
  for (const track of ["f4","f8"]) {
    const lane="public/athletes/lanes/"+track+"-conditioning";
    const js=readFileSync(lane+"/"+track+"-conditioning.js","utf8");
    assert.match(js,/spartan \? mountSpartanClock\(container, session, \{ editable:isEditable/);
    assert.match(js,/spartanAction\("submit", \{\s*athleteId, sessionN, evidence: body,\s*\.\.\.\(isRevision \? \{ revision: spartan\.state\.session\.revision \} : \{\}\),\s*\}\)/);
    assert.doesNotMatch(js,/spartanAction\("approve"/);
    assert.match(readFileSync(lane+"/index.html","utf8"),/spartan-workout-clock\.css/);
  }
});

test("round chart totals identify unrecorded sets without interpreting them as zero",()=>{
  assert.deepEqual(recordedRoundTotals([[12,null,0],[null,null,null],[8,10,12]]),[
    {total:12,count:2,expected:3},{total:0,count:0,expected:3},{total:30,count:3,expected:3}
  ]);
});
