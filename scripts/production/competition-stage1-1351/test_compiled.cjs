/* Tests exact reviewed production overlays with mocked Firestore and auth, no network. */
const assert=require("node:assert/strict"), path=require("node:path"), Module=require("node:module");
const root=path.resolve(process.argv[2]), target=process.argv[3];
const dir=path.join(root,"lib/competitions"), academy="santa-ynez-valley";
const event={eventId:"synthetic-stage1-test",name:"Test",startDate:"2027-01-02",endDate:"2027-01-02",seasonYear:2027,locationName:"Test venue",locationIds:[academy],programScopes:["wrestling"],teamIds:[],disciplineId:"wrestling",eventType:"competition",visibility:"internal",publicationStatus:"published",status:"active",timePrecision:"date",competitionFormat:"regular"};
const rawReview={organization:"CVYWA",groups:["14U"],note:"Confirm organizer entry.",rules:{status:"verified",disciplineId:"wrestling",divisions:[{name:"14U",birthYears:[2012]}]}};
const normal=require(path.join(dir,"competitionStage1Review.js"));
const reviewed={...event,competitionReview:normal.normalizeCompetitionReview(rawReview,event)};
const athlete={authUid:"athlete",parentUid:"parent",dob:"2012-04-19",locationId:academy,disciplineIds:["wrestling"],disciplines:{wrestling:{locationId:academy}}};
let record=reviewed, writes=[], calledScope=[];
const docs=[reviewed,{...reviewed,eventId:"draft",publicationStatus:"draft"},{...reviewed,eventId:"foreign",locationIds:["lompoc"]},{...reviewed,eventId:"wrong-team",teamIds:["elsewhere"]}];
const snapshots=docs.map(e=>({id:e.eventId,data:()=>e}));
function HttpsError(code,message){this.code=code;this.message=message}
const tx={get:async()=>({exists:true,data:()=>record}),set:(...args)=>writes.push(["set",...args]),update:(...args)=>writes.push(["update",...args])};
const db={doc:id=>({id,get:async()=>({exists:true,data:()=>athlete})}),collection:n=>({where:()=>({where:()=>({get:async()=>({docs:[]})}),get:async()=>({docs:n==="events"?snapshots:[]})})}),runTransaction:fn=>fn(tx)};
const original=Module._load;
Module._load=function(id,holder,...args){
  if(id==="firebase-admin/firestore")return {getFirestore:()=>db,Timestamp:{fromDate:v=>v},FieldValue:{serverTimestamp:()=>"now"}};
  if(id==="firebase-functions/v2/https")return {onCall:fn=>fn,HttpsError};
  if(id==="../services/staffAuthorization")return {requireActiveStaff:async uid=>{if(uid!=="staff")throw new HttpsError("permission-denied");return {uid,role:"coach",staff:{}}},OPERATIONAL_STAFF_ROLES:["coach","management","admin"]};
  if(id==="./competitionAcademy")return {openCompetitionScope:async(actor,auth,data)=>{calledScope.push("open");return {ok:true,scope:{locationId:academy}}},requireCompetitionAcademy:async(actor,auth,location,transaction)=>{calledScope.push(transaction===tx?"transaction":"read");if(location!==academy)throw new HttpsError("permission-denied");return academy},isAcademyCompetition:(ids,a)=>JSON.stringify(ids)===JSON.stringify([a])};
  if(id==="../services/guardianRelationship")return {canReadAsGuardian:async(db,uid)=>uid==="parent"};
  if(id==="../schedules/crossTrainingPolicy")return {normalizeScheduleLocationId:x=>x,normalizeScheduleDisciplineId:x=>x,athleteScheduleDisciplineIds:x=>x.disciplineIds,athleteHomeLocationId:x=>x.locationId,classifyPracticeAthleteEligibility:()=>({eligible:false})};
  return original.call(this,id,holder,...args);
};
(async()=>{
 const call=require(path.join(dir,target+".js"))[target];
 await assert.rejects(()=>call({data:{}}),e=>e.code==="unauthenticated");
 if(target==="listCompetitionEvents"){
   await assert.rejects(()=>call({auth:{uid:"parent"},data:{locationId:academy}}),e=>e.code==="permission-denied");
   const scope=await call({auth:{uid:"staff"},data:{scopeAction:"status"}});assert.equal(scope.scope.locationId,academy);
   const r=await call({auth:{uid:"staff"},data:{locationId:academy,disciplineId:"wrestling"}});
   assert.equal(r.events.find(e=>e.eventId===event.eventId).stage1CompetitionReview.organization,"CVYWA");
   assert.ok(!r.events.find(e=>e.eventId==="foreign"));
 } else if(target==="listMyCompetitionEvents"){
   await assert.rejects(()=>call({auth:{uid:"foreign"},data:{athleteId:"X"}}),e=>e.code==="permission-denied");
   for(const uid of ["parent","athlete"]){
     let r=await call({auth:{uid},data:{athleteId:"X"}});
     assert.deepEqual(r.events.map(e=>e.eventId),[event.eventId]);
     assert.equal(r.events[0].stage1CompetitionReview.match,"match");
     assert.ok(!JSON.stringify(r).includes(athlete.dob));
   }
 } else if(target==="upsertCompetitionEvent"){
   const callSave=data=>call({auth:{uid:"staff"},data:{...event,locationId:academy,...data}});
   await assert.rejects(()=>callSave({competitionReview:rawReview,locationId:"lompoc"}),e=>e.code==="permission-denied");
   await assert.rejects(()=>callSave({competitionReview:rawReview,name:"changed"}),e=>e.code==="failed-precondition");
   assert.equal(writes.length,0);
   let result=await callSave({competitionReview:rawReview});
   assert.equal(result.publicationStatus,"published");
   assert.equal(calledScope.at(-1),"transaction");
   assert.equal(writes.length,1);assert.equal(writes[0][0],"update");
   assert.deepEqual(Object.keys(writes[0][2]),["competitionReview"]);
   writes=[]; await callSave({});
   assert.equal(writes[0][0],"set");assert.ok(!("competitionReview" in writes[0][2]));
   assert.equal(writes[0][2].publicationStatus,"published");
 } else throw Error("Wrong test target");
 console.log("PASS exact production overlay",target);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{Module._load=original});
