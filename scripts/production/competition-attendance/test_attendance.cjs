"use strict";
const assert=require("node:assert/strict"),Module=require("node:module"),path=require("node:path");
const dir=path.resolve(process.argv[2]);
const academy="santa-ynez-valley",eventId="synthetic-event-a",other="synthetic-event-b";
const event={eventId,eventType:"competition",visibility:"internal",status:"active",name:"Synthetic competition",startDate:"2026-12-01",seasonYear:2026,endDate:null,locationName:"Synthetic",locationIds:[academy],programScopes:["wrestling"],disciplineId:"wrestling",teamIds:[],timeZone:"America/Los_Angeles",competitionFormat:"regular"};
const athlete=(id,patch={})=>({id,fullName:"Synthetic "+id,dob:"2012-01-01",locationId:academy,disciplineIds:["wrestling"],disciplines:{wrestling:{locationId:academy}},rosterStatus:"current",...patch});
let records=new Map();
const events=new Map([[eventId,event],[other,{...event,eventId:other,locationIds:["lompoc"]}]]);
const athletes=new Map([["T_001",athlete("T_001")],["T_002",athlete("T_002")],["T_003",athlete("T_003",{dob:"2015-01-01"})],["T_004",athlete("T_004",{dob:""})],["T_005",athlete("T_005",{locationId:"lompoc"})],["T_006",athlete("T_006",{rosterStatus:"archived"})],["T_007",athlete("T_007",{disciplineIds:["boxing"],disciplines:{boxing:{locationId:academy}}})]]);
let writes=[];
function snap(map,id){return {id,exists:map.has(id),data:()=>map.get(id)}}
function get(ref){let [col,id]=ref.path.split("/");return snap(col==="events"?events:col==="athletes"?athletes:records,id);}
const ref=p=>({path:p,get:async()=>get({path:p})});
const tx={get:async r=>get(r),getAll:async(...rs)=>rs.map(get),set:(r,d)=>{assert.ok(r.path.startsWith("competitionEventAttendance/"));writes.push(r.path);records.set(r.path.split("/")[1],d);}};
const db={doc:ref,runTransaction:async f=>f(tx),collection:col=>{
  const q={where(k,_,v){q[k]=v;return q},limit(){return q},get:async()=>{const pairs=[...athletes].filter(([,a])=>a.locationId===q.locationId);return {docs:pairs.map(([id])=>snap(athletes,id)),size:pairs.length}}};assert.equal(col,"athletes");return q;
}};
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const original=Module._load;
Module._load=function(id,holder,...args){
 if(id==="firebase-admin/firestore")return {getFirestore:()=>db,FieldValue:{serverTimestamp:()=>123},Timestamp:{fromDate:x=>x}};
 if(id==="firebase-functions/v2/https")return {onCall:fn=>fn,HttpsError};
 if(id==="../services/staffAuthorization")return {requireActiveStaff:async uid=>{if(uid!=="coach")throw new HttpsError("permission-denied");return {uid,role:"coach"};},OPERATIONAL_STAFF_ROLES:["coach"]};
 if(id==="./competitionAcademy")return {requireCompetitionAcademy:async(_,__,loc)=>{if(loc!==academy)throw new HttpsError("permission-denied");return academy;},openCompetitionScope:()=>{throw Error("Unexpected scope action")}};
 if(id==="../schedules/crossTrainingPolicy")return {normalizeScheduleLocationId:x=>String(x||""),normalizeScheduleDisciplineId:x=>String(x||""),athleteScheduleDisciplineIds:x=>x.disciplineIds,athleteHomeLocationId:x=>x.locationId,classifyPracticeAthleteEligibility:()=>({eligible:false})};
 if(id==="./competitionStage1Review")return {competitionAthleteFacts:a=>({birthDate:a.dob}),reviewedCompetitionMetadata:(e,f)=>({match:f?(!f.birthDate?"review":f.birthDate.startsWith("2012")?"match":"other"):undefined})};
 return original.call(this,id,holder,...args);
};
const list=require(path.join(dir,"listCompetitionEvents/lib/competitions/listCompetitionEvents.js")).listCompetitionEvents;
const save=require(path.join(dir,"upsertCompetitionEvent/lib/competitions/upsertCompetitionEvent.js")).upsertCompetitionEvent;
const A=require(path.join(dir,"listCompetitionEvents/lib/competitions/competitionAttendance.js"));
const context=(uid="coach",id=eventId,loc=academy)=>list({auth:uid?{uid}:null,data:{scopeAction:"competition-attendance",locationId:loc,eventId:id}});
const row=(id,planned,attendance="unconfirmed")=>({athleteId:id,planned,attendance});
function request(c,rows,extra={},uid="coach"){return save({auth:uid?{uid}:null,data:{eventId,locationId:academy,competitionAttendance:{expectedRevision:c.revision,expectedEvent:c.expectedEvent,rows},...extra}});}
(async()=>{
 let n=0;const check=async(label,f)=>{await f();console.log("PASS",label);n++};
 const c=await context();
 await check("exact local roster only; unknown eligibility is marked; no athlete private fields",()=>{assert.deepEqual(c.roster.map(r=>r.athleteId),["T_001","T_002","T_004"]);assert.equal(c.roster[2].eligibility,"review");assert.ok(!JSON.stringify(c).includes("2012-01-01"));});
 await check("uninvited athletes may be independently planned; nothing inferred from invite",()=>assert.deepEqual(c.rows,[]));
 await check("unauthenticated, unrelated staff and wrong academy rejected",async()=>{for(const [uid,id,loc] of [[null,eventId,academy],["parent",eventId,academy],["coach",other,academy],["coach",eventId,"lompoc"]])await assert.rejects(()=>context(uid,id,loc));});
 await check("mixed audience and attendance writes rejected",async()=>{await assert.rejects(()=>request(c,[row("T_001",true)],{competitionPlan:{}}),e=>e.code==="invalid-argument");assert.equal(writes.length,0);});
 await check("invalid duplicate, wrong location, wrong discipline, archived, division mismatch denied",async()=>{for(const id of ["T_003","T_005","T_006","T_007","../bad"])await assert.rejects(()=>request(c,[row(id,true)]));await assert.rejects(()=>request(c,[row("T_001",true),row("T_001",false)]));assert.equal(writes.length,0);});
 await check("separate planned list persists without XP, event or athlete mutation",async()=>{const snapshot=JSON.stringify([...events])+JSON.stringify([...athletes]);await request(c,[row("T_001",true),row("T_004",true)]);assert.equal(JSON.stringify([...events])+JSON.stringify([...athletes]),snapshot);assert.deepEqual(writes,["competitionEventAttendance/"+eventId]);assert.equal((await context()).rows[0].attendance,"unconfirmed");});
 await check("stale revision rejected",async()=>{await assert.rejects(()=>request(c,[row("T_002",true)]),e=>e.code==="failed-precondition");assert.equal(writes.length,1);});
 await check("actual present does not require prior intention, and planned not equal present",async()=>{const r=await request(await context(),[row("T_002",false,"present"),row("T_001",true,"absent")]);assert.equal(r.revision,2);assert.deepEqual((await context()).rows,[row("T_001",true,"absent"),row("T_002",false,"present"),row("T_004",true)]);});
 await check("athlete removed from current roster stays stored but hidden",async()=>{athletes.set("T_004",athlete("T_004",{rosterStatus:"archived"}));const c=await context();assert.equal(c.restrictedCount,1);assert.ok(!JSON.stringify(c).includes("T_004"));await request(c,[row("T_001",true,"present")]);assert.equal(records.get(eventId).rows.length,3);});
 await check("date boundary uses event timezone and cannot submit early attendance",async()=>{assert.equal(A.canCheckIn({...event,startDate:"2026-12-29"},new Date("2026-12-29T07:59:00Z")),false);assert.equal(A.canCheckIn({...event,startDate:"2026-12-29"},new Date("2026-12-29T08:00:00Z")),true);const p=records.get(eventId);records.delete(eventId);events.set(eventId,{...event,startDate:"2099-01-01"});const future=await context();assert.equal(future.canCheckIn,false);await assert.rejects(()=>request(future,[row("T_001",true,"present")]));await request(future,[row("T_001",true)]);events.set(eventId,event);records.set(eventId,p);});
 await check("changed event fails closed",async()=>{events.set(eventId,{...event,name:"Changed"});await assert.rejects(()=>context(),e=>e.code==="failed-precondition");events.set(eventId,event);});
 console.log("PASS_ATTENDANCE",n);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{Module._load=original;});
