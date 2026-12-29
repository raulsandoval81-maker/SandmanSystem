import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const src=fs.readFileSync("public/assets/js/facility-safety.js","utf8").replace(/^import .*;$/gm,"");
const keys=["address","firstAid","aed","exits","hospital","contacts"];
function fixture(mode="coach"){
 const names=["facilityLocation","facilityReload","facilityStatus","facilityReview",...keys.map(x=>"facility-"+x),...(mode==="management"?["facilityForm","facilityFields","facilityConfirmed","facilitySave"]:[])];
 const nodes=Object.fromEntries(names.map(id=>[id,{value:"",textContent:"",disabled:false,checked:false,listeners:{},options:[],addEventListener(n,fn){this.listeners[n]=fn},replaceChildren(...options){this.options=options;this.value=""},add(o){this.options.push(o)}}]));
 let observer;const pending=[],auth={currentUser:null};
 const ctx={auth,functions:{},httpsCallable:()=>payload=>new Promise((resolve,reject)=>pending.push({payload,resolve,reject})),onAuthStateChanged:(_,fn)=>{observer=fn},document:{querySelector:()=>({dataset:{facilityMode:mode}}),getElementById:id=>nodes[id]},Option:function(name,value){this.name=name;this.value=value}};
 vm.runInNewContext(src,ctx);
 const login=(uid)=>{auth.currentUser=uid?{uid}:null;return observer(auth.currentUser)};
 const choose=id=>{nodes.facilityLocation.value=id;nodes.facilityLocation.listeners.change();};
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 const next=()=>{assert.ok(pending.length);return pending.shift()};
 const locations=async(uid="staff",canEdit=mode==="management")=>{const p=login(uid);const req=next();assert.equal(req.payload.action,"locations");req.resolve({data:{canEdit,locations:[{id:"santa-ynez-valley",name:"Santa Ynez"},{id:"lompoc",name:"Lompoc"}]}});await p};
 return {nodes,login,choose,settle,next,locations,pending};
}
const result=(locationId,address="Synthetic address",revision=1)=>({data:{locationId,revision,details:{address},reviewedAt:123456,canEdit:true}});
test("Coach chooses actual location explicitly, no guessed home location",async()=>{
 const f=fixture();await f.locations();assert.equal(f.pending.length,0);assert.equal(f.nodes.facilityLocation.value,"");f.choose("lompoc");let q=f.next();assert.equal(q.payload.locationId,"lompoc");q.resolve(result("lompoc"));await f.settle();assert.equal(f.nodes["facility-address"].textContent,"Synthetic address");assert.equal(f.nodes["facility-aed"].textContent,"Not verified");assert.equal(f.nodes.facilityForm,undefined);
});
test("stale responses from another location or signed-out user are discarded",async()=>{
 const f=fixture();await f.locations();f.choose("santa-ynez-valley");let first=f.next();f.choose("lompoc");let second=f.next();first.resolve(result("santa-ynez-valley","Wrong old address"));await f.settle();assert.equal(f.nodes["facility-address"].textContent,"Not verified");await f.login(null);second.resolve(result("lompoc","Post signout"));await f.settle();assert.equal(f.nodes["facility-address"].textContent,"Not verified");assert.ok(f.nodes.facilityLocation.disabled);
});
test("Management must explicitly review; saving reloads server result",async()=>{
 const f=fixture("management");await f.locations();f.choose("santa-ynez-valley");f.next().resolve(result("santa-ynez-valley"));await f.settle();assert.equal(f.nodes.facilityFields.disabled,false);assert.equal(f.nodes.facilitySave.disabled,true);
 f.nodes["facility-address"].value="New verified address";f.nodes.facilityConfirmed.checked=true;f.nodes.facilityConfirmed.listeners.change();assert.equal(f.nodes.facilitySave.disabled,false);
 const p=f.nodes.facilityForm.listeners.submit({preventDefault(){}});const q=f.next();assert.equal(q.payload.action,"save");assert.equal(q.payload.confirmed,true);assert.equal(q.payload.revision,1);assert.equal(q.payload.details.address,"New verified address");q.resolve({data:{revision:2}});await f.settle();const read=f.next();assert.equal(read.payload.action,"get");read.resolve(result("santa-ynez-valley","New verified address",2));await p;assert.equal(f.nodes["facility-address"].value,"New verified address");assert.equal(f.nodes.facilityConfirmed.checked,false);
});
test("failed read clears existing document and leaves unavailable safety fields",async()=>{const f=fixture();await f.locations();f.choose("lompoc");f.next().reject(new Error("unavailable"));await f.settle();assert.equal(f.nodes["facility-address"].textContent,"Not verified");assert.match(f.nodes.facilityStatus.textContent,/unavailable/);});
test("Management denies edit UI to non-Management account",async()=>{const f=fixture("management");await f.locations("coach",false);assert.ok(f.nodes.facilityFields.disabled);assert.ok(f.nodes.facilityLocation.disabled);assert.match(f.nodes.facilityStatus.textContent,/Management access/);});
test("both pages preserve existing emergency and operational routes; no direct client database access",()=>{
 const coach=fs.readFileSync("public/coaches/safety/facility.html","utf8"), mgmt=fs.readFileSync("public/management/logistics/index.html","utf8");
 for(const key of keys){assert.ok(coach.includes('id="facility-'+key+'"'));assert.ok(mgmt.includes('id="facility-'+key+'"'))}
 assert.match(coach,/Call 911/);assert.match(coach,/\/coaches\/safety\/lookup.html/);for(const route of ["attendance","schedule","inventory"])assert.ok(mgmt.includes("/management/"+route+"/"));
 assert.doesNotMatch(src,/getDoc|setDoc|updateDoc|localStorage|innerHTML/);
});
