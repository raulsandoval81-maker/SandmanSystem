import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const source=readFileSync("public/athletes/lanes/strength/strength.js","utf8");
const start=source.indexOf("function historicalIronConditioning");
const end=source.indexOf("async function loadStrengthSession");
const context=runInNewContext(source.slice(start,end)+"\n({renderResponseBlock,historicalIronConditioning})",{
  esc:v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;"),
  renderList:items=>items.join(" "),
  renderExerciseList:items=>items.join(" ")
});
const session={type:"iron",generated:{explosive:"Jump",seasonBlock:{mainLift:["Squat"],secondaryLift:["Press"],assistance:["Row"],conditioning:{options:["Sled Push"]}}}};
test("all active Iron Work/explosive paths omit conditioning finisher, retain lift blocks",()=>{
  for(const type of ["iron","explosive"]){
    const html=context.renderResponseBlock({...session,type},null,true);
    assert.doesNotMatch(html,/Conditioning Finish|strength-conditioning|Sled Push/);
    assert.match(html,/Explosive/);assert.match(html,/Main Lift/);assert.match(html,/Secondary Lift/);assert.match(html,/Assistance/);
    assert.match(html,/class="strength-work-card"/);
  }
});
test("previous conditioning response stays visible but is not an editable active block",()=>{
  for(const existing of [{conditioning:"Previous 5 rounds"},{body:"Main Lift: Squat\nConditioning Finish: Previous 5 rounds"}]){
    const html=context.renderResponseBlock(session,existing,true);
    assert.match(html,/Previously recorded conditioning/);
    assert.match(html,/Previous 5 rounds/);
    assert.doesNotMatch(html,/strength-conditioning|Sled Push/);
    assert.equal(context.historicalIronConditioning(existing),"Previous 5 rounds");
  }
  assert.match(source,/const conditioning = historicalIronConditioning\(existing\);/);
  assert.match(source,/Conditioning Finish \(previously recorded\)/);
});
test("standalone assigned remote conditioning still has its original required entry",()=>{
  const html=context.renderResponseBlock({type:"remote_hiit",workout:[]},null,true);
  assert.match(html,/Remote Conditioning Session/);assert.match(html,/strength-conditioning/);
  assert.match(source,/Conditioning response required\./);
});
test("baseline assessment remains intact and Strength card surfaces use theme colors",()=>{
  const html=context.renderResponseBlock({track:{baseline:{fields:[{key:"mile_time",label:"Mile"}]}}},null,true);
  assert.match(html,/baseline-mile_time/);
  const page=readFileSync("public/athletes/lanes/strength/index.html","utf8");
  assert.match(page,/background:var\(--athlete-panel\); color:var\(--athlete-ink\)/);
  assert.match(page,/data-athlete-theme="night"/);
});
