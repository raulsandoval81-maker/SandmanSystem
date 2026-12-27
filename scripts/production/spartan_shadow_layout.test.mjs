import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const root = process.argv[2] || ".";
const file=p=>readFileSync(root+"/public/"+p,"utf8");
const clock=file("assets/js/spartan-workout-clock.js");
const css=file("assets/css/spartan-workout-clock.css");
test("setup places Start before settings and conditional Gym Access",()=>{
 assert.ok(clock.indexOf("data-clock-start")<clock.indexOf("data-clock-settings"));
 assert.match(clock,/<a class="lesson-action spartan-gym-access" data-clock-gym hidden>Gym Access<\/a>/);
 assert.match(css,/grid-row: 1; width: 100%/);
 assert.match(css,/\[data-clock-gym\] \{\s*grid-column: 2; grid-row: 2/);
 assert.match(css,/\.spartan-clock-board \[data-clock-gym\].*display: none !important/);
});
test("both Spartan tracks use theme ink without lesson-count duplication",()=>{
 for(const lane of ["f4","f8"]){
  const s=file("athletes/lanes/"+lane+"-conditioning/"+lane+"-conditioning.js");
  assert.match(s,/progress\.className = "spartan-assignment-status"/);
  assert.match(s,/progress\.textContent = `Level \$\{spartan\.state\.level\} · Coach supervised`/);
  assert.doesNotMatch(s,/Session \$\{sessionN\} of 120/);
 }
 assert.match(css,/\.spartan-assignment-status \{[\s\S]+?color: var\(--athlete-ink\); opacity: 1/);
});
test("Gym Access is the prior gated link, never a new youth link or inferred season",()=>{
 const f4=file("athletes/lanes/f4-conditioning/f4-conditioning.js"),f8=file("athletes/lanes/f8-conditioning/f8-conditioning.js");
 assert.match(f4,/if \(spartan\?\.workout && container\.isConnected\)/);
 assert.match(f4,/readCoachedStrengthPhase\(\)\.then/);
 assert.match(f4,/if \(!season \|\| !iron\?\.isConnected\) return/);
 assert.match(f4,/iron\.hidden = false/);
 assert.doesNotMatch(f8,/data-clock-gym|Gym Access/);
});
test("Shadow uses the existing shared nav and one preview navigation affordance",()=>{
 const html=file("athletes/shadow-trainer/index.html"),boot=file("athletes/shadow-trainer/bootstrap.js");
 assert.equal((html.match(/athlete-nav\.js/g)||[]).length,1);
 assert.match(html,/id="shadowPreviewActions"/);
 assert.match(boot,/getElementById\("shadowAccess"\)\.hidden = true/);
});
test("Shadow hides preview chrome only during active verified training; pause and stop remain",()=>{
 const s=file("athletes/shadow-trainer/pilot-timer-v1.js"),css=file("athletes/shadow-trainer/pilot-timer-v1.css");
 assert.match(s,/if \(hasVerifiedLaunch && previewActions\) \{[\s\S]+?previewActions\.hidden = active/);
 assert.match(s,/ui\.pause\.hidden = !active/);assert.match(s,/ui\.stop\.hidden = !active/);
 assert.match(css,/data-shadow-active="true"\] > :is\(\.athlete-shell-header,\.athlete-shell-footer/);
 assert.doesNotMatch(s,/shadow-cadence-caller|cadence-preview/);
});
