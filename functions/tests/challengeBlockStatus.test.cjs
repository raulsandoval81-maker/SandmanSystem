const {test} = require("node:test");
const assert = require("node:assert/strict");
const {evaluateChallengeBlock, nextChallengeCoreRelease} = require("../lib/services/challengeBlock");
const wednesday = Date.parse("2026-11-25T17:00:00Z");
const thursday = Date.parse("2026-11-26T17:00:00Z");
const make = t => ({toMillis: () => t});
const evidence = {strength:make(wednesday), honor:make(thursday)};

test("closed state names exactly the unverified core activity", () => {
  assert.deepEqual(evaluateChallengeBlock(["strength","honor"], {strength:evidence.strength}, thursday,false),
    {open:false, closesAt:null, required:["strength","honor"], pending:["honor"]});
  assert.deepEqual(evaluateChallengeBlock(["strength","honor"], evidence, thursday,true).pending,["strength"]);
});
test("an expired release window identifies the stale activity without widening eligibility", () => {
  const closesAt = nextChallengeCoreRelease("strength",wednesday);
  assert.equal(evaluateChallengeBlock(["strength","honor"], evidence, closesAt-1,false).open,true);
  assert.deepEqual(evaluateChallengeBlock(["strength","honor"], evidence, closesAt,false).pending,["strength"]);
  assert.equal(evaluateChallengeBlock([],evidence,thursday,false).open,false);
});
