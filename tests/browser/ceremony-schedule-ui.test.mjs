import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

const code=readFileSync(new URL("../../public/coaches/ceremonies/ceremony-schedule-ui.js", import.meta.url),"utf8")
  .replace(/^import .+;$/gm,"").replace("export function","function");
const step=()=>new Promise(resolve=>setImmediate(resolve));
async function harness(call, editable = true, role = "admin") {
  class Input {
    value=""; disabled=true; validity={valid:true}; options=[{}];
    handlers={};
    get valueAsNumber(){return Number(this.value);}
    set selectedIndex(i){this.value=this.options[i]?.value||"";}
    addEventListener(event,fn){this.handlers[event]=fn;}
    append(option){this.options.push(option);}
    querySelector(selector){return selector === "[data-ceremony-next]" ? this.next : this.status;}
    querySelectorAll(){return [];}
    reportValidity(){return true;}
  }
  const inputs=Object.fromEntries(["year","location","date","time","save","reload","quarter","track","firstGraduation","findNext"].map(n=>[n,new Input()]));
  inputs.track.value="f4";
  const form=new Input(), summary={};
  form.status={};form.next={};form.elements={namedItem:n=>inputs[n]};
  const context=vm.createContext({
    functions:{},httpsCallable:(_,name)=>{assert.equal(name,"ceremonySchedule");return call;},
    loadStaff:async()=>({staff:{role,scope:{locationIds:["santa-ynez-valley"]}}}), editable,
    LOCATION_IDS:["santa-ynez-valley"], LOCATION_NAMES:{"santa-ynez-valley":"Santa Ynez Valley"},
    document:{createElement:()=>({})},form,inputs,summary
  });
  vm.runInContext(code+'\nmountCeremonySchedule(form, inputs.quarter, summary, () => {}, {loadStaff, editable});',context);
  await step();
  return {form,inputs,summary};
}
test("loads the saved schedule, then saves only the selected staff slot",async()=>{
  const calls=[];
  const {form,inputs,summary}=await harness(async req=>{
    calls.push(req);
    return {data:{plan:{date:req.date||"2028-02-29",revision:req.action==="save"?2:1}}};
  });
  assert.match(summary.textContent,/^Feb 29, 2028$/);
  assert.equal(inputs.save.disabled,false);
  inputs.date.value="2028-03-03";
  await form.handlers.submit({preventDefault(){}});
  assert.equal(calls[1].revision,1);
  assert.deepEqual(Object.keys(calls[1]).sort(),["action","date","quarter","revision","year"]);
  assert.equal(calls[1].action,"save");
  assert.match(summary.textContent,/^Mar 3, 2028$/);
  assert.match(form.status.textContent,/Saved for staff/);
});
test("never presents a failed save as confirmed, and locks editing until reload",async()=>{
  const {form,inputs,summary}=await harness(async req=>{
    if(req.action==="save") throw Object.assign(new Error("timeout"),{code:"functions/unavailable"});
    return {data:{plan:null}};
  });
  inputs.date.value="2028-02-29"; inputs.date.value="2028-03-03";
  await form.handlers.submit({preventDefault(){}});
  assert.equal(summary.textContent,"Not scheduled");
  assert.match(form.status.textContent,/Couldn’t confirm the save/);
  assert.equal(inputs.save.disabled,true);
  await inputs.reload.handlers.click();
  assert.equal(inputs.save.disabled,false);
});

test("a Coach sees the saved date but cannot submit even if the form is triggered",async()=>{
  const calls=[];
  const {form,inputs,summary}=await harness(async req=>{
    calls.push(req);return {data:{plan:{date:"2028-02-29",revision:1}}};
  },false,"coach");
  assert.match(summary.textContent,/^Feb 29, 2028$/);
  assert.equal(inputs.save.disabled,true);
  await form.handlers.submit({preventDefault(){}});
  assert.deepEqual(calls.map(x=>x.action),["load"]);
});

test("Management cannot edit the global ceremony even if edit controls are requested",async()=>{
  const calls=[];
  const {form,inputs}=await harness(async req=>{
    calls.push(req);return {data:{plan:null}};
  },true,"management");
  assert.equal(inputs.save.disabled,true);
  await form.handlers.submit({preventDefault(){}});
  assert.deepEqual(calls.map(x=>x.action),["load"]);
});

test("finds a confirmed national date after the first local graduation without saving",async()=>{
  const calls=[];
  const {form, inputs}=await harness(async req=>{
    calls.push(req);
    return {data:{plan:req.action === "next" ? {date:"2028-06-05",revision:1} : null}};
  },false,"coach");
  inputs.firstGraduation.value="2028-04-02";
  await inputs.findNext.handlers.click();
  assert.match(form.next.textContent,/Jun 5, 2028. Celebrate in your city/);
  assert.equal(calls[1].afterDate,"2028-04-02");
  assert.deepEqual(calls.map(x=>x.action),["load","next"]);
});
