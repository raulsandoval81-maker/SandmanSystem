import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const fn = await import("data:text/javascript;base64,"+readFileSync("public/assets/js/athlete-journey-routes.js").toString("base64"));
const read = name => readFileSync("public/athletes/"+name,"utf8");

test("verified Youth runs Mini in Hub, Profile and Arsenal and Teen/Adult run Full",()=>{
  for(const [type, staleTrack, id, hub, profile, arsenal] of [
    ["youth","P2L","F4_Youth","mini-hub.html","mini-profile.html","mini-arsenal.html"],
    ["teen","Z2H","F8_AgedUp","full-hub.html","athlete-profile.html","arsenal.html"],
    ["adult","Z2H","F4_Adult","full-hub.html","adult-profile.html","arsenal.html"],
  ]) {
    const record={profileType:type,programTrack:staleTrack};
    assert.equal(fn.athleteHubPage(record,id),"/athletes/hub/"+hub);
    assert.equal(fn.athleteProfilePage(record,id),"/athletes/profile/"+profile);
    assert.equal(fn.athleteArsenalPage(record,id),"/athletes/arsenal/"+arsenal);
  }
});

test("legacy records use the verified journey, then the verified ID only as the last fallback",()=>{
  assert.equal(fn.athleteHubPage({journey:"Road 2 Champion"},"UID"),"/athletes/hub/mini-hub.html");
  assert.equal(fn.athleteProfilePage({programTrack:"Path 2 Legend"},"F8_AgedUp"),"/athletes/profile/athlete-profile.html");
  assert.equal(fn.athleteProfilePage({programTrack:"Quest 2 Mastery"},"UID"),"/athletes/profile/adult-profile.html");
  assert.equal(fn.athleteProfilePage({profileType:"teen",journey:"Q2M"},"ID"),"/athletes/profile/athlete-profile.html");
  assert.equal(fn.athleteExperience({},"F4_Legacy"),"full");
  assert.equal(fn.athleteExperience({},"F8_Legacy"),"mini");
  assert.equal(fn.athleteProfilePage({},"Unknown"),"");
});

test("old Mini bookmark routes to the exact-case authorized full profile and retains only safe context",()=>{
  const teen={profileType:"teen"};
  const from=new URL("https://example.test/athletes/profile/mini-profile.html?id=Other&discipline=boxing&fake=1#edit-avatar");
  assert.equal(fn.verifiedProfileRedirect(teen,"F4_MixedCase",from),
    "/athletes/profile/athlete-profile.html?id=F4_MixedCase&discipline=boxing#edit-avatar");
  const adult={profileType:"adult"};
  const coach=new URL("https://example.test/athletes/profile/mini-profile.html?id=Other&mode=coach#rank-portrait");
  assert.equal(fn.verifiedProfileRedirect(adult,"ExactCase",coach),
    "/athletes/profile/adult-profile.html?id=ExactCase&mode=coach#rank-portrait");
  assert.equal(fn.verifiedProfileRedirect(teen,"F4_MixedCase",new URL("https://example.test/athletes/profile/athlete-profile.html?id=F4_MixedCase")),null);
  assert.equal(fn.verifiedProfileRedirect({},"unknown",from),"");
});

test("both direct hubs and the Arsenal entry resolve the signed-in owner before routing",()=>{
  for (const path of ["hub/full-hub.html","hub/mini-hub.html","hub/index.html","arsenal/arsenal.linker.js"]) {
    const s=read(path);
    assert.match(s,/await resolveSignedInSelfAthlete\(\)/,path);
    assert.doesNotMatch(s,/await resolveSignedInAthlete\(/,path);
    assert.match(s,/canonicalAthleteHref\(/,path);
  }
});

test("all three direct Profile pages decide presentation after server-authorized record lookup",()=>{
  for (const path of ["profile/profile.js","profile/mini-profile.js","profile/adult-profile.js"]) {
    const s=read(path);
    assert.ok(s.indexOf("await readAuthorizedAthleteProfile(") < s.indexOf("const alternateProfile = verifiedProfileRedirect("),path);
    assert.match(s,/if \(alternateProfile !== null\)/);
    assert.doesNotMatch(s,/F8 redirected/);
  }
});
