import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
const code = text => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const root = "public/";
const shared = root + "assets/js/";
const policy = code(readFileSync(shared + "discipline-policy.js", "utf8"));
const {resolveAthleteShadowRoute, athleteShadowHref} = await import(code(
  readFileSync(shared + "athlete-shadow-route.js", "utf8").replace("./discipline-policy.js", policy)));
const data = () => ({athleteId:"F4_TEST",athlete:{
  primaryDiscipline:"boxing", activeDiscipline:"boxing", disciplineIds:["boxing","muay-thai"],
  programTrack:"path2legend", tier:"T2", disciplines:{
    boxing:{tier:"T1",trackCode:"F4"}, "kickboxing":{tier:"T0",programTrack:"path2legend",trackCode:"F4"}
  }
}});

test("canonical Boxing uses the primary promoted tier, Muay Thai uses its own secondary tier",()=>{
  const athlete = data();
  assert.deepEqual(resolveAthleteShadowRoute(athlete),{discipline:"boxing",journey:"path2legend",tier:"t2"});
  assert.deepEqual(resolveAthleteShadowRoute(athlete,"muay-thai"),{discipline:"muay-thai",journey:"path2legend",tier:"t0"});
  assert.equal(athleteShadowHref(resolveAthleteShadowRoute(athlete,"kickboxing")),"/athletes/shadow-trainer/?discipline=muay-thai");
});

test("approved secondary scope and known progression are both required",()=>{
  let a=data();
  a.athlete.disciplineIds=["boxing"];
  assert.equal(resolveAthleteShadowRoute(a,"muay-thai"),null);
  a=data();delete a.athlete.disciplines.kickboxing.tier;
  assert.equal(resolveAthleteShadowRoute(a,"muay-thai"),null);
  a=data();delete a.athlete.disciplineIds;
  assert.equal(resolveAthleteShadowRoute(a,"muay-thai"),null);
  assert.ok(resolveAthleteShadowRoute(a,"boxing"));
});

test("ambiguous aliases, suspensions, missing tier and unknown journeys fail closed",()=>{
  let a=data();a.athlete.disciplines["muay-thai"]={tier:"T1"};
  assert.equal(resolveAthleteShadowRoute(a,"muay-thai"),null);
  a=data();a.athlete.disciplines.kickboxing.status="suspended";
  assert.equal(resolveAthleteShadowRoute(a,"muay-thai"),null);
  a=data();a.athlete.disciplines.boxing=null;
  assert.equal(resolveAthleteShadowRoute(a,"boxing"),null);
  a=data();a.athlete.active=false;assert.equal(resolveAthleteShadowRoute(a,"boxing"),null);
  a=data();a.athlete.tier="T6";assert.equal(resolveAthleteShadowRoute(a,"boxing"),null);
  a=data();a.athlete.disciplines.kickboxing.trackCode="Q2M";assert.equal(resolveAthleteShadowRoute(a,"muay-thai"),null);
  a=data();assert.equal(resolveAthleteShadowRoute(a,"mma"),null);
  assert.equal(resolveAthleteShadowRoute({athlete:a.athlete},"boxing"),null);
});

test("athlete launch bootstrap uses the existing self resolver and passes only verified context",()=>{
  const route=root+"athletes/shadow-trainer/";
  const boot=readFileSync(route+"bootstrap.js","utf8");
  const auth=readFileSync(route+"auth-context.js","utf8");
  const entry=readFileSync(route+"combat-entry.js","utf8");
  const html=readFileSync(route+"index.html","utf8");
  const timer=readFileSync(root+"lab/timer-engine/ui/athlete/sandman-timer-mobile.js","utf8");
  assert.match(auth,/resolveAuthenticatedSelfAthlete\(\{/);
  assert.doesNotMatch(boot,/params\.get\("(?:id|tier|track|journey)"\)|\b(?:setDoc|addDoc|updateDoc)\b/);
  assert.match(entry,/search\.get\("id"\) !== verified\.athleteId/);
  assert.match(boot,/assignedSport: route\.discipline, assignedJourney: route\.journey, assignedTier: route\.tier/);
  assert.match(html,/<main class="training-app" hidden>/);
  assert.match(timer,/const preset = hasVerifiedLaunch \? resolveCombatTrainingPreset\(\{/);
  assert.doesNotMatch(html,/<select/);
});
