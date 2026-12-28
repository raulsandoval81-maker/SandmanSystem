"use strict";
// Shared event/result contract. This file is installed only in the four exact
// approved Function archives. It never changes the award tables or receipt key.
const {HttpsError}=require("firebase-functions/v2/https");
const cross=require("../schedules/crossTrainingPolicy");
const staff=require("../services/staffAuthorization");
const COL="competitionEventAttendance";
const EVENT=/^[a-z0-9][a-z0-9-]{2,159}$/;
const RESULT_STATES=["unverified","did-not-compete","competed","wrestled-win","ready","forfeit"];
function fail(code,msg){throw new HttpsError(code,msg);}
function bind(e){return {eventId:e.eventId,name:e.name,startDate:e.startDate,endDate:e.endDate??null,seasonYear:e.seasonYear,locationName:e.locationName,locationIds:e.locationIds,programScopes:e.programScopes,disciplineId:e.disciplineId,teamIds:e.teamIds??[],eventType:e.eventType,visibility:e.visibility,timeZone:e.timeZone||"America/Los_Angeles",format:e.competitionFormat||"regular"};}
function same(a,b){return !!b&&Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([k,v])=>JSON.stringify(v)===JSON.stringify(b[k]));}
function scope(e,athlete,id,academy,assignments,now=new Date()){
  if(!e||e.locationIds?.length!==1||e.locationIds[0]!==academy||e.eventType!=="competition"||e.visibility!=="internal"||!["active","completed"].includes(e.status))return false;
  const discipline=cross.normalizeScheduleDisciplineId(e.disciplineId);
  if(!cross.athleteScheduleDisciplineIds(athlete).includes(discipline)||!e.programScopes?.map(cross.normalizeScheduleDisciplineId).includes(discipline))return false;
  const teams=staff.normalizeStaffList(athlete.teamIds,athlete.teams,athlete.teamId);
  if(e.teamIds?.length&&!e.teamIds.some(x=>teams.includes(x)))return false;
  return cross.classifyPracticeAthleteEligibility({athleteId:id,athlete,hostLocationId:academy,disciplineId:discipline,assignments,now}).eligible;
}
function defaultResult(){return {state:"unverified",podium:false,champion:false,secondDivision:false,division:"",mat:"",note:""};}
function validResult(r){
  const keys=Object.keys(defaultResult());
  return r&&typeof r==="object"&&!Array.isArray(r)&&Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k))&&RESULT_STATES.includes(r.state)&&[r.podium,r.champion,r.secondDivision].every(x=>typeof x==="boolean")&&
    typeof r.division==="string"&&r.division.length<=80&&typeof r.mat==="string"&&r.mat.length<=40&&typeof r.note==="string"&&r.note.length<=500&&
    (!r.champion||r.podium)&&(![r.podium,r.champion,r.secondDivision].some(Boolean)||["competed","wrestled-win"].includes(r.state));
}
function linkedMarker(payload){
  const k=String(payload?.kind||"").trim().toUpperCase();
  return payload?.meta?.competitionLinked===true&&(k.startsWith("ARENA/")||k.startsWith("CHAMPIONSHIP/")||k==="PRESTIGE");
}
function outcomeAllowed(kind,meta,r){
  const result=r?.result;
  if(r?.attendance!=="present"||!validResult(result)||["unverified","did-not-compete"].includes(result.state))return false;
  const competed=["competed","wrestled-win"].includes(result.state);
  if(kind==="ARENA/DUAL_READY")return meta.outcome==="forfeit"?result.state==="forfeit":meta.outcome==="ready"&&["ready","competed","wrestled-win"].includes(result.state);
  if(kind==="ARENA/DUAL_WRESTLED_WIN")return result.state==="wrestled-win"&&meta.outcome==="wrestled-win";
  if(kind==="ARENA/LEAGUE_WRESTLED")return competed&&meta.outcome==="wrestled";
  if(kind==="ARENA/PODIUM"||kind==="CHAMPIONSHIP/PLACE")return competed&&result.podium;
  if(kind==="ARENA/SECOND_DIVISION")return competed&&result.secondDivision;
  if(kind==="CHAMPIONSHIP/CHAMPION")return competed&&result.champion;
  if(kind==="ARENA/SPORTSMANSHIP")return true;
  if(kind==="ARENA/FORFEIT_WIN")return result.state==="forfeit";
  if(kind==="ARENA/NO_OPP_DAY")return result.state==="ready";
  return competed;
}
async function verifyAward(tx,db,request,coachUid,athlete,event){
  const id=request.meta.tournamentId;
  delete request.meta.competitionAttendanceRevision;
  if(request.meta.competitionLinked===true&&request.meta.eventId!==id)fail("invalid-argument","Linked event identities must agree.");
  if(typeof id!=="string"||!EVENT.test(id)){
    if(request.meta.competitionLinked===true)fail("invalid-argument","Linked competition identity required.");
    return null; // Existing noncanonical manual award identity is unchanged.
  }
  const snapshot=await tx.get(db.doc(COL+"/"+id));
  if(!snapshot.exists){
    if(request.meta.competitionLinked===true)fail("failed-precondition","Save competition attendance and results first.");
    return null;
  }
  const rec=snapshot.data(), academy=rec.academyId;
  if(request.meta.eventId&&request.meta.eventId!==id||rec.eventId!==id||!event||event.eventId&&event.eventId!==id||!same(bind({...event,eventId:id}),rec.boundEvent)||!Number.isSafeInteger(rec.revision)||!Array.isArray(rec.rows))
    fail("failed-precondition","Competition attendance identity changed; reopen the event.");
  const matches=rec.rows.filter(r=>r.athleteId===request.uid);
  if(matches.length!==1||!outcomeAllowed(request.kind,request.meta,matches[0]))fail("failed-precondition","Verified competition participation or result required.");
  const s=await tx.get(db.doc("staff/"+coachUid)), raw=s.data()||{};
  if(!s.exists||!staff.isAuthorizedStaffRecord(raw,staff.COACH_STAFF_ROLES))fail("permission-denied","Active Coach access required.");
  const normalized=staff.normalizeStaffRecord(raw);
  staff.requireStaffLocation({uid:coachUid,role:normalized.role,staff:normalized},academy);
  const assigned=await tx.get(db.collection("athleteCrossTrainingAssignments").where("athleteId","==",request.uid));
  if(!scope(event,athlete,request.uid,academy,assigned.docs.map(d=>({id:d.id,...d.data()}))))fail("permission-denied","Competition athlete or visitor no longer authorized.");
  request.meta.competitionAttendanceRevision=rec.revision;
  request.meta.competitionLinked=true;
  return {academy,visitor:cross.athleteHomeLocationId(athlete)!==academy};
}
module.exports={COL,RESULT_STATES,defaultResult,validResult,scope,bind,same,linkedMarker,outcomeAllowed,verifyAward};
