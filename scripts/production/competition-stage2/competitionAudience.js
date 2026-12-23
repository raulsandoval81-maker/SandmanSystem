"use strict";
// One canonical event, one private staff-managed audience record. Never return
// the private selected-athlete list to the member schedule.
const LEVELS = new Set(["developmental","open","advanced"]);
const AUDIENCES = new Set(["eligible","selected","elite"]);
const COLLECTION = "competitionEventAudience";
const MAX_SELECTION = 100;
const EVENT_ID = /^[a-z0-9][a-z0-9-]{2,159}$/;
const ATHLETE_ID = /^[A-Z0-9][A-Z0-9_-]{1,127}$/;
function fail(message) { throw new Error(message); }
function eventId(value) { if (typeof value !== "string" || !EVENT_ID.test(value)) fail("Invalid competition event."); return value; }
function binding(e) {
  eventId(e.eventId);
  if(e.eventType!=="competition"||e.visibility!=="internal"||!Array.isArray(e.locationIds)||e.locationIds.length!==1||
     !Array.isArray(e.programScopes)||!e.programScopes.length||typeof e.disciplineId!=="string") fail("Competition is outside an individual academy scope.");
  return {eventId:e.eventId,name:e.name,startDate:e.startDate,endDate:e.endDate??null,seasonYear:e.seasonYear,locationName:e.locationName,
    locationIds:e.locationIds,programScopes:e.programScopes,disciplineId:e.disciplineId,teamIds:e.teamIds??[],eventType:e.eventType,visibility:e.visibility};
}
function equalBinding(a,b) {
  return !!b && Object.keys(a).length===Object.keys(b).length && Object.entries(a).every(([key,value])=>JSON.stringify(value)===JSON.stringify(b[key]));
}
function normalize(input) {
  if(!input||typeof input!=="object"||Array.isArray(input)||!LEVELS.has(input.level)||!AUDIENCES.has(input.audience)||
     !Array.isArray(input.selectedAthleteIds)||input.selectedAthleteIds.length>MAX_SELECTION) fail("Invalid competition audience or level.");
  const ids=input.selectedAthleteIds;
  if(ids.some(id=>typeof id!=="string"||!ATHLETE_ID.test(id))||new Set(ids).size!==ids.length||
     (input.audience==="eligible"&&ids.length)) fail("Invalid or duplicate selected athletes.");
  return {level:input.level,audience:input.audience,selectedAthleteIds:[...ids].sort()};
}
function revisionOf(row) { return Number.isSafeInteger(row?.revision)&&row.revision>0?row.revision:null; }
function defaultPlan() {return {level:"open",audience:"eligible",selectedAthleteIds:[],revision:0,needsReview:false};}
function storedPlan(event,row) {
  if(row===undefined||row===null) return defaultPlan();
  try {
    const expected=binding(event), revision=revisionOf(row);
    if(!revision||row.eventId!==event.eventId||row.academyId!==expected.locationIds[0]||!equalBinding(expected,row.reviewedFor)) return null;
    return {...normalize(row),revision,needsReview:false};
  } catch {return null;}
}
function staffPlan(event,row) {
  const plan=storedPlan(event,row);
  if(plan) return plan;
  // Never leak old selections after an event is moved to another academy.
  return {...defaultPlan(),audience:"selected",revision:revisionOf(row),needsReview:true};
}
function memberPlan(event,row,athleteId) {
  const plan=storedPlan(event,row);
  if(!plan) return null; // malformed/stale restriction must never become public
  const selected=plan.audience!=="eligible";
  if(selected&&!plan.selectedAthleteIds.includes(athleteId)) return null;
  return {level:plan.level,audience:plan.audience,invited:selected};
}
function newPlan(event,input,actorUid,prior) {
  const reviewedFor=binding(event);
  const oldVersion=prior===undefined||prior===null?0:revisionOf(prior);
  if(oldVersion===null||!Number.isSafeInteger(input?.expectedRevision)||input.expectedRevision!==oldVersion) fail("Competition audience changed. Reopen the editor.");
  if(!equalBinding(reviewedFor,input.expectedEvent)) fail("Competition details changed. Reopen the editor.");
  return {...normalize(input),eventId:event.eventId,academyId:reviewedFor.locationIds[0],reviewedFor,revision:oldVersion+1,updatedBy:actorUid};
}
module.exports={COLLECTION,LEVELS,AUDIENCES,MAX_SELECTION,eventId,binding,normalize,storedPlan,staffPlan,memberPlan,newPlan};
