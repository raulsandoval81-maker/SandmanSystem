"use strict";
// Private event-day roster. Invitations and awards remain separate authorities.
const {FieldValue}=require("firebase-admin/firestore");
const {HttpsError}=require("firebase-functions/v2/https");
const A=require("./competitionAudience");
const {selectability}=require("./competitionAudienceService");
const COL="competitionEventAttendance", MAX=100;
const ID=/^[A-Z0-9][A-Z0-9_-]{1,127}$/;
const STATES=new Set(["unconfirmed","present","absent"]);
function fail(code,message){throw new HttpsError(code,message);}
function keysOnly(value,keys){return value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k));}
function idOf(id){try{return A.eventId(id);}catch{fail("invalid-argument","Invalid competition event.");}}
function bind(event){try{return {...A.binding(event),timeZone:event.timeZone||"America/Los_Angeles",format:event.competitionFormat||"regular"};}catch{fail("failed-precondition","Invalid competition event binding.");}}
function same(a,b){return !!b&&Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([k,v])=>JSON.stringify(v)===JSON.stringify(b[k]));}
function eventFrom(snap,id,academy){
  if(!snap.exists)fail("not-found","Competition not found.");
  const raw=snap.data();
  if((raw.eventId!==undefined&&raw.eventId!==id)||raw.eventType!=="competition"||raw.visibility!=="internal"||raw.status!=="active"||!Array.isArray(raw.locationIds)||raw.locationIds.length!==1||raw.locationIds[0]!==academy)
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
function candidate(event,doc,academy){
  if(!doc.exists||!ID.test(doc.id))return null;
  const a=doc.data(), decision=selectability(event,a,doc.id,academy);
  if(!decision?.selectable)return null;
  return {athleteId:doc.id,displayName:String(a.fullName||a.publicName||doc.id).slice(0,140),eligibility:decision.eligibility};
}
function rowValid(r){
  return keysOnly(r,["athleteId","planned","attendance"])&&typeof r.athleteId==="string"&&ID.test(r.athleteId)&&typeof r.planned==="boolean"&&STATES.has(r.attendance);
}
function validateRows(rows){
  return Array.isArray(rows)&&rows.length<=MAX&&rows.every(rowValid)&&new Set(rows.map(x=>x.athleteId)).size===rows.length;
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
  const id=idOf(request.eventId), event=eventFrom(await db.doc("events/"+id).get(),id,academy);
  const [stored,list]=await Promise.all([db.doc(COL+"/"+id).get(),db.collection("athletes").where("locationId","==",academy).limit(501).get()]);
  if(list.size>500)fail("resource-exhausted","Roster too large for this tool.");
  const roster=list.docs.map(d=>candidate(event,d,academy)).filter(Boolean).sort((a,b)=>a.displayName.localeCompare(b.displayName)||a.athleteId.localeCompare(b.athleteId));
  const p=prior(event,stored,academy), allowed=new Set(roster.map(x=>x.athleteId));
  const rows=p.rows.filter(x=>allowed.has(x.athleteId));
  // Previously recorded athletes no longer in this roster are only counted, never disclosed.
  return {ok:true,eventId:id,expectedEvent:bind(event),revision:p.revision,canCheckIn:canCheckIn(event),roster,rows,restrictedCount:p.rows.length-rows.length};
}
async function saveAttendance(tx,db,owner,academy,request){
  if(!keysOnly(request,["eventId","locationId","competitionAttendance"]))fail("invalid-argument","Save attendance separately from invitations or event changes.");
  const id=idOf(request.eventId), input=request.competitionAttendance;
  if(!keysOnly(input,["expectedRevision","expectedEvent","rows"])||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||!validateRows(input.rows)||input.rows.length===0)
    fail("invalid-argument","Invalid or duplicate competition attendance rows.");
  const ref=db.doc(COL+"/"+id), event=eventFrom(await tx.get(db.doc("events/"+id)),id,academy);
  const p=prior(event,await tx.get(ref),academy);
  if(input.expectedRevision!==p.revision||!same(bind(event),input.expectedEvent))fail("failed-precondition","Competition or attendance changed. Reopen the roster.");
  const docs=await tx.getAll(...input.rows.map(x=>db.doc("athletes/"+x.athleteId)));
  if(docs.length!==input.rows.length||docs.some(d=>!candidate(event,d,academy)))fail("permission-denied","One or more athletes are outside your current competition roster.");
  const map=new Map(p.rows.map(r=>[r.athleteId,r]));
  for(const row of input.rows){
    const old=map.get(row.athleteId);
    if(row.attendance!== (old?.attendance||"unconfirmed") && !canCheckIn(event))fail("failed-precondition","Actual attendance can only be recorded on or after the event date.");
    if(!row.planned&&row.attendance==="unconfirmed")map.delete(row.athleteId);
    else map.set(row.athleteId,{athleteId:row.athleteId,planned:row.planned,attendance:row.attendance});
  }
  const rows=[...map.values()].sort((a,b)=>a.athleteId.localeCompare(b.athleteId));
  if(rows.length>MAX)fail("resource-exhausted","Attendance record exceeds the supported roster limit.");
  tx.set(ref,{eventId:id,academyId:academy,boundEvent:bind(event),rows,revision:p.revision+1,updatedBy:owner.uid,updatedAt:FieldValue.serverTimestamp()},{merge:false});
  return {ok:true,eventId:id,revision:p.revision+1};
}
module.exports={getContext,saveAttendance,canCheckIn,COL};
