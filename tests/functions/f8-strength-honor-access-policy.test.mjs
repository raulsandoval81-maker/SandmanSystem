import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import * as server from "../../functions/lib/policy/f8StrengthHonorAccessPolicy.js";
const code=readFileSync("public/assets/js/f8-strength-honor-access.js","utf8");
const browser=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
const now=new Date("2026-12-22T12:00:00Z");
test("age gates separate Strength, Honor, and future Combat merit eligibility",()=>{
 for(const age of [7,8,9,10,11,12,13]) {
  const tier=age<9?1:0;
  for(let t=0;t<=4;t++) for(let stripes=0;stripes<=4;stripes++){
   const athlete={age,tier:"T"+t,stripeCount:stripes};
   const a=server.resolveF8RemoteAccess(athlete,now);
   assert.deepEqual(a,browser.resolveF8RemoteAccess(athlete,now));
   assert.equal(a.strength,t>tier || t===tier&&stripes>=1);
   assert.equal(a.honor,t>tier || t===tier&&stripes>=2);
   assert.equal(a.combatMeritEligible,t>tier || t===tier&&stripes>=3);
   assert.equal(a.coachLedActs,age<9);
  }
 }
});
test("age is based on DOB when valid; unknown or malformed age never grants new access",()=>{
 assert.equal(server.resolveF8Age({dob:"2017-12-23",age:9},now),8);
 assert.equal(server.resolveF8Age({dob:"2017-12-22",age:8},now),9);
 assert.equal(server.resolveF8Age({dob:"2017-02-31",age:10},now),null);
 for(const age of [undefined,null,"",6,14,"nine",NaN]) {
  const a=server.resolveF8RemoteAccess({age,tier:"T4",stripeCount:4},now);
  assert.equal(a.age,null);assert.equal(a.strength,false);assert.equal(a.honor,false);assert.equal(a.combatMeritEligible,false);
 }
});
test("verified existing unlocks survive, but stale Shadow flags cannot skip stripes",()=>{
 const u={strength:true,honor:true};
 const existing=server.resolveF8RemoteAccess({age:7,tier:"T1",stripeCount:0,unlocks:u},now);
 assert.equal(existing.strength,true);assert.equal(existing.honor,true);
 const shadow=server.resolveF8RemoteAccess({age:9,tier:"T0",stripeCount:0,unlocks:u},now);
 assert.equal(shadow.strength,false);assert.equal(shadow.honor,false);
});
test("coach-led Acts mirror stripe sequence, never become remote awards, and stop being default at nine",()=>{
 for(const age of [7,8,9,13]) for(let stripes=0;stripes<=4;stripes++){
   const athlete={age,tier:"T0",stripeCount:stripes};
   const acts=server.resolveF8ShadowActs(athlete);
   assert.deepEqual(acts,browser.resolveF8ShadowActs(athlete));
   assert.deepEqual(acts,{combat:age<9&&stripes>=3,strength:age<9&&stripes>=1,honor:age<9&&stripes>=2});
   if(age<9) assert.equal(server.resolveF8RemoteAccess(athlete,now).combatMeritEligible,false);
 }
 assert.deepEqual(server.F8_COMBAT_MERIT_RULE,{durationMinutes:30,xp:5,maxDaysPerWeek:1});
 const a=server.resolveF8RemoteAccess({age:9,tier:"T0",stripeCount:3},now);
 assert.equal(a.combat,false);assert.equal(a.combatMeritEligible,true);
});
test("independent unlock persistence and server admission use shared policy",()=>{
 for(const path of ["functions/src/services/authoritativeXpService.ts","functions/src/management/managementXpTools.ts"]){
  const source=readFileSync(path,"utf8");
  assert.match(source,/remoteAccess\.strengthReached/);assert.match(source,/remoteAccess\.honorReached/);assert.doesNotMatch(source,/remoteAccess\.gatewayReached/);
 }
 assert.match(readFileSync("functions/src/services/spartanSessions.ts","utf8"),/resolveF8RemoteAccess\(athlete\)/);
 assert.match(readFileSync("functions/src/services/honorSubmission.ts","utf8"),/resolveF8RemoteAccess\(athlete\)\.honor/);
 const mini=readFileSync("public/athletes/arsenal/mini-arsenal.app.js","utf8");
 assert.match(mini,/loadSpartanDelivery\(athleteId\)/);assert.match(mini,/loadHonorCardContext\(\{ athleteId, athlete/);
 assert.match(mini,/\/athletes\/lanes\/f8-conditioning\/\?spartan=assigned/);
 assert.match(mini,/\/athletes\/lanes\/honor\//);
});
