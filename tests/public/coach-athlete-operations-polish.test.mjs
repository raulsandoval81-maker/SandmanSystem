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
test("unreleased nutrition link stays in source; production candidate retains precisely six approved cards",()=>{
  assert.equal(hub.split(nutritionLine).length,2);
  assert.deepEqual(links(six),["/coaches/roster/","/coaches/assessments/","/coaches/skill-check/","/coaches/progression/","/coaches/testing/","/coaches/recognition/"]);
  assert.equal(sha(six),"9fd9968d62577d6db984c18fa1401b5798fc13b3325a284b965f36b9b8fc069c");
  const before=six.replace(/  <style id="athlete-operations-polish">[\s\S]*?  <\/style>\n/,"");
  assert.equal(sha(before),liveSixBase,"Only the new CSS block may differ from the six-card live baseline");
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
  assert.equal(sha(progression),"bc130fed080d6392f576bf9a632c3b4f3f3e870078b108c92a403df99ab2ed9c");
});
test("previously reviewed Recognition sources preserved byte-for-byte",()=>{
  assert.equal(sha(read("public/coaches/recognition/index.html")),"33307ff476197487c13b08305bca87594639ae013b19c5c501796aeff53ac04b");
  assert.equal(sha(read("public/coaches/recognition/recognition.js")),"8b50c9866facd896f319b9dd286a231ad081557a32f8be06c0da080fdf5371e9");
});
