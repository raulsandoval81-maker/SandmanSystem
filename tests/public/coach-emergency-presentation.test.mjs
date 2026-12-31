import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const base=process.env.EMERGENCY_FIXTURE_DIR || "public/coaches/safety";
const pages=["index.html","lookup.html","protocols.html","medical.html","facility.html"];
const read=(f)=>fs.readFileSync(path.join(base,f),"utf8");
const original=[["Medical Emergency", ["Stop all activity.", "Assign coach to athlete.", "Call 911 if required.", "Retrieve emergency contact.", "Contact parent/guardian.", "Document incident."]], ["Head / Neck Injury", ["Do not move athlete.", "Stabilize area.", "Assess responsiveness.", "Call EMS if needed.", "Notify parent immediately."]], ["Bleeding", ["Stop activity.", "Apply pressure.", "Use protective gloves.", "Clean affected area.", "Follow return-to-play rules."]], ["Asthma Attack", ["Remove athlete from activity.", "Assist with inhaler if available.", "Monitor breathing.", "Call EMS if symptoms escalate.", "Contact parent."]], ["Allergic Reaction", ["Identify symptoms.", "Use emergency medication if prescribed.", "Call 911 for severe reaction.", "Contact parent immediately.", "Document event."]], ["Missing Athlete", ["Stop activity.", "Secure facility.", "Account for all athletes.", "Search designated areas.", "Contact parent.", "Call authorities if needed."]], ["Fire / Evacuation", ["Stop activity.", "Evacuate immediately.", "Use designated exits.", "Account for all athletes.", "Call emergency services."]], ["Facility Lockdown", ["Secure all entrances.", "Move athletes to safe area.", "Remain quiet.", "Follow law enforcement instructions.", "Contact parents when safe."]]];
test("all five pages retain shared Coach shell and emergency area",()=>{
 for(const file of pages){const s=read(file); assert.match(s,/data-coach-area="emergency"/);assert.match(s,/data-coach-shell-content/);assert.match(s,/coach-shell.js\?v=1/);assert.match(s,/safety.css\?v=emergency-compact-1/);}
});
test("landing links each existing safety tool; all tools link back",()=>{
 const home=read("index.html");
 for(const f of pages.slice(1)){assert.ok(home.includes('/coaches/safety/'+f));assert.match(read(f),/class="safety-back" href="\/coaches\/safety\/"/);}
 assert.match(home,/href="\/coaches\/hub\/"/);
});
test("existing lookup IDs and script preserved",()=>{
 const s=read("lookup.html");
 for(const id of ["athleteSearch","lookupBtn","status","profileBox"])assert.equal((s.match(new RegExp('id="'+id+'"',"g"))||[]).length,1);
 assert.match(s,/type="module" src="\/coaches\/safety\/safety.js"/);assert.match(s,/label for="athleteSearch"/);assert.match(s,/aria-live="polite"/);
 assert.match(s,/Missing information is not confirmation/);
});
test("all eight existing protocols remain verbatim and visible on expansion",()=>{
 const s=read("protocols.html");const actual=[...s.matchAll(/<details[^>]*><summary>(.*?)<\/summary>(.*?)<\/details>/gs)].map(m=>[m[1],[...m[2].matchAll(/<li>(.*?)<\/li>/gs)].map(x=>x[1])]);
 assert.deepEqual(actual,original);assert.match(s,/protocol-card" open><summary>Medical Emergency/);
});
test("medical is explicitly a reference with existing scoped lookup link",()=>{
 const s=read("medical.html");assert.match(s,/not a live list of athlete medical alerts/);assert.match(s,/href="\/coaches\/safety\/lookup.html"/);
 for(const title of ["Asthma","Allergies","Medication","Diabetes","Seizure History","Other Alerts"]) assert.ok(s.includes("<h2>"+title+"</h2>"));
});
test("facility does not misrepresent missing emergency data",()=>{
 const s=read("facility.html");assert.match(s,/Checking authorized locations/);assert.equal((s.match(/Not verified<\/p>/g)||[]).length,6);assert.match(s,/id="facilityLocation" disabled/);assert.match(s,/type="module" src="\/assets\/js\/facility-safety.js\?v=1"/);
 for(const label of ["Facility Address","First Aid Kit","AED Location","Emergency Exits","Nearest Hospital","Coach Emergency Contacts"])assert.ok(s.includes("<h2>"+label+"</h2>"));
 assert.match(s,/href="\/coaches\/safety\/lookup.html"/);
});
test("no forms or submission paths; only the approved facility read module added",()=>{
 for(const file of pages){const s=read(file);const checked=file==="facility.html"?s.replace('<script type="module" src="/assets/js/facility-safety.js?v=1"></script>',""):s;assert.doesNotMatch(checked,/<form|https?:\/\/|<script(?! src="\/coaches\/_ui\/coach-shell.js| type="module" src="\/coaches\/safety\/safety.js)/i);}
});
test("responsive styles, day/night theme and focus safety are scoped",()=>{
 const s=read("safety.css");assert.match(s,/html\[data-theme="light"\] .safety-page/);assert.match(s,/@media\(max-width:680px\)/);assert.match(s,/focus-visible/);assert.match(s,/minmax\(0,1fr\)/);assert.match(s,/\.safety-page \.hidden/);
});

test("four direct same-tab tool links; no embedded panels or duplicate fallbacks",()=>{
 const home=read("index.html");
 const links=[...home.matchAll(/<a class="card safety-link" href="([^"]+)" data-tool="([^"]+)">/g)].map(m=>[m[2],m[1]]);
 assert.deepEqual(links,[
  ["lookup","/coaches/safety/lookup.html"],
  ["protocols","/coaches/safety/protocols.html"],
  ["medical","/coaches/safety/medical.html"],
  ["facility","/coaches/safety/facility.html"]
 ]);
 assert.doesNotMatch(home,/<iframe|<details|<summary|target="_blank"|safety-inline|data-safety-frame-slot|Open full page/);
 assert.match(home,/Choose a tool to open its dedicated page/);
 assert.match(home,/Call 911 for serious injury/);
});

test("compact back link is inside every heading after its title, preserving return destinations",()=>{
 for(const f of pages){
  const html=read(f);
  const heading=html.match(/<header class="safety-heading">([\s\S]*?)<\/header>/)?.[1];
  assert.ok(heading,f);
  const target=f==="index.html"?"/coaches/hub/":"/coaches/safety/";
  const label=f==="index.html"?"Back to Coach Home":"Back to Emergency Operations";
  assert.ok(heading.includes('<a class="safety-back" href="'+target+'" aria-label="'+label+'">‹ Back</a>'),f);
  assert.ok(heading.indexOf('class="safety-back"')>heading.indexOf("</h1>"),f);
  assert.equal((html.match(/class="safety-back"/g)||[]).length,1,f);
 }
});
