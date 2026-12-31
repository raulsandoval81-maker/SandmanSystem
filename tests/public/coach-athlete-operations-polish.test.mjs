import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createHash} from "node:crypto";
const read = p => fs.readFileSync(p,"utf8");
const sha = s => createHash("sha256").update(s).digest("hex");
export const nutritionLine = '    <a class="card" href="/coaches/athletes/nutrition-plan/"><h2>Teen Nutrition Plan Requests</h2><p>Propose a goal for teen and parent review.</p></a>\n';
export const liveSixBase = "b49fd85921ba3493450ebe41b6a1a3a4d8be50fa50d3acb609baccd721510431";
const hub = read("public/coaches/athletes/index.html");
const progression = read("public/coaches/progression/index.html");
const six = hub.replace(nutritionLine,"");
function links(s) {return [...s.matchAll(/<a class="(?:card|progression-card)(?:[^"]*)" href="([^"]+)">/g)].map(m=>m[1]);}
test("unreleased nutrition stays in source; production candidate has six approved operational cards",()=>{
  assert.equal(hub.split(nutritionLine).length,2);
  assert.deepEqual(links(six),["/coaches/assessments/","/coaches/roster/","/coaches/athletes/quick-skill-check.html","/coaches/progression/","/coaches/testing/","/coaches/recognition/"]);
  assert.match(six,/Coach Assessment/);
  assert.match(six,/id="assessmentCount"/);
  assert.match(six,/Quick Skill Check/);
});
test("subtle tracking-only accent and responsive columns are scoped to Athlete Operations",()=>{
  assert.match(hub,/data-coach-page="Athlete Operations"\] \.card\[href="\/coaches\/roster\/"\]/);
  assert.match(hub,/repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(hub,/@media\(max-width:1050px\)/);
  assert.match(hub,/@media\(max-width:620px\)/);
});
test("Progression preserves the four owning tools and discards conflicting legacy styles",()=>{
  assert.deepEqual(links(progression),["/coaches/progression/queue.html","/coaches/ceremonies/certificates/queue.html","/coaches/ceremonies/certificates/generator.html","/coaches/ceremonies/index.html"]);
  assert.doesNotMatch(progression,/console-ui\.css|steps-shell\.css/);
  assert.match(progression,/coach-shell\.css\?v=4/);
  assert.match(progression,/data-coach-area="athletes"/);
  assert.equal(sha(progression),"03b59f89a5082b304cbff410535996816ceb83798af3479c4f8e8ecd1e3a68dc");
});
test("approved Recognition presentation sources pinned exactly",()=>{
  assert.equal(sha(read("public/coaches/recognition/index.html")),"74a4b06f28f53289bc2e5c386a45e0c011755b3c6df1a1877022434154216f36");
  assert.equal(sha(read("public/coaches/recognition/recognition.js")),"86ed0565ee129d6885509b278cac944a00b15758d20334a1c90995a512c09c59");
});

test("athlete-specific Skill Check entry points remain available",()=>{
  assert.match(read("public/coaches/roster/roster.js"), /href="\/coaches\/skill-check\/\?id=/);
  assert.match(read("public/coaches/athletes/athlete.html"), /id="skillCheckLink"[^>]*href="\/coaches\/skill-check\//);
  assert.match(read("public/coaches/skill-check/skill-check.js"), /skillCheckCoachCall/);
});

test("quick entry uses existing Coach guard, confirmed scope and existing Skill Check",()=>{
  const quick=read("public/coaches/athletes/quick-skill-check.html");
  const module=read("public/coaches/athletes/athlete-operations.js");
  assert.match(quick,/id="quickSkillForm"[^>]*hidden/);
  assert.match(module,/await requireCoach\(\)/);
  assert.match(module,/getScopedCoachAthletes\(\{ confirmedOnly: true \}\)/);
  assert.match(module,/new URL\("\/coaches\/skill-check\/"/);
  assert.doesNotMatch(module,/setDoc|updateDoc|addDoc|deleteDoc|skillCheckCoachCall/);
});
test("tracking shortcuts precede details and theme uses shared Coach tokens",()=>{
  const tracking=read("public/coaches/athletes/athlete.html");
  const css=read("public/coaches/athletes/athlete-tracking.css");
  assert.ok(tracking.indexOf('id="skillCheckLink"')<tracking.indexOf('id="attentionList"'));
  assert.match(css,/html\[data-theme="light"\]/);
  assert.match(css,/--text:var\(--coach-shell-text\)/);
  assert.doesNotMatch(css,/:root\s*\{/);
});

test("Progression prioritizes promotion and keeps all owning actions",()=>{
  const queue=read("public/coaches/progression/queue.html");
  assert.match(progression,/progression-card--primary\{grid-column:1\/-1/);
  assert.match(progression,/Recognition tools/);
  assert.match(progression,/href="\/coaches\/athletes\/"/);
  assert.match(queue,/data-coach-area="athletes"/);
  assert.ok(queue.indexOf('id="promotionList"')<queue.indexOf('id="cooldownList"'));
  for(const id of ["promotionList","cooldownList","freezeList","recentList"]){
    assert.equal(queue.split('id="'+id+'"').length,2);
  }
  assert.match(queue,/id="recentList" hidden/);
  assert.match(queue,/href="\/coaches\/testing-history\/"/);
  assert.match(queue,/href="\/coaches\/testing\/"/);
  assert.match(queue,/href="\/coaches\/progression\/"/);
  assert.match(queue,/src="\.\/queue\.js"/);
  assert.doesNotMatch(queue,/console-ui\.css|steps-shell\.css|testing-workflow\.css/);
  assert.match(queue,/--promotion-accent/);
});

test("Testing overview has one real stage flow and preserves all existing renderer targets",()=>{
  const page=read("public/coaches/testing/index.html");
  const headings=["Coach Watchlist","1. Review Readiness","2. Scheduled Tests","3. Active Tests","4. Promotion Queue","Testing Tools &amp; Records"];
  const positions=headings.map(h=>page.indexOf(h));
  assert.ok(positions.every((p,i)=>p>=0&&(i===0||p>positions[i-1])));
  assert.doesNotMatch(page,/class="testing-flow"|class="testing-summary-grid"/);
  for(const id of ["testingStatus","countTestingTotal","countTestingWatch","countTestingReadiness","countTestingScheduled","countTestingActive","testingRosterSelect","addTestingWatchBtn","testingWatchStatus","testingWatchList","readinessQueue","scheduledQueue","activeQueue"]){
    assert.equal(page.split('id="'+id+'"').length,2);
  }
  for(const href of ["/coaches/progression/queue.html","/coaches/testing/testing-command-center.html","/coaches/testing/results-history.html","/coaches/testing-history/","/coaches/testing/coach-sheet.html"]){
    assert.ok(page.includes('href="'+href+'"'));
  }
  assert.match(page,/src="\/coaches\/testing\/testing-operations\.js\?v=20261007-4"/);
  assert.match(page,/countTestingReadiness">—/);
  assert.match(page,/countTestingScheduled">—/);
  assert.match(page,/countTestingActive">—/);
  assert.match(page,/id="addTestingWatchBtn"[^>]*disabled/);
});

test("Recognition prioritizes four real tools, preserves related queues and labels local-only history",()=>{
  const html=read("public/coaches/recognition/index.html");
  const main=[...html.matchAll(/<a class="recognition-card[^"]*" href="([^"]+)">/g)].map(m=>m[1]);
  assert.deepEqual(main,["/coaches/ceremonies/certificates/queue.html","/coaches/ceremonies/certificates/generator.html","/coaches/ceremonies/","/coaches/ceremonies/history.html"]);
  assert.match(html,/Local-only notes; shared history is not available/);
  assert.match(html,/<details class="recognition-details">/);
  for(const id of ["stripeCount","certificateCount","testingCount","promotionCount","ceremonyCount","queue","queueStatus"]){
    assert.equal(html.split('id="'+id+'"').length,2);
  }
  assert.match(html,/href="\/coaches\/progression\/">Stripe Progress/);
  assert.match(html,/href="\/coaches\/testing\/">Testing/);
  assert.match(html,/href="\/coaches\/progression\/queue.html">Promotions/);
  assert.match(html,/href="\/coaches\/athletes\/">← Back/);
  assert.doesNotMatch(html,/recognition\.css/);
});
