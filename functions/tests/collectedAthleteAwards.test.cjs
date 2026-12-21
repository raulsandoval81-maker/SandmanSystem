const test = require("node:test");
const assert = require("node:assert/strict");
const {normalizeCollectedAward,legacyCollectedBadges,collectedAwardTransition} =
  require("../lib/modules/athlete/collectedAthleteAwards.js");

const white = {kind:"belt",track:"teen",sport:"wrestling",tier:"T0"};

test("award keys separate rank, sport, track, and kind", () => {
  assert.equal(normalizeCollectedAward(white).id, "belt_teen_wrestling_T0");
  for (const variant of [{tier:"T1"},{sport:"boxing"},{track:"adult"},{kind:"badge"}]) {
    assert.notEqual(normalizeCollectedAward({...white,...variant}).id,normalizeCollectedAward(white).id);
  }
  assert.equal(normalizeCollectedAward({...white,track:"adult",tier:"T2"}).rank,"Champion");
  assert.equal(normalizeCollectedAward({...white,sport:"kickboxing"}).sport,"muay-thai");
  for (const variant of [{tier:"T9"},{sport:"../athletes"},{track:"__proto__"},{kind:"stripe"}]) {
    assert.equal(normalizeCollectedAward({...white,...variant}),null);
  }
});
test("legacy badges preserve sport evidence without borrowing selected or current rank", () => {
  const older = {tier:"T0",rankName:"Apprentice"};
  const rows = legacyCollectedBadges({tier:"T3",activeDiscipline:"boxing",badges:[older,older],
    disciplines:{wrestling:{badges:[{tier:"R2",rankName:"Hero"}]},
      boxing:{badges:[{tier:"T2",rankName:"Hero",sport:"wrestling"}]}}});
  assert.deepEqual(rows.map(({tier,sport})=>[tier,sport]),[["T0",""],["T2","wrestling"]]);
  assert.deepEqual(legacyCollectedBadges({tier:"T1",badges:[{rankName:"Warrior"}]}),[]);
});
test("earning and presenting are separate and repeated requests are idempotent", () => {
  assert.equal(collectedAwardTransition(null,"present","belt"),"reject");
  assert.equal(collectedAwardTransition("earned","present","badge"),"reject");
  assert.equal(collectedAwardTransition(null,"earn","belt"),"create");
  assert.equal(collectedAwardTransition("earned","earn","belt"),"same");
  assert.equal(collectedAwardTransition("earned","present","belt"),"present");
  assert.equal(collectedAwardTransition("presented","present","belt"),"same");
  assert.equal(collectedAwardTransition("presented","earn","belt"),"same");
});
