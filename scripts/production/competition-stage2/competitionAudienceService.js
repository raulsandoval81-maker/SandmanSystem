"use strict";
const {FieldValue}=require("firebase-admin/firestore");
const {HttpsError}=require("firebase-functions/v2/https");
const A=require("./competitionAudience");
const {competitionScopes,eventMatchesScopes,athleteTeams}=require("./competitionScope");
const {reviewedCompetitionMetadata,competitionAthleteFacts}=require("./competitionStage1Review");
function reject(code,msg){throw new HttpsError(code,msg);}
function clean(value){return String(value??"").trim();}
function readEvent(snap,id,academy) {
  if(!snap.exists)reject("not-found","Competition event not found.");
  const raw=snap.data();
  if(raw?.eventId!==undefined&&raw.eventId!==id)reject("failed-precondition","Stored competition identity differs.");
  const event={...raw,eventId:id};
  if(event.eventType!=="competition"||event.visibility!=="internal"||event.status!=="active"||
     !Array.isArray(event.locationIds)||event.locationIds.length!==1||event.locationIds[0]!==academy)
    reject("permission-denied","Competition is outside the selected academy or inactive.");
  return event;
}
function selectability(event,athlete,id,academy) {
  if(clean(athlete.rosterStatus||"current").toLowerCase()!=="current"||
     clean(athlete.locationId)!==academy) return null;
  // Reuse the precise live member academy/discipline/team scope, without
  // turning an out-of-academy visitor into a staff roster member.
  const scopes=competitionScopes(athlete,id,[]);
  if(!eventMatchesScopes(event,scopes,athleteTeams(athlete)))return null;
  const review=reviewedCompetitionMetadata(event,competitionAthleteFacts(athlete,[...new Set([...scopes.values()].flatMap(x=>[...x]))]));
  const eligibility=review?.match||"review";
  return {eligibility,selectable:eligibility==="match"||eligibility==="review"};
}
function candidate(event,snap,academy) {
  const athlete=snap.data(), id=snap.id;
  if(!athlete||!/^[A-Z0-9][A-Z0-9_-]{1,127}$/.test(id))return null;
  const decision=selectability(event,athlete,id,academy);if(!decision)return null;
  return {athleteId:id,displayName:clean(athlete.fullName||athlete.publicName||id).slice(0,140),...decision};
}
async function getContext(db,academy,id) {
  try{id=A.eventId(id);}catch(e){reject("invalid-argument",e.message);}
  const event=readEvent(await db.doc("events/"+id).get(),id,academy);
  // Both paths share the existing academy authorization in the entry callable.
  const [snap,list]=await Promise.all([db.doc(A.COLLECTION+"/"+id).get(),db.collection("athletes").where("locationId","==",academy).limit(501).get()]);
  if(list.size>500)reject("resource-exhausted","Roster too large for the current selection tool.");
  const roster=list.docs.map(doc=>candidate(event,doc,academy)).filter(Boolean).sort((a,b)=>a.displayName.localeCompare(b.displayName)||a.athleteId.localeCompare(b.athleteId));
  return {ok:true,eventId:id,expectedEvent:A.binding(event),plan:A.staffPlan(event,snap.exists?snap.data():undefined),roster};
}
async function savePlan(tx,db,owner,academy,request) {
  if(Object.keys(request||{}).some(key=>!["eventId","locationId","competitionPlan"].includes(key)))reject("invalid-argument","Save the audience independently of event details.");
  let id,input;
  try {id=A.eventId(request.eventId);input=A.normalize(request.competitionPlan);}
  catch(e){reject("invalid-argument",e.message);}
  const ep=db.doc("events/"+id), ref=db.doc(A.COLLECTION+"/"+id);
  const event=readEvent(await tx.get(ep),id,academy);
  const existing=await tx.get(ref);
  let plan;
  try{plan=A.newPlan(event,request.competitionPlan,owner.uid,existing.exists?existing.data():undefined);}
  catch(e){reject("failed-precondition",e.message);}
  if(plan.selectedAthleteIds.length) {
    // Read all before the transaction writes. Every selected athlete must
    // still be on the authorized local roster and not definitively ineligible.
    const selected=await tx.getAll(...plan.selectedAthleteIds.map(a=>db.doc("athletes/"+a)));
    if(selected.length!==input.selectedAthleteIds.length)reject("failed-precondition","Athlete selection changed.");
    for(const doc of selected){
      if(!doc.exists||!candidate(event,doc,academy)?.selectable)reject("permission-denied","One or more selected athletes are outside the roster or event eligibility.");
    }
  }
  tx.set(ref,{...plan,updatedAt:FieldValue.serverTimestamp()},{merge:false});
  return {ok:true,eventId:id,level:plan.level,audience:plan.audience,revision:plan.revision,selectedCount:plan.selectedAthleteIds.length};
}
async function planRows(db,events) {
  const ids=[...new Set(events.map(e=>e.eventId).filter(id=>typeof id==="string"&&/^[a-z0-9][a-z0-9-]{2,159}$/.test(id)))];
  const rows=new Map();
  for(let i=0;i<ids.length;i+=150){
    const docs=await db.getAll(...ids.slice(i,i+150).map(id=>db.doc(A.COLLECTION+"/"+id)));
    for(const doc of docs)if(doc.exists)rows.set(doc.id,doc.data());
  }
  return rows;
}
async function staffEvents(db,events) {
  const plans=await planRows(db,events);
  return events.map(event=>{
    const raw=plans.get(event.eventId);
    if(!raw)return event; // Existing records remain unchanged, no artificial default badge.
    const {level,audience,selectedAthleteIds,needsReview}=A.staffPlan(event,raw);
    return {...event,stage2CompetitionPlan:{level,audience,selectedCount:selectedAthleteIds.length,needsReview}};
  });
}
async function memberEvents(db,events,athleteId) {
  const plans=await planRows(db,events);
  return events.flatMap(event=>{
    const raw=plans.get(event.eventId);
    const {stage2CompetitionPlan:_untrusted,...publicEvent}=event;
    if(!raw)return [publicEvent];
    const plan=A.memberPlan(event,raw,athleteId);
    if(!plan || (plan.invited && ["other","spectator","planning"].includes(event.stage1CompetitionReview?.match)))return [];
    return [{...publicEvent,stage2CompetitionPlan:plan}];
  });
}
module.exports={getContext,savePlan,staffEvents,memberEvents,selectability};
