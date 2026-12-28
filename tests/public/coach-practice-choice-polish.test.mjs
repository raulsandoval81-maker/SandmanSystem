import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
const s=fs.readFileSync(process.env.PRACTICE_HTML||"public/coaches/practice/index.html","utf8");
test("four distinct choices with numbered tags in order",()=>{
 const cards=[...s.matchAll(/<(button|a)\b[^>]*class="practice-choice"[^>]*>([\s\S]*?)<\/\1>/g)];
 assert.equal(cards.length,4);
 assert.deepEqual(cards.map(x=>x[2].match(/class="choice-number">(\d)</)?.[1]),["1","2","3","4"]);
 assert.deepEqual(cards.map(x=>x[2].match(/<h3>(.*?)<\/h3>/)?.[1]),["Plan Workout","Quick Start Practice","Record Past Practice","Verify Weekend Clinic"]);
 assert.ok(cards.every(x=>/class="choice-tag"/.test(x[2])));
});
test("clinic destination is unchanged",()=>assert.match(s,/<a class="practice-choice" href="\/coaches\/daily-xp\/\?category=weekend-clinic">/));
test("all three existing practice mode selectors are unchanged",()=>assert.deepEqual([...s.matchAll(/data-practice-flow="(.*?)"/g)].map(x=>x[1]),["normal","coach-directed","after-the-fact"]));
test("shared shell and existing practice script unchanged",()=>{assert.match(s,/coach-shell.js\?v=3/);assert.match(s,/practice.js\?v=20261011-7/);assert.match(s,/id="activePracticeFlow"\s+aria-live="polite"\s+hidden/);});
test("all identity and workflow hooks preserved",()=>{for(const id of ["practiceDate","practiceCoach","practiceChoicePanel","practiceChoiceHeading","activePracticeFlow","activeFlowTitle","activeFlowDescription","startFlowDescription","startFlowSteps","startFlowActions"])assert.equal((s.match(new RegExp('id="'+id+'"',"g"))||[]).length,1,id)});
test("desktop 2x2 and phone stack",()=>{assert.match(s,/\.choice-grid\{\s*display:grid;\s*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);assert.match(s,/@media\(max-width:650px\)\{\s*\.choice-grid\{\s*grid-template-columns:1fr/);});
