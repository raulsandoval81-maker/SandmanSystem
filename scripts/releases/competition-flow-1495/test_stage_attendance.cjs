"use strict";
const assert=require("node:assert/strict"),Module=require("node:module"),path=require("node:path");
const dir=path.resolve(process.argv[2]);
const academy="santa-ynez-valley",eventId="synthetic-event-a",other="synthetic-event-b";
const event={synthetic:true,eventId,eventType:"competition",visibility:"internal",status:"active",name:"Synthetic competition",startDate:"2026-12-01",seasonYear:2026,endDate:null,locationName:"Synthetic",locationIds:[academy],programScopes:["wrestling"],disciplineId:"wrestling",teamIds:[],timeZone:"America/Los_Angeles",competitionFormat:"regular"};
const athlete=(id,patch={})=>({synthetic:true,id,fullName:"Synthetic "+id,dob:"2012-01-01",locationId:academy,disciplineIds:["wrestling"],disciplines:{wrestling:{locationId:academy}},rosterStatus:"current",...patch});
let records=new Map();
const events=new Map([[eventId,event],[other,{...event,eventId:other,locationIds:["lompoc"]}]]);
const athletes=new Map([["T_001",athlete("T_001")],["T_002",athlete("T_002")],["T_003",athlete("T_003",{dob:"2015-01-01"})],["T_004",athlete("T_004",{dob:""})],["T_005",athlete("T_005",{locationId:"lompoc"})],["T_006",athlete("T_006",{rosterStatus:"archived"})],["T_007",athlete("T_007",{disciplineIds:["boxing"],disciplines:{boxing:{locationId:academy}}})]]);
let writes=[];
const assignments=new Map([["visit-T_005",{synthetic:true,athleteId:"T_005",homeLocationId:"lompoc",hostLocationId:academy,disciplineIds:["wrestling"],status:"active",approvedBy:"synthetic-manager"}]]);
const staffRecords=new Map([["coach",{synthetic:true,role:"coach",status:"active",locationId:academy}],["other-coach",{synthetic:true,role:"coach",status:"active",locationId:"lompoc"}]]);

function snap(map,id){return {id,exists:map.has(id),data:()=>map.get(id)}}
function get(ref){let [col,id]=ref.path.split("/");return snap(col==="events"?events:col==="athletes"?athletes:col==="staff"?staffRecords:records,id);}
const ref=p=>({path:p,get:async()=>get({path:p})});
const tx={get:async r=>r.path?get(r):r.get(),getAll:async(...rs)=>rs.map(get),set:(r,d)=>{assert.ok(r.path.startsWith("competitionEventAttendance/"));writes.push(r.path);records.set(r.path.split("/")[1],d);}};
const db={doc:ref,getAll:async(...refs)=>refs.map(get),runTransaction:async f=>f(tx),collection:col=>{
  const q={where(k,op,v){q.filter=[k,op,v];return q},limit(){return q},get:async()=>{const m=col==="athletes"?athletes:col==="athleteCrossTrainingAssignments"?assignments:records;
  const [k,op,v]=q.filter;
  const pairs=[...m].filter(([,a])=>op==="array-contains"?a[k]?.includes(v):a[k]===v);
  return {docs:pairs.map(([id])=>snap(m,id)),size:pairs.length}}};return q;
}};
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const original=Module._load;
Module._load=function(id,holder,...args){
 if(id==="firebase-admin/firestore")return {getFirestore:()=>db,FieldValue:{serverTimestamp:()=>123},Timestamp:{fromDate:x=>x}};
 if(id==="firebase-functions/v2/https")return {onCall:fn=>fn,HttpsError};
 if(id==="../services/staffAuthorization")return {requireActiveStaff:async uid=>{if(uid!=="coach")throw new HttpsError("permission-denied");return {uid,role:"coach",staff:{synthetic:true},scope:{locationIds:[academy]}};},OPERATIONAL_STAFF_ROLES:["coach"],COACH_STAFF_ROLES:["coach"],normalizeStaffList:(...xs)=>xs.flat().filter(Boolean),isAuthorizedStaffRecord:(s)=>s.status==="active"&&s.role==="coach",normalizeStaffRecord:s=>s,requireStaffLocation:(actor,loc)=>{if(actor.staff.locationId!==loc)throw new HttpsError("permission-denied")}};
 if(id==="./competitionAcademy")return {requireSyntheticStaging:req=>{if(req.auth?.token?.synthetic!==true)throw new HttpsError("permission-denied")},academyOptions:actor=>actor.scope.locationIds,requireCompetitionAcademy:(_,loc)=>{if(loc!==academy)throw new HttpsError("permission-denied");return academy;}};

 if(id==="./competitionStage1Review")return {competitionAthleteFacts:a=>({birthDate:a.dob}),reviewedCompetitionMetadata:(e,f)=>({match:f?(!f.birthDate?"review":f.birthDate.startsWith("2012")?"match":"other"):undefined})};
 return original.call(this,id,holder,...args);
};
const list=require(path.join(dir,"listCompetitionEvents/lib/competitions/listCompetitionEvents.js")).listCompetitionEvents;
const save=require(path.join(dir,"upsertCompetitionEvent/lib/competitions/upsertCompetitionEvent.js")).upsertCompetitionEvent;
const A=require(path.join(dir,"listCompetitionEvents/lib/competitions/competitionAttendance.js"));
const context=(uid="coach",id=eventId,loc=academy)=>list({auth:uid?{uid,token:{synthetic:true}}:null,data:{scopeAction:"competition-attendance",locationId:loc,eventId:id}});
const row=(id,planned,attendance="unconfirmed")=>({athleteId:id,planned,attendance});
function request(c,rows,extra={},uid="coach"){return save({auth:uid?{uid,token:{synthetic:true}}:null,data:{eventId,locationId:academy,competitionAttendance:{expectedRevision:c.revision,expectedEvent:c.expectedEvent,rows},...extra}});}
(async()=>{
 let n=0;const check=async(label,f)=>{await f();console.log("PASS",label);n++};
 const c=await context();
 await check("authorized local and visiting roster only; eligibility review and privacy preserved",()=>{assert.deepEqual(c.roster.map(r=>r.athleteId),["T_001","T_002","T_004","T_005"]);assert.equal(c.roster[2].eligibility,"review");assert.ok(!JSON.stringify(c).includes("2012-01-01"));});
 await check("uninvited athletes may be independently planned; nothing inferred from invite",()=>assert.deepEqual(c.rows,[]));
 await check("unauthenticated, unrelated staff and wrong academy rejected",async()=>{for(const [uid,id,loc] of [[null,eventId,academy],["parent",eventId,academy],["coach",other,academy],["coach",eventId,"lompoc"]])await assert.rejects(()=>context(uid,id,loc));});
 await check("mixed audience and attendance writes rejected",async()=>{await assert.rejects(()=>request(c,[row("T_001",true)],{competitionPlan:{}}),e=>e.code==="invalid-argument");assert.equal(writes.length,0);});
 await check("invalid duplicate, wrong location, wrong discipline, archived, division mismatch denied",async()=>{for(const id of ["T_003","T_006","T_007","../bad"])await assert.rejects(()=>request(c,[row(id,true)]));await assert.rejects(()=>request(c,[row("T_001",true),row("T_001",false)]));assert.equal(writes.length,0);});
 await check("separate planned list persists without XP, event or athlete mutation",async()=>{const snapshot=JSON.stringify([...events])+JSON.stringify([...athletes]);await request(c,[row("T_001",true),row("T_004",true)]);assert.equal(JSON.stringify([...events])+JSON.stringify([...athletes]),snapshot);assert.deepEqual(writes,["competitionEventAttendance/"+eventId]);assert.equal((await context()).rows[0].attendance,"unconfirmed");});
 await check("stale revision rejected",async()=>{await assert.rejects(()=>request(c,[row("T_002",true)]),e=>e.code==="failed-precondition");assert.equal(writes.length,1);});
 await check("actual present does not require prior intention, and planned not equal present",async()=>{const r=await request(await context(),[row("T_002",false,"present"),row("T_001",true,"absent")]);assert.equal(r.revision,2);assert.deepEqual((await context()).rows.map(({result,...r})=>r),[row("T_001",true,"absent"),row("T_002",false,"present"),row("T_004",true)]);});
 await check("athlete removed from current roster stays stored but hidden",async()=>{athletes.set("T_004",athlete("T_004",{rosterStatus:"archived"}));const c=await context();assert.equal(c.restrictedCount,1);assert.ok(!JSON.stringify(c).includes("T_004"));await request(c,[row("T_001",true,"present")]);assert.equal(records.get(eventId).rows.length,3);});
 await check("date boundary uses event timezone and cannot submit early attendance",async()=>{assert.equal(A.canCheckIn({...event,startDate:"2026-12-29"},new Date("2026-12-29T07:59:00Z")),false);assert.equal(A.canCheckIn({...event,startDate:"2026-12-29"},new Date("2026-12-29T08:00:00Z")),true);const p=records.get(eventId);records.delete(eventId);events.set(eventId,{...event,startDate:"2099-01-01"});const future=await context();assert.equal(future.canCheckIn,false);await assert.rejects(()=>request(future,[row("T_001",true,"present")]));await request(future,[row("T_001",true)]);events.set(eventId,event);records.set(eventId,p);});
 await check("changed event fails closed",async()=>{events.set(eventId,{...event,name:"Changed"});await assert.rejects(()=>context(),e=>e.code==="failed-precondition");events.set(eventId,event);});
 const P=require(path.join(dir,"listCompetitionEvents/lib/competitions/competitionParticipationPolicy.js"));
 const verify=(tx,db,r,coach,athlete,event)=>P.verifyAward(tx,db,r,coach,athlete,event,r.meta._verifiedStagingCompetitionActor===true);
 const result=(state,patch={})=>({...P.defaultResult(),state,...patch});
 const resultSave=(c,rows)=>save({auth:{uid:"coach",token:{synthetic:true}},data:{eventId,locationId:academy,competitionResults:{expectedRevision:c.revision,expectedEvent:c.expectedEvent,rows}}});
 await check("approved visitor may check in; revoked authorization fails closed",async()=>{let c=await context();assert.equal(c.roster.find(r=>r.athleteId==="T_005").visitor,true);await request(c,[row("T_005",true,"present")]);const a=assignments.get("visit-T_005");assignments.set("visit-T_005",{...a,status:"revoked"});assert.ok(!(await context()).roster.some(r=>r.athleteId==="T_005"));const revoked=await context();await assert.rejects(()=>request(revoked,[row("T_005",true,"present")]));assignments.set("visit-T_005",a);});
 await check("attendance alone cannot be awarded; wrong award status rejected in XP transaction",async()=>{const r={uid:"T_002",kind:"ARENA/WEEKEND_BATTLE",meta:{_verifiedStagingCompetitionActor:true,tournamentId:eventId,eventId,competitionLinked:true}};await assert.rejects(()=>verify(tx,db,r,"coach",athletes.get("T_002"),event),e=>e.code==="failed-precondition");});
 await check("save actual results only for checked-in athletes and correct revision",async()=>{const c=await context();await assert.rejects(()=>resultSave(c,[{athleteId:"T_004",result:result("competed")} ]));await resultSave(c,[{athleteId:"T_002",result:result("competed",{podium:true,note:"Synthetic observation"})},{athleteId:"T_005",result:result("wrestled-win")}]);await assert.rejects(()=>resultSave(c,[{athleteId:"T_002",result:result("competed")} ]));});
 await check("authorized local and approved visitor verified for XP; unrelated coach and revoked visitor denied",async()=>{const make=id=>({uid:id,kind:"ARENA/WEEKEND_BATTLE",meta:{_verifiedStagingCompetitionActor:true,tournamentId:eventId,eventId,competitionLinked:true}});assert.equal((await verify(tx,db,make("T_002"),"coach",athletes.get("T_002"),event)).visitor,false);assert.equal((await verify(tx,db,make("T_005"),"coach",athletes.get("T_005"),event)).visitor,true);await assert.rejects(()=>verify(tx,db,make("T_005"),"other-coach",athletes.get("T_005"),event));const a=assignments.get("visit-T_005");assignments.set("visit-T_005",{...a,status:"revoked"});await assert.rejects(()=>verify(tx,db,make("T_005"),"coach",athletes.get("T_005"),event));assignments.set("visit-T_005",a);});
 await check("legacy award without a linked event keeps existing route; bad linked ID fails",async()=>{const make=flag=>({uid:"T_002",kind:"ARENA/WEEKEND_BATTLE",meta:{tournamentId:"legacy-tournament",competitionLinked:flag}});assert.equal(await verify(tx,db,make(false),"coach",athletes.get("T_002"),undefined),null);await assert.rejects(()=>verify(tx,db,make(true),"coach",athletes.get("T_002"),undefined));});
 await check("podium and championship result gates; dual ready and win distinct",()=>{const r={attendance:"present",result:result("competed",{podium:true})};assert.equal(P.outcomeAllowed("ARENA/PODIUM",{},r),true);assert.equal(P.outcomeAllowed("CHAMPIONSHIP/CHAMPION",{},r),false);assert.equal(P.outcomeAllowed("ARENA/DUAL_WRESTLED_WIN",{outcome:"wrestled-win"},r),false);});
 await check("athlete tracking returns saved verified results only",async()=>{const req=await list({auth:{uid:"coach",token:{synthetic:true}},data:{scopeAction:"competition-history",locationId:academy,athleteId:"T_002"}});assert.equal(req.history.length,1);assert.equal(req.history[0].result.note,"Synthetic observation");assert.ok(!JSON.stringify(req).includes("T_005"));});
 await check("staging rejects nonsynthetic Coach token and nonsynthetic roster/event records",async()=>{
  await assert.rejects(()=>list({auth:{uid:"coach",token:{synthetic:false}},data:{scopeAction:"competition-attendance",locationId:academy,eventId}}),e=>e.code==="permission-denied");
  athletes.set("T_008",athlete("T_008",{synthetic:false}));assert.ok(!(await context()).roster.some(r=>r.athleteId==="T_008"));
  await assert.rejects(async()=>request(await context(),[row("T_008",true)]));
  events.set(eventId,{...event,synthetic:false});await assert.rejects(()=>context(),e=>e.code==="permission-denied");events.set(eventId,event);
 });
 await check("linked award rejects missing server-attested synthetic token",async()=>{await assert.rejects(()=>verify(tx,db,{uid:"T_002",kind:"ARENA/WEEKEND_BATTLE",meta:{tournamentId:eventId,eventId,competitionLinked:true}},"coach",athletes.get("T_002"),event),e=>e.code==="permission-denied");});
 console.log("PASS_STAGE_ATTENDANCE_AND_RESULTS",n);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{Module._load=original;});
