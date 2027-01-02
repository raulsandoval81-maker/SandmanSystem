import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const root = new URL("../../public/parent/my-athlete/", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const jsPath = new URL("my-athlete.js", root);
const js = readFileSync(jsPath, "utf8");
const css = readFileSync(new URL("my-athlete.css", root), "utf8");
test("preserves the linked athlete selection and display hooks", () => {
  for (const id of ["athleteSelectorWrap","athleteSelector","athlete-name","athlete-tier","athlete-tag","parentGardenImage","summary-xp","summary-xp-percent","summary-stripe","summary-stripe-boxes","summary-grind","rankBar","combatDisciplineSelectorWrap","milestone-xp","milestone-stripe"]) {
    assert.equal([...html.matchAll(new RegExp('id="' + id + '"', "g"))].length, 1, id);
  }
  assert.match(js, /httpsCallable\(functions, "getMyAthlete"\)/);
  assert.match(js, /athletes\.find\(/);
  assert.match(js, /if \(auth\.currentUser\?\.uid !== userUid\) return;/);
  assert.match(js, /resolveParentAthleteContext\(a,/);
  assert.match(js, /resolveParentDisciplineXp\(a, context\)/);
  assert.match(js, /renderDigitalBelt\(/);
  assert.match(js, /parentGardenArt\(a, context, tierName\)/);
});
test("progress and milestone share the single profile card", () => {
  assert.match(html, /class="athlete-hero card"[\s\S]*class="progress-card"[\s\S]*id="rankBar"[\s\S]*class="athlete-milestone"[\s\S]*id="milestone-stripe"[\s\S]*<\/section>/);
  assert.match(html, /class="en">Next Milestone/);
  assert.match(html, /class="es">Próximo Objetivo/);
  assert.match(css, /body\.parent-my-athlete \.parent-member-header/);
  assert.match(css, /@media \(max-width:700px\)/);
});
test("removed duplicate panels and live-retired nutrition do not return", () => {
  for (const id of ["parent-spartan","parent-teen-nutrition-plan","today-box","activity-list","coach-note"]) {
    assert.ok(!html.includes('id="' + id + '"'), id);
    assert.ok(!js.includes('"' + id + '"'), id);
  }
  for (const hook of ["spartanSessionCall","getParentInbox","loadPublishedLocationSchedule","mountTeenPlan","hideTeenPlan"]) assert.ok(!js.includes(hook), hook);
});
test("module parses and cache-busting is consistent", () => {
  execFileSync(process.execPath, ["--check", jsPath.pathname]);
  assert.match(html, /my-athlete\.js\?v=parent-progress-5/);
  assert.match(html, /my-athlete\.css\?v=parent-progress-5/);
});

test("virtue display chooses real issued tags and never synthesizes missing values", () => {
  const body=js.slice(js.indexOf("function getVirtueTag("),js.indexOf("function getTier("));
  const read=vm.runInNewContext(body+"\ngetVirtueTag;");
  assert.equal(read({mintVirtueTagDisplay:" Issued display ",mintVirtueTag:"stored"}),"Issued display");
  assert.equal(read({mintVirtueTagDisplay:"   ",mintVirtueTag:"Existing tag",virtueName:"Focus"}),"Existing tag");
  assert.equal(read({mintVirtueTagDisplay:"—",mintTag:"Legacy tag",virtueName:"Honor"}),"Legacy tag");
  assert.equal(read({virtueName:"Respect"}),"Respect");
  assert.equal(read({id:"F8_1234",mintVirtueTagDisplay:"   "}),"—");
  assert.equal(read({mintVirtueTagDisplay:{}}),"—");
});
