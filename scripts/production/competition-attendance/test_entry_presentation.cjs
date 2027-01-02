const {test} = require("node:test");
const {strict:assert} = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = process.env.COMPETITION_PRESENTATION_FIXTURE || path.resolve(__dirname, "../../..");
const read = p => fs.readFileSync(path.join(root,p),"utf8");
const hub=read("public/coaches/competition/index.html");
const shell=read("public/coaches/_ui/coach-shell.js");
const schedule=read("public/coaches/competition-schedule/competition-schedule.js");
const routes = [
  ["Plan Competition","/coaches/competition-schedule/"],
  ["Quick Start Clipboard","/coaches/execution/arena-flow/"],
  ["Record Past Competition","/coaches/competition-schedule/?view=history"],
  ["Manual Arena XP","/coaches/arena-xp/"]
];
test("four entries, exact routes, title and two identity fields",()=>{
  const cards=[...hub.matchAll(/<a class="competition-choice" href="([^"]+)">\s*<span[^>]+>\d<\/span>\s*<h3>([^<]+)<\/h3>/g)].map(m=>[m[2],m[1]]);
  assert.deepEqual(cards,routes);
  assert.match(hub,/<h1>Competition Operations<\/h1>/);
  assert.match(hub,/<span>Today<\/span>/);
  assert.match(hub,/<span>Coach<\/span>/);
  assert.match(hub,/How are we starting today\?/);
  assert.doesNotMatch(hub,/operations-hero|operations-flow|Team Logistics/);
});
test("same responsive grid breakpoints and Coach theme tokens as Practice",()=>{
  assert.match(hub,/\.competition-choice-grid\s*\{\s*display:grid;\s*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(hub,/@media\(max-width:650px\)\s*\{\s*\.competition-choice-grid\{ grid-template-columns:1fr/);
  assert.match(hub,/--competition-gold:var\(--coach-shell-heading\)/);
  assert.match(read("public/coaches/practice/index.html"),/--practice-gold:var\(--coach-shell-heading\)/);
  for(const token of ["panel","line","text","muted","heading","combat","strength"])assert.ok(hub.includes("--coach-shell-"+token));
});
test("Retired Competition and Team strips preserve owning routes and Coach drawer",()=>{
  assert.doesNotMatch(shell,/aria-label="Competition tools"/);
  assert.match(shell,/aria-label="Practice tools"/);
  assert.doesNotMatch(shell,/aria-label="Team tools"/);
  assert.match(shell,/\["Team Operations", "\/coaches\/team\/", "team"\]/);
  assert.match(shell,/href="\/communications\/coach\/hub.html" data-member-alert="messages"/);
  assert.match(shell,/href="\/communications\/coach\/announcements-feed.html" data-member-alert="bulletin"/);
  assert.match(shell,/\["Competition Operations", "\/coaches\/competition\/", "competition"\]/);
  assert.match(shell,/aria-label="Coach navigation"/);
});
async function verifyHub(allowed){
  const src=hub.match(/<script type="module">([\s\S]+?)<\/script>/)[1].replace(/import \{ coachLoginUrl, requireCoach \} from "[^"]+";/,"");
  const nodes={competitionAccess:{textContent:"",append(link){this.link=link},remove(){this.removed=true}},competitionCoach:{},competitionDate:{}};
  const sections=[{hidden:true},{hidden:true},{hidden:true}];
  const document={getElementById:id=>nodes[id],querySelectorAll:()=>sections,createElement:()=>({})};
  await vm.runInNewContext("(async()=>{"+src+"})()",{document,requireCoach:async()=>{if(!allowed)throw Error("denied");return {staff:{preferredName:"Coach Fixture"}}},coachLoginUrl:()=>"/coach-login"});
  if(allowed){assert.equal(nodes.competitionCoach.textContent,"Coach Fixture");assert.ok(nodes.competitionDate.textContent);assert.ok(sections.every(e=>!e.hidden)); assert.ok(nodes.competitionAccess.removed);}
  else {assert.ok(sections.every(e=>e.hidden));assert.match(nodes.competitionAccess.textContent,/Coach access is required/);assert.equal(nodes.competitionAccess.link.href,"/coach-login");}
}
test("authorized Coach identity and date revealed after guard",()=>verifyHub(true));
test("denied user sees sign-in, not entry cards",()=>verifyHub(false));
function checkMode(pathname,search,expected){
  const code=schedule.match(/const pastEntry =[\s\S]+?let listMode = pastEntry \? "history" : "upcoming";/)[0];
  const block=schedule.match(/if \(pastEntry\) \{\n  el\("upcomingFilter"\)[\s\S]+?\n\}/)[0];
  const active=new Set(["upcomingFilter"]);const retry={href:"https://fixture.test/login/?returnUrl=%2Fcoaches%2Fcompetition-schedule%2F"};
  const el=id=>id==="competitionRetry"?{querySelectorAll:()=>[retry]}:{classList:{add:()=>active.add(id),remove:()=>active.delete(id)}};
  const result=vm.runInNewContext(code+"\n"+block+"\nlistMode",{el,location:{pathname,search,origin:"https://fixture.test"},URLSearchParams,URL});
  assert.equal(result,expected);assert.equal(active.has("historyFilter"),expected==="history");assert.equal(active.has("upcomingFilter"),expected==="upcoming");
  if(expected==="history")assert.equal(new URL(retry.href,"https://fixture.test").searchParams.get("returnUrl"),"/coaches/competition-schedule/?view=history");
  else assert.equal(new URL(retry.href,"https://fixture.test").searchParams.get("returnUrl"),"/coaches/competition-schedule/");
}
test("past entry selects History and survives existing academy retry",()=>checkMode("/coaches/competition-schedule/","?view=history","history"));
test("regular Plan entry stays Upcoming",()=>checkMode("/coaches/competition-schedule/","","upcoming"));
test("Management view is unaffected",()=>checkMode("/management/competition/","?view=history","upcoming"));
test("existing live protections and canonical handoff are retained",()=>{
  assert.match(schedule,/requireManagement\(\) : requireCoach\(\)/);
  assert.match(schedule,/openCompetitionAcademy\(callList\)/);
  assert.match(schedule,/competitionLinked","1"/);
  assert.match(schedule,/data-attendance/);
  assert.match(schedule,/competitionAttendance:\{expectedRevision:result.revision/);
  assert.match(schedule,/Save failed/);
  assert.match(schedule,/No XP awarded/);
});
