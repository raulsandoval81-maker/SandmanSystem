const assert = require("node:assert/strict");
const {test} = require("node:test");
const {eligibleTeen,planStatus,applyTeenPlanReply,isTeenPlanGoal,belongsToCurrentTeenOwner,canUseTeenPlanRole} = require("../lib/services/teenNutritionPlanPolicy");
const {guardianLinkDecision,activeGuardianRecipients} = require("../lib/services/guardianRelationship");
const req={requestId:"request-1",goal:"maintain",coachUid:"synthetic-coach",athleteOwnerUid:"fixture-athlete",athleteAccepted:false,guardianAcceptedUid:null,declined:false};
test("Age eligibility is exactly 14–17 and uses verified date only",()=>{
 const day="2026-12-11";
 assert.equal(eligibleTeen({profile:{dob:"2012-12-12"}},day),false);
 assert.equal(eligibleTeen({profile:{dob:"2012-12-11"}},day),true);
 assert.equal(eligibleTeen({dateOfBirth:"2008-12-12"},day),true);
 assert.equal(eligibleTeen({dateOfBirth:"2008-12-11"},day),false);
 assert.equal(eligibleTeen({age:15,profileType:"teen"},day),false);
 assert.equal(eligibleTeen({dob:"2010-02-30"},day),false);
 assert.equal(eligibleTeen({dob:"2010-12-11",profile:{dob:"2010-12-10"}},day),false);
});
test("Both distinct consent sides are required; either side may go first",()=>{
 for(const sides of [["athlete","guardian"],["guardian","athlete"]]){
   const one=applyTeenPlanReply(req,"request-1",sides[0],"fixture-"+sides[0],"accept");
   assert.equal(planStatus(one),"pending");
   assert.equal(applyTeenPlanReply(one,"request-1",sides[0],"fixture-other","accept"),null);
   const both=applyTeenPlanReply(one,"request-1",sides[1],"fixture-"+sides[1],"accept");
   assert.equal(planStatus(both),"accepted");
   assert.equal(planStatus({...both,guardianAcceptedUid:null}),"pending");
 }
});
test("Decline ends the request and stale responses do not change it",()=>{
 for(const who of ["athlete","guardian"]){
   assert.equal(applyTeenPlanReply(req,"stale",who,"fixture","accept"),null);
   const stopped=applyTeenPlanReply(req,"request-1",who,"fixture","decline");
   assert.equal(planStatus(stopped),"declined");
   assert.equal(applyTeenPlanReply(stopped,"request-1",who,"fixture","accept"),null);
 }
});
test("Only an active, non-revoked explicit guardian link qualifies",()=>{
 const a={parentUid:"fixture-parent",status:"active"};
 assert.equal(guardianLinkDecision([]),undefined);
 assert.equal(guardianLinkDecision([a]),true);
 assert.equal(guardianLinkDecision([a,{...a,revokedAt:"2026-12-11"}]),false);
 assert.deepEqual(activeGuardianRecipients([a,{parentUid:"other",status:"pending"}]),["fixture-parent"]);
});
test("Accepted inputs are goal labels only, not calorie numbers",()=>{
 for(const goal of ["lean","maintain","gain"]) assert.equal(isTeenPlanGoal(goal),true);
 for(const goal of [2400,{goal:"gain",calories:2400},"cut","lean out"]) assert.equal(isTeenPlanGoal(goal),false);
});

test("A former owner cannot leave consent attached to a newly assigned login",()=>{
 assert.equal(belongsToCurrentTeenOwner(req,"fixture-other"),null);
 assert.equal(belongsToCurrentTeenOwner(req,"fixture-athlete"),req);
 assert.equal(canUseTeenPlanRole("athlete","fixture-other","fixture-athlete",false),false);
 assert.equal(canUseTeenPlanRole("guardian","fixture-other","fixture-athlete",false),false);
 assert.equal(canUseTeenPlanRole("guardian","fixture-athlete","fixture-athlete",true),false);
 assert.equal(canUseTeenPlanRole("guardian","fixture-parent","fixture-athlete",true),true);
});
