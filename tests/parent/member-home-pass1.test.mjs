import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const root = new URL("../../",import.meta.url);
const read = path => readFileSync(new URL(path,root),"utf8");
const p = read("public/parent/index.html");
const y = read("public/athletes/hub/mini-hub.html");
const t = read("public/athletes/hub/full-hub.html");
const g = read("public/parent/system/handouts/how-the-system-works.html");
const css = read("public/assets/css/member-home-pass1.css");
test("Parent Home has four existing destinations without a linked-athlete list",()=>{
 assert.equal((p.match(/<a class="card family-priority-card"/g)||[]).length,4);
 for(const href of ["/parent/my-athlete/","/parent/schedule/","/parent/messages/","/communications/parent/announcements-feed.html"]) assert.ok(p.includes('href="'+href+'"'));
 assert.doesNotMatch(p,/<section class="card family-snapshot"|family-athlete-chip|parent-method-hotspot/);
 assert.match(read("public/parent/my-athlete/index.html"),/id="athleteSelector"/);
 assert.match(p,/parent-overseer-garden\.webp/);
 assert.match(p,/parent-home-standard-frame[\s\S]*parent-creed-code-goal-mission\.webp/);
 assert.ok(p.indexOf('family-priority-grid" aria-label')<p.indexOf('<figure class="parent-home-standard-frame"'));
 assert.match(p,/parent-system-footer[\s\S]*sandman-combat-shield-transparent\.png/);
});
test("Existing Method images and all three hotspot destinations are retained inside the existing family guide",()=>{
 assert.equal((g.match(/class="parent-method-hotspot /g)||[]).length,3);
 for(const name of ["combat","strength","honor"]) assert.ok(g.includes("/pillars/"+name+".html?from=%2Fparent%2F"));
 assert.ok(g.includes("hero-system-en.png")&&g.includes("hero-system-es.png"));
 assert.equal((g.match(/<details class="parent-method"/g)||[]).length,1);
});
test("Youth keeps its two cards and Three Types of Competition; Teen keeps four cards and Adult is excluded",()=>{
 assert.equal((y.match(/id="journey(?:Progress|Arsenal)"/g)||[]).length,2);
 assert.match(y,/id="youthCompetitionTitle"/);
 assert.equal((t.match(/id="journey(?:Progress|Arsenal|Comms|Leaderboard)"/g)||[]).length,4);
 assert.match(t,/if \(!isAdult\(A\) && gardenTrack\(A, \{\}, id\) === "teen"\) \{\s*document\.body\.classList\.add\("member-home-pass1", "teen-home-pass1"\)/);
 assert.ok(!/body class="[^"]*member-home-pass1/.test(t));
 for(const html of [p,y,t]) assert.ok(html.includes("/assets/css/member-home-pass1.css"));
 assert.match(css,/width:min\(100%,1140px\)/);
 assert.match(css,/padding:clamp\(14px,2\.6vw,28px\)/);
 assert.match(css,/width:min\(100%,720px\); height:auto/);
});
function mockFamily(athletes,lang="en",reject=false){
 const nodes = {};
 const node = () => ({textContent:"",className:"",style:{},classList:{add(){}},replaceChildren(...children){this.children=children;}});
 nodes.familyCountStatus=node();nodes.familyWelcomeEn=node();nodes.familyWelcomeEs=node();
 nodes.familyWelcomeEn.textContent="Welcome home,\nSandman Family";
 nodes.familyWelcomeEs.textContent="Bienvenida a casa,\nfamilia Sandman";
 const fn=p.match(/async function loadFamilySnapshot\(\) \{[\s\S]*?\n\}\n(?=\nloadFamilySnapshot\(\);)/)[0];
 const context={document:{getElementById:id=>nodes[id],createElement:node,body:{classList:{contains:()=>lang==="es"}}},getMyAthleteCall:async()=>{if(reject)throw Error("Denied");return {data:{athletes}};}};
 return vm.runInNewContext(fn+"\nloadFamilySnapshot()",context).then(()=>nodes);
}
test("Shared authorized surnames produce a family greeting; mixed, single and empty rosters do not guess",async()=>{
 const family=await mockFamily([{fullName:"R. Maximus Sandoval"},{fullName:"L. Sampson Sandoval"}]);
 assert.equal(family.familyWelcomeEn.textContent,"Welcome home,\nSandoval Family");
 assert.equal(family.familyWelcomeEs.textContent,"Bienvenida a casa,\nfamilia Sandoval");
 assert.equal(family.familyCountStatus.children[0].textContent,"2 athletes linked");
 for(const roster of [[{fullName:"A Smith"},{fullName:"B Reyes"}],[{fullName:"A Smith"}],[],[{fullName:"A Smith"},{fullName:"B Smith Jr."}]]){
   assert.equal((await mockFamily(roster)).familyWelcomeEn.textContent,"Welcome home,\nSandman Family");
 }
 const denied=await mockFamily([], "es",true);
 assert.equal(denied.familyCountStatus.children[1].textContent,"Inicie sesión para ver atletas");
 assert.equal(denied.familyCountStatus.children[0].style.display,"none");
});

test("Pass 1 preserves the live Teen nutrition-plan removal",()=>{
 assert.doesNotMatch(t,/id="athlete-teen-nutrition-plan"|src="\/assets\/js\/athlete-teen-nutrition-plan\.js"/);
});


test("Parent mobile greeting stacks after comma, with the Parent Commitment artwork",()=>{
 assert.match(p,/max-width:720px[\s\S]*#parentHomeWelcome > span \{ white-space:pre-line; \}/);
 assert.match(p,/Welcome home,\nSandman Family/);
 assert.match(p,/Bienvenida a casa,\nfamilia Sandman/);
 assert.match(p,/Parent Commitment: Creed, Code, Goal and Mission/);
 assert.doesNotMatch(p,/Combat equals character/);
});
