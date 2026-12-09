import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { rankProgressCopy, ironWorkPhase, apprenticeBadgeFile, olderPillarAvailability, latestPositiveAward } from "../../public/assets/js/athlete-cleanup-copy.js";
import { combatDashboardModel } from "../../public/assets/js/lane-dashboard-state.js";
import { selectProfileCombatLane } from "../../public/athletes/profile/development-progress.js";
import { normalizeDisciplineId } from "../../public/assets/js/discipline-policy.js";

test("Home Base uses active rank XP and does not borrow it across sports", () => {
  const athlete = {primaryDiscipline:"wrestling", xp:1245, xpLifetime:4040, xpCap:1600, rankName:"Warrior",
    disciplines:{wrestling:{rankName:"Warrior",xpCap:1600}, boxing:{xp:80,xpCap:1000,rankName:"Apprentice"}}};
  assert.deepEqual(combatDashboardModel(athlete, "wrestling"), {rank:"Warrior",xp:1245,cap:1600});
  assert.deepEqual(combatDashboardModel(athlete, "boxing"), {rank:"Apprentice",xp:80,cap:1000});
  assert.deepEqual(rankProgressCopy(1245,1600), {status:"78% to next rank",amount:"1,245 / 1,600 XP"});
  assert.equal(rankProgressCopy(1599,1600).status,"99% to next rank");
  assert.equal(rankProgressCopy(0,0).status,"");
});
test("earned discipline stripes and shared unlocks remain distinct", () => {
  const a = {primaryDiscipline:"wrestling",stripeCount:2,disciplines:{wrestling:{stripeCount:0},boxing:{stripeCount:0}}};
  const w = selectProfileCombatLane(a,"wrestling",normalizeDisciplineId);
  const b = selectProfileCombatLane(a,"boxing",normalizeDisciplineId);
  assert.equal(olderPillarAvailability(a,w).honor,true);
  assert.equal(olderPillarAvailability(a,b).strength,false);
  assert.equal(olderPillarAvailability({...a,legacy:true},w).honor,false);
  assert.equal(olderPillarAvailability({...a,unlocks:{strength:true}},b).strength,true);
});
test("badge tint and positive recorded award use existing evidence", () => {
  assert.equal(apprenticeBadgeFile("wrestling"),"apprentice-white-v3.png");
  assert.equal(apprenticeBadgeFile("boxing"),"apprentice-gray-v3.png");
  const award = {amount:15,createdAt:"2026-12-05T19:00:00Z"};
  assert.equal(latestPositiveAward([{amount:-25,createdAt:award.createdAt},award]),award);
  assert.equal(latestPositiveAward([{amount:5,createdAt:null}]),null);
});
test("Strength lands on Spartan before optional Iron Work and does not invent a phase", async () => {
  const domHtml=readFileSync("public/athletes/arsenal/strength/index.html","utf8");
  assert.ok(domHtml.indexOf("strength-spartan-assigned") < domHtml.indexOf("strength-iron-work"));
  const script=readFileSync("public/athletes/arsenal/strength/strength.app.js","utf8").replace(/^import .*;$/gm,"");
  async function harness(phase,source,athleteId="F4_TEST",youthUnlocked=true) {
    const node=()=>({hidden:true,textContent:"",querySelector(){return this;}});
    const elements=Object.fromEntries(["strength-spartan-assigned","strength-spartan-session","strength-conditioning","strength-iron-work","status"].map(n=>[n,node()]));
    await runInNewContext(script,{
      document:{querySelector:()=>elements.status,getElementById:id=>elements[id]},
      resolveSignedInSelfAthlete:async()=>({athleteId,athlete:{}}),
      readCoachedStrengthPhase:async()=>({phase,source}), ironWorkPhase,
      resolveF8RemoteAccess:()=>({strength:youthUnlocked}), athleteJourney:()=>"",
      loadSpartanDelivery:async()=>({nextSessionN:4,session:{track:athleteId.startsWith("F4")?"f4":"f8"}}),
      spartanCardLabel:()=>"Spartan · Level 1 · Session 4",
    });
    return elements;
  }
  const active=await harness("inseason","operational");
  assert.match(active["strength-spartan-assigned"].href,/f4-conditioning\/\?spartan=assigned/);
  assert.equal(active["strength-spartan-assigned"].textContent,"Continue Spartan");
  assert.equal(active["strength-iron-work"].textContent,"Iron Work · In-Season");
  assert.equal(active["strength-iron-work"].href,"/athletes/lanes/strength/?id=F4_TEST");
  assert.equal((await harness("preseason","fallback"))["strength-iron-work"].hidden,true);
  assert.equal((await harness("inseason","operational","F8_TEST",false))["strength-spartan-assigned"].hidden,true);
});
