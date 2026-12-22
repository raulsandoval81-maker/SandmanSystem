import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { athleteSkillTreePage, youthSkillTreeLink, resolveAthleteShadowRoute } from "../../public/assets/js/athlete-shadow-route.js";
const base = {primaryDiscipline:"wrestling",programTrack:"zero2hero",track:"zero2hero",trackCode:"zero2hero-wrestling",tier:"T0"};
const verified = athlete => ({athleteId:"F8_FIXTURE", athlete});
test("Youth drawer fallback is explicitly a verified sport, never an unassigned tree",()=>{
 const link = youthSkillTreeLink(verified(base),"muay-thai");
 assert.deepEqual(link,{path:"/athletes/arsenal/combat/z2h/wrestling/study/skilltree.html",sport:"wrestling",alternate:true});
 assert.equal(youthSkillTreeLink(verified({...base,rosterStatus:"archived"}),"wrestling"),null);
 assert.equal(youthSkillTreeLink(verified({...base,disciplineIds:["boxing"]}),"wrestling"),null);
});
test("legacy assigned Youth Muay Thai study alias is corroborated and does not broaden trainer access",()=>{
 const v = verified({...base,disciplineIds:["wrestling","muay-thai"],disciplines:{kickboxing:{programTrack:"zero2hero",trackCode:"zero2hero-kickboxing",tier:"T0"}}});
 assert.match(athleteSkillTreePage(v,"muay-thai","mini"),/kickboxing\/study\/skilltree\.html$/);
 assert.equal(resolveAthleteShadowRoute(v,"muay-thai"),null);
 assert.equal(youthSkillTreeLink(v,"muay-thai").alternate,false);
 const conflict=verified({...v.athlete,disciplines:{kickboxing:{programTrack:"path2legend",trackCode:"zero2hero-kickboxing",tier:"T0"}}});
 assert.equal(athleteSkillTreePage(conflict,"muay-thai","mini"),"");
});
test("Youth Arsenal uses shared companion art and direct verified no-merit Combat practice",()=>{
 const html=readFileSync("public/athletes/arsenal/mini-arsenal.html","utf8");
 const js=readFileSync("public/athletes/arsenal/mini-arsenal.app.js","utf8");
 for(const name of ["combat","strength","honor"]) assert.match(html,new RegExp("arsenal-"+name+"-panel-v1\\.png"));
 assert.match(html,/id="badgePanel" hidden/);
 assert.doesNotMatch(html,/Before Tier 3/);
 assert.match(js,/remoteAccess = resolveF8RemoteAccess\(athlete\)/);
 assert.match(js,/trainer\?\.journey === "road2champion" && getYouthCombatRoute\(activeDiscipline\)/);
 assert.doesNotMatch(js,/label \+ " · Road to Champion"/);
 assert.doesNotMatch(js,/`\$\{route\}\?\$\{query\.toString\(\)\}`/);
 assert.match(js,/if \(remoteAccess\.strength\)/);
 assert.match(js,/if \(remoteAccess\.honor\)/);
 assert.doesNotMatch(js,/setDoc\(|updateDoc\(|httpsCallable\(/);
});

test("Both Arsenal experiences share the intro and have no duplicate Home button",()=>{
 const youth=readFileSync("public/athletes/arsenal/mini-arsenal.html","utf8");
 const teen=readFileSync("public/athletes/arsenal/arsenal.html","utf8");
 for(const html of [youth,teen]){
  assert.match(html,/<h1>Athlete Arsenal<\/h1>/);
  assert.match(html,/Your arsenal is the set of tools you build to become a complete athlete\./);
  assert.match(html,/<li>Combat develops skill\.<\/li>/);
  assert.match(html,/<li>Strength develops the body\.<\/li>/);
  assert.match(html,/<li>Honor develops character\.<\/li>/);
  assert.doesNotMatch(html,/id="homeBtn"|id="homeLink"|Sandman Athlete Development|Combat is always available/);
  assert.match(html,/athlete-nav\.js/);
  assert.equal((html.match(/class="card-head"/g)||[]).length,3);
 }
});
