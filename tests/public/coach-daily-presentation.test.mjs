import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const root=process.env.DAILY_FIXTURE_DIR||"public/coaches/today";
const html=fs.readFileSync(path.join(root,"index.html"),"utf8"),css=fs.readFileSync(path.join(root,"today.css"),"utf8");
const ids=["dailyStatus","dashboard-publish-status","count-management-notices","management-assessment-summary","count-strength","list-strength","count-iron","count-honor","list-honor","count-conditioning","list-conditioning","count-conditioning-requests","count-recognition","count-testing"];
const links=["/coaches/management-notice/","/coaches/lanes/strength/","/coaches/lanes/honor/","/coaches/ceremonies/certificates/queue.html","/coaches/testing/","/coaches/practice/","/coaches/team/","/coaches/daily-xp/"];
test("all actual live count and status targets occur once",()=>{for(const id of ids)assert.equal((html.match(new RegExp('id="'+id+'"',"g"))||[]).length,1,id)});
test("all retained daily operational destinations remain reachable",()=>{for(const link of links)assert.ok(html.includes('href="'+link+'"'),link)});
test("preserve role gate and exact existing script entry points",()=>{assert.match(html,/<div data-daily-protected hidden>/);assert.match(html,/<script src="\/coaches\/_ui\/coach-shell.js\?v=3">/);assert.match(html,/<script type="module" src="\/coaches\/today\/today.js\?v=20261011-7">/);assert.match(css,/\.daily-page \[hidden\]/);});
test("priority and lanes match Coach-approved order",()=>{const ordered=["Management Notice","Recognition","Combat Review","Strength Review","Honor Review","Team Readiness","Testing Readiness","Quick Tools"];let last=-1;for(const name of ordered){const at=html.indexOf(">"+name+"<");assert.ok(at>last,name);last=at;}});
test("Combat and Team do not invent live counts or endpoints",()=>{assert.match(html,/Combat Review[\s\S]*?Planned[\s\S]*?not active yet/);assert.doesNotMatch(html,/href="[^"]*\/lanes\/combat|id="count-(?:combat|team)"/);});
test("Strength card keeps the existing raw count targets and links through its owning review",()=>{
 assert.match(html,/<div hidden style="display:none" aria-hidden="true">[\s\S]*id="count-iron"[\s\S]*id="count-conditioning"[\s\S]*id="count-conditioning-requests"/);
 assert.doesNotMatch(html,/<details class="related-review">/);
 const strength=fs.readFileSync(path.resolve(root,"../lanes/strength/index.html"),"utf8");
 assert.match(strength,/href="\/coaches\/lanes\/conditioning\/">Open Spartan &amp; Conditioning Review/);
 assert.match(strength,/review.js\?v=coach-shell-2/);
});
test("technical receipt hidden but warning retained and quick tools include the canonical Broadcast shortcut",()=>{
 assert.match(html,/id="dashboard-publish-status" hidden/);assert.match(html,/id="dashboard-count-warning"/);
 assert.doesNotMatch(html,/class="dashboard-diagnostics"|Move the Work/);
 const links=[...html.matchAll(/class="operation-card[^"]*" href="([^"]+)"/g)].map(x=>x[1]);
 assert.deepEqual(links,["/coaches/practice/","/coaches/daily-xp/","/communications/coach/broadcast.html"]);
 assert.match(html,/Manual Practice XP/);
});
test("responsive styles and accessible focus are scoped",()=>{assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);assert.match(css,/@media\(max-width:680px\)/);assert.match(css,/--daily-gold:var\(--coach-shell-heading\)/);assert.match(css,/focus-visible/);});
