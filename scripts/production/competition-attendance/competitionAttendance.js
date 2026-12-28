"use strict";
// Private event-day roster. Invitations and awards remain separate authorities.
const {FieldValue}=require("firebase-admin/firestore");
const {HttpsError}=require("firebase-functions/v2/https");
const A=require("./competitionAudience");
const {selectability}=require("./competitionAudienceService");
const C=require("./competitionParticipationPolicy");
const cross=require("../schedules/crossTrainingPolicy");
const {competitionScopes,eventMatchesScopes,athleteTeams}=require("./competitionScope");
const {reviewedCompetitionMetadata,competitionAthleteFacts}=require("./competitionStage1Review");
const COL="competitionEventAttendance", MAX=100;
const ID=/^[A-Z0-9][A-Z0-9_-]{1,127}$/;
const STATES=new Set(["unconfirmed","present","absent"]);
function fail(code,message){throw new HttpsError(code,message);}
function keysOnly(value,keys){return value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k));}
function idOf(id){try{return A.eventId(id);}catch{fail("invalid-argument","Invalid competition event.");}}
function bind(event){try{A.binding(event);return C.bind(event);}catch{fail("failed-precondition","Invalid competition event binding.");}}
function same(a,b){return !!b&&Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([k,v])=>JSON.stringify(v)===JSON.stringify(b[k]));}
function eventFrom(snap,id,academy,readOnly=false){
  if(!snap.exists)fail("not-found","Competition not found.");
  const raw=snap.data();
  if((raw.eventId!==undefined&&raw.eventId!==id)||raw.eventType!=="competition"||raw.visibility!=="internal"||!(raw.status==="active"||(readOnly&&raw.status==="completed"))||!Array.isArray(raw.locationIds)||raw.locationIds.length!==1||raw.locationIds[0]!==academy)
    fail("permission-denied","Competition is inactive or outside your selected academy.");
  return {...raw,eventId:id};
}
function canCheckIn(event,now=new Date()){
  try{
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:event.timeZone||"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
    const pieces=Object.fromEntries(parts.map(x=>[x.type,x.value]));
    return /^\d{4}-\d{2}-\d{2}$/.test(event.startDate)&&`${pieces.year}-${pieces.month}-${pieces.day}`>=event.startDate;
  }catch{return false;}
}
function candidate(event,doc,academy,assignments=[]){
  if(!doc.exists||!ID.test(doc.id))return null;
  const a=doc.data();
  if(!C.scope(event,a,doc.id,academy,assignments))return null;
  let decision=selectability(event,a,doc.id,academy);
  if(!decision?.selectable){
    if(String(a.locationId||"")===academy)return null;
    const scopes=competitionScopes(a,doc.id,assignments);
    if(!eventMatchesScopes(event,scopes,athleteTeams(a)))return null;
    const review=reviewedCompetitionMetadata(event,competitionAthleteFacts(a,[...new Set([...scopes.values()].flatMap(x=>[...x]))]));
    const eligibility=review?.match||"review";
    if(!["match","review"].includes(eligibility))return null;
    decision={eligibility};
  }
  return {athleteId:doc.id,displayName:String(a.fullName||a.publicName||doc.id).slice(0,140),eligibility:decision.eligibility,visitor:String(a.locationId||"")!==academy,trackBase:String(a.trackBase||a.trackCode||"")};
}
function rowValid(r){
  return keysOnly(r,["athleteId","planned","attendance","result"])&&typeof r.athleteId==="string"&&ID.test(r.athleteId)&&typeof r.planned==="boolean"&&STATES.has(r.attendance)&&(!r.result||C.validResult(r.result));
}
function validateRows(rows){
  return Array.isArray(rows)&&rows.length<=MAX&&rows.every(rowValid)&&new Set(rows.map(x=>x.athleteId)).size===rows.length;
}
async function assignmentMap(db,academy,athleteIds=null,tx=null){
  const query=(id)=>db.collection("athleteCrossTrainingAssignments").where("athleteId","==",id);
  const map=new Map();
  const docs=athleteIds?(await Promise.all(athleteIds.map(id=>tx.get(query(id))))).flatMap(s=>s.docs):
    (await db.collection("athleteCrossTrainingAssignments").where("hostLocationId","==",academy).limit(501).get()).docs;
  if(docs.length>500)fail("resource-exhausted","Visitor assignment list too large.");
  for(const doc of docs){const a={id:doc.id,...doc.data()};const id=String(a.athleteId||a.athleteUid||"");if(ID.test(id))map.set(id,[...(map.get(id)||[]),a]);}
  return map;
}
function prior(event,snap,academy){
  if(!snap.exists)return {revision:0,rows:[]};
  const r=snap.data();
  if(r.eventId!==event.eventId||r.academyId!==academy||!same(bind(event),r.boundEvent)||!Number.isSafeInteger(r.revision)||r.revision<1||!validateRows(r.rows))
    fail("failed-precondition","Stored attendance requires review because the event or record changed.");
  return r;
}
async function getContext(db,academy,request){
  if(!keysOnly(request,["scopeAction","locationId","eventId"]))fail("invalid-argument","Invalid attendance lookup.");
  const id=idOf(request.eventId), event=eventFrom(await db.doc("events/"+id).get(),id,academy,true);
  const [stored,list,assignments]=await Promise.all([db.doc(COL+"/"+id).get(),db.collection("athletes").where("locationId","==",academy).limit(501).get(),assignmentMap(db,academy)]);
  if(list.size>500)fail("resource-exhausted","Roster too large for this tool.");
  const local=new Map(list.docs.map(d=>[d.id,d]));
  const visitors=[...assignments.keys()].filter(id=>!local.has(id));
  for(const d of visitors.length?await db.getAll(...visitors.map(id=>db.doc("athletes/"+id))):[])if(d.exists)local.set(d.id,d);
  const roster=[...local.values()].map(d=>candidate(event,d,academy,assignments.get(d.id)||[])).filter(Boolean).sort((a,b)=>a.displayName.localeCompare(b.displayName)||a.athleteId.localeCompare(b.athleteId));
  const p=prior(event,stored,academy), allowed=new Set(roster.map(x=>x.athleteId));
  const rows=p.rows.filter(x=>allowed.has(x.athleteId));
  // Previously recorded athletes no longer in this roster are only counted, never disclosed.
  return {ok:true,eventId:id,expectedEvent:bind(event),revision:p.revision,canCheckIn:event.status==="active"&&canCheckIn(event),readOnly:event.status!=="active",roster,rows,restrictedCount:p.rows.length-rows.length};
}
async function saveAttendance(tx,db,owner,academy,request){
  if(!keysOnly(request,["eventId","locationId","competitionAttendance"]))fail("invalid-argument","Save attendance separately from invitations or event changes.");
  const id=idOf(request.eventId), input=request.competitionAttendance;
  if(!keysOnly(input,["expectedRevision","expectedEvent","rows"])||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||!validateRows(input.rows)||input.rows.some(r=>Object.hasOwn(r,"result"))||input.rows.length===0)
    fail("invalid-argument","Invalid or duplicate competition attendance rows.");
  const ref=db.doc(COL+"/"+id), event=eventFrom(await tx.get(db.doc("events/"+id)),id,academy);
  const p=prior(event,await tx.get(ref),academy);
  if(input.expectedRevision!==p.revision||!same(bind(event),input.expectedEvent))fail("failed-precondition","Competition or attendance changed. Reopen the roster.");
  const docs=await tx.getAll(...input.rows.map(x=>db.doc("athletes/"+x.athleteId)));
  const assignments=await assignmentMap(db,academy,input.rows.map(x=>x.athleteId),tx);
  if(docs.length!==input.rows.length||docs.some(d=>!candidate(event,d,academy,assignments.get(d.id)||[])))fail("permission-denied","One or more athletes are outside your current competition roster.");
  const map=new Map(p.rows.map(r=>[r.athleteId,r]));
  for(const row of input.rows){
    const old=map.get(row.athleteId);
    if(row.attendance!== (old?.attendance||"unconfirmed") && !canCheckIn(event))fail("failed-precondition","Actual attendance can only be recorded on or after the event date.");
    if(old?.result&&old.result.state!=="unverified"&&row.attendance!=="present")fail("failed-precondition","Clear or correct the verified result before changing attendance.");
    if(!row.planned&&row.attendance==="unconfirmed")map.delete(row.athleteId);
    else map.set(row.athleteId,{athleteId:row.athleteId,planned:row.planned,attendance:row.attendance,result:old?.result||C.defaultResult()});
  }
  const rows=[...map.values()].sort((a,b)=>a.athleteId.localeCompare(b.athleteId));
  if(rows.length>MAX)fail("resource-exhausted","Attendance record exceeds the supported roster limit.");
  tx.set(ref,{eventId:id,academyId:academy,boundEvent:bind(event),athleteIds:rows.map(r=>r.athleteId),rows,revision:p.revision+1,updatedBy:owner.uid,updatedAt:FieldValue.serverTimestamp()},{merge:false});
  return {ok:true,eventId:id,revision:p.revision+1};
}
async function saveResults(tx,db,owner,academy,request){
  if(!keysOnly(request,["eventId","locationId","competitionResults"]))fail("invalid-argument","Save results separately.");
  const id=idOf(request.eventId), input=request.competitionResults;
  if(!keysOnly(input,["expectedRevision","expectedEvent","rows"])||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>MAX||
     input.rows.some(r=>!keysOnly(r,["athleteId","result"])||!ID.test(r.athleteId)||!C.validResult(r.result))||new Set(input.rows.map(r=>r.athleteId)).size!==input.rows.length)
    fail("invalid-argument","Invalid competition results.");
  const ref=db.doc(COL+"/"+id),event=eventFrom(await tx.get(db.doc("events/"+id)),id,academy);
  const p=prior(event,await tx.get(ref),academy);
  if(!canCheckIn(event)||p.revision!==input.expectedRevision||!same(bind(event),input.expectedEvent))fail("failed-precondition","Attendance or event changed. Reopen the event log.");
  const docs=await tx.getAll(...input.rows.map(r=>db.doc("athletes/"+r.athleteId)));
  const assignments=await assignmentMap(db,academy,input.rows.map(r=>r.athleteId),tx);
  if(docs.length!==input.rows.length||docs.some(d=>!candidate(event,d,academy,assignments.get(d.id)||[])))fail("permission-denied","One or more athletes no longer authorized.");
  const map=new Map(p.rows.map(r=>[r.athleteId,r]));
  for(const r of input.rows){
    const before=map.get(r.athleteId);
    if(before?.attendance!=="present")fail("failed-precondition","Confirm attendance before entering a result.");
    const format=event.competitionFormat||"regular";
    if(format!=="dual-meet"&&["ready","forfeit"].includes(r.result.state))fail("invalid-argument","Readiness and forfeit outcomes require a dual meet.");
    map.set(r.athleteId,{...before,result:r.result});
  }
  tx.set(ref,{eventId:id,academyId:academy,boundEvent:bind(event),athleteIds:[...map.keys()],rows:[...map.values()],revision:p.revision+1,updatedBy:owner.uid,updatedAt:FieldValue.serverTimestamp()},{merge:false});
  return {ok:true,eventId:id,revision:p.revision+1};
}
async function getHistory(db,academy,request){
  if(!keysOnly(request,["scopeAction","locationId","athleteId"])||typeof request.athleteId!=="string"||!ID.test(request.athleteId))fail("invalid-argument","Invalid athlete history lookup.");
  const id=request.athleteId, athlete=await db.doc("athletes/"+id).get();
  if(!athlete.exists)fail("not-found","Athlete unavailable.");
  const assignments=await assignmentMap(db,academy,[id],{get:q=>q.get()});
  const a=athlete.data();
  // Fail closed for an unrelated athlete before querying event evidence.
  if(a.rosterStatus&&String(a.rosterStatus).toLowerCase()!=="current"||cross.athleteHomeLocationId(a)!==academy&&!cross.athleteScheduleDisciplineIds(a).some(disciplineId=>cross.classifyPracticeAthleteEligibility({athleteId:id,athlete:a,hostLocationId:academy,disciplineId,assignments:assignments.get(id)||[]}).eligible))fail("permission-denied","Athlete unavailable in selected academy.");
  const list=await db.collection(COL).where("athleteIds","array-contains",id).limit(501).get();
  if(list.size>500)fail("resource-exhausted","History exceeds current query limit.");
  const history=[];
  const rows=list.docs.filter(d=>d.data().academyId===academy&&d.data().eventId===d.id);
  if(!rows.length)return {ok:true,athleteId:id,history:[]};
  const events=await db.getAll(...rows.map(d=>db.doc("events/"+idOf(d.id))));
  for(let i=0;i<rows.length;i++){
    try{
      const event=eventFrom(events[i],rows[i].id,academy,true),p=prior(event,rows[i],academy);
      if(!candidate(event,athlete,academy,assignments.get(id)||[]))continue;
      const row=p.rows.find(r=>r.athleteId===id);
      if(row?.attendance==="present"&&row.result&&row.result.state!=="unverified")history.push({eventId:event.eventId,name:event.name,startDate:event.startDate,discipline:event.disciplineId,result:row.result});
    }catch(e){if(!["permission-denied","not-found","failed-precondition"].includes(e.code))throw e;}
  }
  return {ok:true,athleteId:id,history:history.sort((a,b)=>String(b.startDate).localeCompare(String(a.startDate)))};
}
module.exports={getContext,saveAttendance,saveResults,getHistory,canCheckIn,COL};
