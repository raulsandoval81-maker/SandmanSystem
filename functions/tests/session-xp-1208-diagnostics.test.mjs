import assert from "node:assert/strict";
import { test } from "node:test";
import { awardDiagnostic, collectAwardDiagnostics } from "../scripts/session-xp-1208-live-acceptance.mjs";

const award = (xp, mode = "automatic") => ({ sessionAwardMode: mode, result: { delta: xp } });

test("diagnostic reports distinct award, count, mode, timing, and hold outcomes", () => {
  for (const [scenario, lane, rows, issue] of [
    ["early", "iron", [award(10)], "unexpected_award"],
    ["hold", "spartan", [award(5)], "unexpected_award"],
    ["due", "honor", [], "missing_award"],
    ["race", "iron", [award(10), award(10, "coach")], "duplicate_awards"],
    ["due", "honor", [award(10, "coach")], "wrong_award_mode"],
    ["immediate", "honor", [award(5, "coach")], "wrong_xp_amount"],
    ["immediate", "honor", [award(10, "coach")], null],
    ["due", "honor", [award(5)], null],
  ]) {
    assert.equal(awardDiagnostic(scenario, lane, rows, true).issue, issue);
  }
  assert.equal(awardDiagnostic("due", "honor", [award(5)], false).issue, "honor_reflection_changed");
});

test("diagnostics never copy receipt IDs, notes, UIDs, or arbitrary fields", () => {
  const report = awardDiagnostic("due", "honor", [
    { ...award("never included", "synthetic private field"), id: "hidden-document-id",
      uid: "hidden-member-id", note: "hidden-note" },
  ], true);
  assert.deepEqual(report.observed, { count:1, awards:[{ mode:"unknown", xp:null }], honorReflectionPreserved:true });
  assert(!JSON.stringify(report).includes("hidden"));
});

test("reports every case despite a mismatch or failed read, saving each before returning", async () => {
  const rows = [
    { uid: "never copied", lane:"spartan", scenario:"due" },
    { uid: "also private", lane:"iron", scenario:"race" },
    { uid: "never logged", lane:"honor", scenario:"hold" },
  ];
  const saved = [];
  const result = await collectAwardDiagnostics(rows, async ({lane}) => {
    if (lane === "spartan") return { rows:[] };
    if (lane === "iron") throw Error("raw error details never saved");
    return { rows:[], reflectionPreserved:true };
  }, (partial) => saved.push(structuredClone(partial)));
  assert.deepEqual(saved.map(p => p.length), [1,2,3]);
  assert.deepEqual(result.map(x => x.issue), ["missing_award","could_not_read_case",null]);
  assert.deepEqual(saved.at(-1), result);
  assert(!JSON.stringify(saved).includes("never"));
});

test("a failed receipt save stops collection; no test can pass without saved observations", async () => {
  let reads=0;
  await assert.rejects(collectAwardDiagnostics(Array(2).fill({scenario:"due",lane:"spartan"}),
    async () => {reads++; return { rows:[award(5)] };},
    () => {throw Error("receipt unavailable");}), /receipt unavailable/);
  assert.equal(reads, 1);
});
