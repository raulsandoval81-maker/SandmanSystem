import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";

const {selectProfileCombatLane, profileCombatTier, profilePath2LegendBelt, formatCombatXp}=await import(
  "data:text/javascript;base64,"+readFileSync("public/athletes/profile/development-progress.js").toString("base64"));
const normalize=(value)=>String(value||"").trim().toLowerCase();
const athlete={
  id:"F4_fixture",primaryDiscipline:"Wrestling",activeDiscipline:"boxing",
  tier:"T1",xp:640,stripeCount:2,xpCap:1600,rankName:"Warrior",rankColor:"#2196f3",
  disciplineIds:["wrestling","boxing"],
  disciplines:{ Boxing:{progressionTier:"T0",xp:240,xpCap:1000,stripeCount:0,rankName:"Apprentice",rankColor:"#9ca3af"} },
};

test("Wrestling and Boxing use their own tier, belt color, XP and stripes",()=>{
  const grappling=selectProfileCombatLane(athlete,"wrestling",normalize);
  const boxing=selectProfileCombatLane(athlete,"boxing",normalize);
  assert.equal(profilePath2LegendBelt(profileCombatTier(grappling),"wrestling"),"belt-p2l-warrior");
  assert.equal(profilePath2LegendBelt(profileCombatTier(boxing),"boxing"),"belt-p2l-apprentice-gray");
  assert.equal(grappling.stripeCount,2);
  assert.equal(boxing.stripeCount,0);
  assert.equal(formatCombatXp(grappling.xp,grappling.xpCap),"640 / 1600 XP · 40%");
  assert.equal(formatCombatXp(boxing.xp,boxing.xpCap),"240 / 1000 XP · 24%");
});

test("a secondary discipline with no saved progression cannot borrow the primary lane",()=>{
  assert.deepEqual(selectProfileCombatLane({...athlete,disciplines:{}}, "boxing",normalize), {});
  assert.equal(profileCombatTier({}),0);
  assert.equal(profilePath2LegendBelt(0,"submission-grappling"),"belt-p2l-apprentice");
});

test("zero XP, no cap and over-cap retain honest displayed counts",()=>{
  assert.equal(formatCombatXp(0,1000),"0 / 1000 XP · 0%");
  assert.equal(formatCombatXp(42,0),"42 XP");
  assert.equal(formatCombatXp(1100,1000),"1100 / 1000 XP · 100%");
});

test("presentation uses selected Combat record without reassigning Strength/Honor entitlement inputs",()=>{
  const s=readFileSync("public/athletes/profile/profile.js","utf8");
  assert.match(s,/const combat = selectProfileCombatLane\(a, activeDiscipline, normalizeDiscipline\)/);
  assert.match(s,/const storedTierNum = profileCombatTier\(combat\)/);
  assert.match(s,/combat.stripeCount \?\? combat.stripesEarned \?\? combat.stripes/);
  assert.match(s,/getStoredXpCap\(combat, ladder, storedTierNum\)/);
  assert.match(s,/stripesEarned: strengthHonorLegacyStripes/);
  assert.match(s,/profilePath2LegendBelt\(storedTierNum, activeDiscipline\)/);
});
