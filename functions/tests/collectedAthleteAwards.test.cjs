const test = require("node:test");
const assert = require("node:assert/strict");
const {adultAwardConflict,normalizeCollectedAward,legacyCollectedBadges,collectedAwardTransition,verifiedBeltStripeCount,collectedBeltStripeTransition} =
  require("../lib/modules/athlete/collectedAthleteAwards.js");

const white = {kind:"belt",track:"teen",sport:"wrestling",tier:"T0"};

test("award keys separate rank, sport, track, and kind", () => {
  assert.equal(normalizeCollectedAward(white).id, "belt_teen_wrestling_T0");
  for (const variant of [{tier:"T1"},{sport:"boxing"},{track:"adult"},{kind:"badge"}]) {
    assert.notEqual(normalizeCollectedAward({...white,...variant}).id,normalizeCollectedAward(white).id);
  }
  assert.equal(normalizeCollectedAward({...white,track:"adult",tier:"T2"}).rank,"Hero");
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

test("stripe evidence accepts only numbers 0 through 4 and never defaults", () => {
  for (const value of [0,1,2,3,4]) assert.equal(verifiedBeltStripeCount(value),value);
  for (const value of [null,undefined,"4",true,-1,4.5,5,NaN,Infinity]) assert.equal(verifiedBeltStripeCount(value),null);
});

test("stripe evidence updates an exact existing belt once without changing presentation", () => {
  const id = normalizeCollectedAward(white).id;
  for (const state of ["earned","presented"]) {
    const row = {...white,state};
    assert.equal(collectedBeltStripeTransition(row,id,4),"save");
    assert.equal(collectedBeltStripeTransition({...row,earnedStripes:4},id,4),"same");
    assert.equal(collectedBeltStripeTransition({...row,earnedStripes:2},id,4),"conflict");
    assert.equal(collectedBeltStripeTransition({...row,earnedStripes:0},id,4),"conflict");
  }
  for (const row of [null,{...white,state:"pending"},{...white,state:"earned",sport:"boxing"},{...white,state:"earned",kind:"badge"}]) {
    assert.equal(collectedBeltStripeTransition(row,id,4),"reject");
  }
  assert.equal(collectedBeltStripeTransition({...white,state:"earned"},id,"4"),"reject");
});

test("Adult rank label changes cannot overwrite or duplicate a conflicting legacy award", () => {
  const award = normalizeCollectedAward({kind:"badge",sport:"mma",track:"adult",tier:"T2"});
  assert.equal(adultAwardConflict(award,{rank:"Champion"},{}),true);
  assert.equal(adultAwardConflict(award,null,{badges:[{sport:"mma",tier:"T2",rankName:"Champion"}]}),true);
  assert.equal(adultAwardConflict(award,{rank:"Hero"},{}),false);
});
