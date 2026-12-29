import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const script = readFileSync(new URL("../../public/coaches/safety/safety.js",import.meta.url),"utf8")
  .replace(/^import[\s\S]*?from\s+"[^"]+";\s*/gm,"");
async function fixture(response, duplicate = false) {
  const panel={hidden:true,innerHTML:"",classList:{add(){panel.hidden=true},remove(){panel.hidden=false}},replaceChildren(){panel.innerHTML=""}};
  const input={value:"SYNTHETIC"};
  const status={textContent:"",style:{}};
  const listeners=[];
  let click, requests=[];
  const lookup={dataset:{},disabled:false,addEventListener(_type,fn){click=fn}};
  const auth={currentUser:{uid:"synthetic-coach",isAnonymous:false},onAuthStateChanged(fn){listeners.push(fn)}};
  const roster={docs:[{id:"synthetic-athlete",data:()=>({id:"spoofed-id",uid:"SYNTHETIC",publicName:"Synthetic athlete",parentPhoneDigits:"5550105678",medical:"DO NOT RENDER BEFORE SERVER",emergency:{name:"OLD"}})}]};
  if (duplicate) roster.docs.push({id:"second-athlete",data:()=>({name:"SYNTHETIC"})});
  const ctx=vm.createContext({ document:{getElementById:id=>({athleteSearch:input,lookupBtn:lookup,status,profileBox:panel})[id]},
    ensureSignedIn:async()=>auth.currentUser,auth,functions:{},getScopedCoachAthletes:async()=>roster,
    httpsCallable:(_,name)=>{assert.equal(name,"getCoachSafetyProfile");return async payload=>{requests.push({...payload});return response(payload)}}});
  await vm.runInContext("(async()=>{"+script+"})()",ctx);
  return {panel,input,status,click,auth,listeners,requests,lookup};
}
const success={data:{athleteId:"synthetic-athlete",emergency:{name:"<Synthetic contact>",phone:"5550101234"},emergencySource:"enrollment",medical:"Synthetic medical",medicalSource:"enrollment",enrollmentStatus:"matched"}};
test("scoped roster then callable; only verified emergency and medical shown, escaped",async()=>{
  const f=await fixture(async()=>success);
  await f.click();
  assert.deepEqual(f.requests,[{athleteId:"synthetic-athlete"}]);
  assert.equal(f.panel.hidden,false);
  assert.match(f.panel.innerHTML,/&lt;Synthetic contact&gt;/);
  assert.match(f.panel.innerHTML,/Synthetic medical/);
  assert.match(f.panel.innerHTML,/Approved enrollment/);
  assert.match(f.panel.innerHTML,/5550105678/);
  assert.doesNotMatch(f.panel.innerHTML,/DO NOT RENDER BEFORE SERVER|OLD/);
});
test("denied lookup clears previous result and never shows roster's sensitive fallback",async()=>{
  let count=0;
  const f=await fixture(async()=>{if(++count>1)throw Error("denied");return success});
  await f.click(); await f.click();
  assert.equal(f.panel.hidden,true);
  assert.equal(f.panel.innerHTML,"");
  assert.match(f.status.textContent,/unavailable/);
});
test("server ID mismatch clears instead of showing another athlete's details",async()=>{
  const f=await fixture(async()=>({data:{...success.data,athleteId:"other"}}));
  await f.click();
  assert.equal(f.panel.hidden,true);
  assert.equal(f.panel.innerHTML,"");
});
test("sign-out during server lookup cannot render stale response",async()=>{
  let finish; const f=await fixture(()=>new Promise(resolve=>{finish=resolve}));
  const pending=f.click(); await new Promise(resolve=>setImmediate(resolve)); assert.equal(typeof finish,"function");
  f.auth.currentUser=null; f.listeners.forEach(fn=>fn(null)); finish(success); await pending;
  assert.equal(f.panel.hidden,true);
  assert.equal(f.panel.innerHTML,"");
});
test("missing or ambiguous values are identified, never presented as medically clear",async()=>{
  const f=await fixture(async()=>({data:{athleteId:"synthetic-athlete",emergency:{},emergencySource:"missing",medical:"",medicalSource:"missing",enrollmentStatus:"ambiguous"}}));
  await f.click();
  assert.match(f.panel.innerHTML,/Not recorded/);
  assert.match(f.panel.innerHTML,/Multiple matching records/);
  assert.doesNotMatch(f.panel.innerHTML,/DO NOT RENDER BEFORE SERVER/);
});

test("ambiguous search does not read a safety record",async()=>{
  const f=await fixture(async()=>success,true);
  await f.click();
  assert.equal(f.requests.length,0);
  assert.equal(f.panel.hidden,true);
  assert.match(f.status.textContent,/exact Sandman ID/);
});

test("initial same-user auth callback cannot discard a valid in-flight lookup",async()=>{
  let finish; const f=await fixture(()=>new Promise(resolve=>{finish=resolve}));
  assert.equal(f.lookup.dataset.safetyReady,"true");assert.equal(f.lookup.disabled,false);
  const pending=f.click(); await new Promise(resolve=>setImmediate(resolve)); assert.equal(typeof finish,"function");
  f.listeners.forEach(fn=>fn(f.auth.currentUser)); finish(success); await pending;
  assert.equal(f.panel.hidden,false);assert.match(f.panel.innerHTML,/Synthetic medical/);
  assert.equal(f.status.textContent,"Safety profile loaded.");
});
test("different coach identity invalidates in-flight result even without full sign-out",async()=>{
  let finish; const f=await fixture(()=>new Promise(resolve=>{finish=resolve}));
  const pending=f.click(); await new Promise(resolve=>setImmediate(resolve));
  f.auth.currentUser={uid:"another-coach",isAnonymous:false};
  f.listeners.forEach(fn=>fn(f.auth.currentUser)); finish(success); await pending;
  assert.equal(f.panel.hidden,true);assert.equal(f.panel.innerHTML,"");
});
