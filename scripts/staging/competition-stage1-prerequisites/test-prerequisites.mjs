import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import test from "node:test";

const lib = process.argv[2] || process.env.STAGE1351_COMPILED;
if (!lib) throw Error("Pass isolated compiled functions/lib directory");
const require = createRequire(import.meta.url);
const A="santa-ynez-valley",B="lompoc",Y=2098;
const row=(name,locationIds=[A],synthetic=true,year=Y,disciplineId="wrestling")=>({name, locationIds,synthetic,seasonYear:year,disciplineId,programScopes:[disciplineId],eventType:"competition",visibility:"internal",status:"active",publicationStatus:"draft",startDate:`${year}-08-01`,endDate:`${year}-08-01`,timePrecision:"date",locationName:"Synthetic venue"});
function fixture(role="coach",locations=[A],project="sandman-combat-staging",claim=true) {
 const records=new Map(), actor={uid:"fixture",role,scope:{locationIds:locations}};
 let queries=0,writes=0;
 class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
 const snap=key=>({id:key.split("/").at(-1),ref:{path:key},exists:records.has(key),data:()=>records.get(key)});
 const coll=()=>({where:()=>coll(),get:async()=>{queries++; return {docs:[...records.keys()].map(snap)}}});
 const db={doc:key=>({path:key,get:async()=>snap(key)}),collection:coll,runTransaction:async fn=>fn({
   get:async ref=>ref.get?ref.get():snap(ref.path),
   set:(ref,data)=>{writes++;records.set(ref.path,{...records.get(ref.path),...data})},
   update:(ref,data)=>{writes++;records.set(ref.path,{...records.get(ref.path),...data})}})};
 const modules={"firebase-admin/firestore":{getFirestore:()=>db,FieldValue:{serverTimestamp:()=>"time"},Timestamp:{fromDate:x=>x}},
 "firebase-functions/v2/https":{HttpsError,onCall:fn=>fn},"../services/staffAuthorization":{OPERATIONAL_STAFF_ROLES:["admin","management","coach"],requireActiveStaff:async()=>{if(!["admin","management","coach"].includes(role))throw new HttpsError("permission-denied","Not staff");return actor}},
 "./competitionPolicy":require(path.resolve(lib,"competitions/competitionPolicy.js"))};
 const cache={};
 function load(name){if(cache[name])return cache[name]; const exports={}; vm.runInNewContext(fs.readFileSync(path.join(lib,"competitions",name+".js"),"utf8"),{exports,process:{env:{GCLOUD_PROJECT:project}},require:id=>id==="./competitionAcademy"?load("competitionAcademy"):id==="node:crypto"?require(id):modules[id]});cache[name]=exports;return exports}
 const call=(name,data,auth={uid:"fixture",token:{synthetic:claim}})=>load(name)[name]({auth,data});
 return {call,records,counters:()=>({queries,writes})};
}
for(const role of ["coach","management"]){
 test(role+" status verifies one academy and list excludes all other, shared and non-synthetic events",async()=>{
  const f=fixture(role);f.records.set("events/a",row("Own"));f.records.set("events/b",row("Other",[B]));f.records.set("events/shared",row("Shared",[A,B]));f.records.set("events/real",row("Real",[A],false));
  assert.equal((await f.call("listCompetitionEvents",{scopeAction:"status"})).scope.locationId,A);
  assert.deepEqual(Array.from((await f.call("listCompetitionEvents",{locationId:A})).events,x=>x.name),["Own"]);
  await assert.rejects(f.call("listCompetitionEvents",{locationId:B}),{code:"permission-denied"});
 });
 test(role+" can save a synthetic draft and publish only its selected academy/year/sport",async()=>{
  const f=fixture(role);const own=await f.call("upsertCompetitionEvent",{...row("Example"),eventId:undefined,locationId:A});const p="events/"+own.eventId;
  assert.equal(f.records.get(p).publicationStatus,"draft");assert.equal(f.records.get(p).synthetic,true);
  for(const [key,record] of [["other",row("Other",[B])],["year",row("Year",[A],true,Y-1)],["sport",row("Sport",[A],true,Y,"boxing")],["shared",row("Shared",[A,B])]])f.records.set("events/"+key,record);
  const result=await f.call("setCompetitionPublication",{locationId:A,seasonYear:Y,programScope:"wrestling",publicationStatus:"published"});
  assert.equal(result.updatedCount,1);assert.equal(f.records.get(p).publicationStatus,"published");
  for(const key of ["other","year","sport","shared"])assert.equal(f.records.get("events/"+key).publicationStatus,"draft");
  const repeat=await f.call("setCompetitionPublication",{locationId:A,seasonYear:Y,programScope:"wrestling",publicationStatus:"published"});assert.equal(repeat.updatedCount,0);
  await assert.rejects(f.call("setCompetitionPublication",{locationId:B,seasonYear:Y,programScope:"wrestling",publicationStatus:"published"}),{code:"permission-denied"});
 });
}
test("staging guard rejects production before any database operation",async()=>{const f=fixture("coach",[A],"sandmandashboard");await assert.rejects(f.call("listCompetitionEvents",{}),{code:"failed-precondition"});assert.equal(f.counters().queries,0)});
test("anonymous, real account, and nonstaff denied",async()=>{const f=fixture("coach",[A]);await assert.rejects(f.call("listCompetitionEvents",{},null),{code:"unauthenticated"});await assert.rejects(fixture("coach",[A],"sandman-combat-staging",false).call("listCompetitionEvents",{}),{code:"permission-denied"});await assert.rejects(fixture("parent").call("setCompetitionPublication",{}),{code:"permission-denied"})});
test("missing or ambiguous Coach academy is rejected",async()=>{for(const loc of [[],[A,B]]) await assert.rejects(fixture("coach",loc).call("listCompetitionEvents",{scopeAction:"status"}),{code:"failed-precondition"})});
test("assigned system admin selects only an authorized academy, never all academies",async()=>{const f=fixture("admin",[A,B]);const s=await f.call("listCompetitionEvents",{scopeAction:"status"});assert.equal(s.scope.locationId,null);assert.deepEqual(Array.from(s.academyOptions),[A,B]);assert.equal((await f.call("listCompetitionEvents",{scopeAction:"select-system",locationId:B})).scope.locationId,B);await assert.rejects(f.call("listCompetitionEvents",{scopeAction:"select-system",locationId:"elk-grove"}),{code:"permission-denied"});await assert.rejects(f.call("listCompetitionEvents",{}),{code:"permission-denied"})});
test("editing foreign or real events fails before mutation",async()=>{const f=fixture();f.records.set("events/foreign",row("Other",[B]));f.records.set("events/real",row("Real",[A],false));for(const id of ["foreign","real"])await assert.rejects(f.call("upsertCompetitionEvent",{...row("Edit"),eventId:id,locationId:A}),{code:"permission-denied"});assert.equal(f.counters().writes,0)});
test("bulk publication stops if a non-synthetic record is included",async()=>{const f=fixture();f.records.set("events/a",row("Own"));f.records.set("events/b",row("Real",[A],false));await assert.rejects(f.call("setCompetitionPublication",{locationId:A,seasonYear:Y,programScope:"wrestling",publicationStatus:"published"}),{code:"permission-denied"});assert.equal(f.counters().writes,0)});
