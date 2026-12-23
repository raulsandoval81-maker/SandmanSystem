/* Offline production-entry and privacy tests using synthetic documents only. */
const assert=require("node:assert/strict"),Module=require("node:module"),path=require("node:path");
const dir=path.resolve(process.argv[2],"lib/competitions");
const A=require(path.join(dir,"competitionAudience.js"));
const academy="santa-ynez-valley";
const E="academy-"+"a".repeat(64),F="academy-"+"b".repeat(64);
const event={eventId:E,eventType:"competition",visibility:"internal",status:"active",publicationStatus:"published",name:"Synthetic Invitational",startDate:"2099-01-01",endDate:null,seasonYear:2099,locationName:"Test",disciplineId:"wrestling",locationIds:[academy],programScopes:["wrestling"],teamIds:[],competitionFormat:"regular"};
const events=new Map([[E,event],[F,{...event,eventId:F,name:"Foreign",locationIds:["lompoc"]}]]);
const athlete=(id,patch={})=>({id,authUid:"auth-"+id,parentUid:"parent-"+id,fullName:"Synthetic "+id,dob:"2012-01-01",locationId:academy,disciplineIds:["wrestling"],disciplines:{wrestling:{locationId:academy}},rosterStatus:"current",...patch});
const athletes=new Map([["F4_0001",athlete("F4_0001")],["F4_0002",athlete("F4_0002")],["F4_0003",athlete("F4_0003",{dob:"2015-01-01"})],["F4_0004",athlete("F4_0004",{dob:""})],["F4_0005",athlete("F4_0005",{locationId:"lompoc",disciplines:{wrestling:{locationId:"lompoc"}}})],["F4_0006",athlete("F4_0006",{rosterStatus:"inactive"})],["F4_0007",athlete("F4_0007",{disciplineIds:["boxing"],disciplines:{boxing:{locationId:academy}}})]]);
const plans=new Map(), writes=[];
function docSnapshot(map,id){return {id,exists:map.has(id),data:()=>map.get(id)};}
function get(ref){const [col,id]=ref.path.split("/");return docSnapshot(col==="events"?events:col==="athletes"?athletes:plans,id);}
function ref(key){return {path:key,get:async()=>get({path:key})};}
const tx={get:async r=>get(r),getAll:async(...refs)=>refs.map(get),set:(r,data)=>{writes.push(r.path);assert(r.path.startsWith(A.COLLECTION+"/"));plans.set(r.path.split("/")[1],data);},update:()=>{throw Error("Unexpected event mutation")}};
const db={doc:ref,getAll:async(...refs)=>refs.map(get),runTransaction:async fn=>fn(tx),collection:col=>{
  const query={where(field,op,value){if(col==="athletes"&&field==="locationId")query.academy=value;return query;},limit(){return query;},async get(){
    const pairs=col==="events"?[...events]:col==="athletes"?[...athletes].filter(([,x])=>x.locationId===query.academy):[];
    const snap={docs:pairs.map(([id,data])=>({id,exists:true,data:()=>data})),size:pairs.length};return snap;
  }};return query;
}};
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const original=Module._load;
Module._load=function(id,holder,...args){
  if(id==="firebase-admin/firestore")return {getFirestore:()=>db,FieldValue:{serverTimestamp:()=>"now"},Timestamp:{fromDate:x=>x}};
  if(id==="firebase-functions/v2/https")return {onCall:fn=>fn,HttpsError};
  if(id==="../services/staffAuthorization")return {requireActiveStaff:async uid=>{if(!["coach","manager"].includes(uid))throw new HttpsError("permission-denied");return {uid,role:uid};},OPERATIONAL_STAFF_ROLES:["coach","manager"]};
  if(id==="./competitionAcademy")return {openCompetitionScope:async()=>({ok:true,scope:{locationId:academy}}),requireCompetitionAcademy:async(actor,auth,location,transaction)=>{if(location!==academy)throw new HttpsError("permission-denied");return academy;},isAcademyCompetition:(ids,a)=>JSON.stringify(ids)===JSON.stringify([a])};
  if(id==="../services/guardianRelationship")return {canReadAsGuardian:async(db,uid,athleteId)=>uid==="parent-"+athleteId};
  if(id==="../schedules/crossTrainingPolicy")return {normalizeScheduleLocationId:x=>String(x||""),normalizeScheduleDisciplineId:x=>String(x||""),athleteScheduleDisciplineIds:x=>x.disciplineIds,athleteHomeLocationId:x=>x.locationId,classifyPracticeAthleteEligibility:()=>({eligible:false})};
  if(id==="./competitionStage1Review")return {competitionAthleteFacts:(a,ids)=>({birthDate:a.dob,enrolledDisciplines:ids}),reviewedCompetitionMetadata:(e,f)=>({organization:"Test",groups:["Test"],verification:"verified",match:f?(!f.birthDate?"review":f.birthDate.startsWith("2012")?"match":"other"):undefined})};
  return original.call(this,id,holder,...args);
};
(async()=>{
  let cases=0;const check=(label,fn)=>{fn();cases++;console.log("PASS",label);};
  const checkAsync=async(label,fn)=>{await fn();cases++;console.log("PASS",label);};
  const all={level:"open",audience:"eligible",selectedAthleteIds:[],expectedRevision:0,expectedEvent:A.binding(event)};
  check("legacy events remain open",()=>assert.equal(A.memberPlan(event,undefined,"F4_0001").audience,"eligible"));
  check("all eligible rejects selected IDs",()=>assert.throws(()=>A.normalize({...all,selectedAthleteIds:["F4_0001"]})));
  check("bad levels, duplicate IDs, unsafe IDs rejected",()=>{for(const patch of [{level:"black-belt"},{audience:"anyone"},{audience:"elite",selectedAthleteIds:["F4_0001","F4_0001"]},{audience:"selected",selectedAthleteIds:["../private"]}])assert.throws(()=>A.normalize({...all,...patch}));});
  const elite=A.newPlan(event,{...all,level:"advanced",audience:"elite",selectedAthleteIds:["F4_0001"]},"coach");
  check("only invited athlete receives safe elite projection",()=>{assert.deepEqual(A.memberPlan(event,elite,"F4_0001"),{level:"advanced",audience:"elite",invited:true});assert.equal(A.memberPlan(event,elite,"F4_0002"),null);});
  check("empty elite selection hides from every family",()=>assert.equal(A.memberPlan(event,{...elite,selectedAthleteIds:[]},"F4_0001"),null));
  check("identity drift and malformed private plan fail closed",()=>{assert.equal(A.memberPlan({...event,startDate:"2099-01-02"},elite,"F4_0001"),null);assert.equal(A.memberPlan(event,{...elite,level:"bad"},"F4_0001"),null);assert.equal(A.staffPlan({...event,locationIds:["lompoc"]},elite).selectedAthleteIds.length,0);});
  check("revision and binding protect stale edits",()=>{assert.throws(()=>A.newPlan(event,all,"coach",elite));assert.throws(()=>A.newPlan({...event,name:"changed"},all,"coach"));});
  const list=require(path.join(dir,"listCompetitionEvents.js")).listCompetitionEvents;
  const save=require(path.join(dir,"upsertCompetitionEvent.js")).upsertCompetitionEvent;
  const family=require(path.join(dir,"listMyCompetitionEvents.js")).listMyCompetitionEvents;
  const context=uid=>list({auth:{uid},data:{scopeAction:"competition-plan",locationId:academy,eventId:E}});
  const saveAs=(uid,plan,eventId=E,locationId=academy)=>save({auth:{uid},data:{eventId,locationId,competitionPlan:plan}});
  const view=(uid,id)=>family({auth:{uid},data:{athleteId:id}});
  await checkAsync("staff scope and auth still enforced",async()=>{await assert.rejects(()=>context("parent"),e=>e.code==="permission-denied");await assert.rejects(()=>list({auth:{uid:"coach"},data:{scopeAction:"competition-plan",locationId:academy,eventId:F}}),e=>e.code==="permission-denied");});
  const ctx=await context("coach");
  check("authorized roster has no foreign, inactive or wrong-discipline athlete and no DOB",()=>{assert.deepEqual(ctx.roster.map(x=>x.athleteId),["F4_0001","F4_0002","F4_0003","F4_0004"]);assert.equal(ctx.roster.find(x=>x.athleteId==="F4_0003").selectable,false);assert.equal(ctx.roster.find(x=>x.athleteId==="F4_0004").eligibility,"review");assert.ok(!JSON.stringify(ctx).includes("2012-01-01"));});
  await checkAsync("known other division and unauthorized roster IDs cannot be assigned",async()=>{for(const id of ["F4_0003","F4_0005","F4_0006","F4_0007"])await assert.rejects(()=>saveAs("coach",{...all,audience:"elite",selectedAthleteIds:[id]}),e=>e.code==="permission-denied");assert.equal(writes.length,0);});
  await checkAsync("legacy member access and scope remain",async()=>{const r=await view("parent-F4_0002","F4_0002");assert.deepEqual(r.events.map(e=>e.eventId),[E]);await assert.rejects(()=>view("parent-F4_0002","F4_0001"),e=>e.code==="permission-denied");});
  await checkAsync("mixed event and audience edit rejected",async()=>{await assert.rejects(()=>save({auth:{uid:"coach"},data:{eventId:E,locationId:academy,competitionPlan:all,name:"changed"}}),e=>e.code==="invalid-argument");assert.equal(writes.length,0);});
  await checkAsync("save is a single private plan write, no event mutation",async()=>{const before=JSON.stringify([...events]);let result=await saveAs("coach",{...all,level:"advanced",audience:"elite",selectedAthleteIds:["F4_0001","F4_0004"]});assert.equal(result.revision,1);assert.deepEqual(writes,[A.COLLECTION+"/"+E]);assert.equal(JSON.stringify([...events]),before);});
  await checkAsync("member only sees own invitation, pending eligibility stays review",async()=>{const r=await view("parent-F4_0001","F4_0001");assert.equal(r.events[0].stage2CompetitionPlan.invited,true);assert.ok(!JSON.stringify(r).includes("F4_0004"));assert.equal((await view("parent-F4_0002","F4_0002")).events.length,0);const pending=await view("parent-F4_0004","F4_0004");assert.equal(pending.events[0].stage1CompetitionReview.match,"review");});
  await checkAsync("staff ordinary list shows counts but not roster identities",async()=>{const r=await list({auth:{uid:"coach"},data:{locationId:academy,disciplineId:"wrestling"}});assert.equal(r.events[0].stage2CompetitionPlan.selectedCount,2);assert.ok(!JSON.stringify(r).includes("F4_0004"));});
  await checkAsync("stale editor cannot overwrite selections",async()=>{await assert.rejects(()=>saveAs("coach",all),e=>e.code==="failed-precondition");assert.equal(writes.length,1);});
  await checkAsync("manager can deliberately change invite audience; no changes to event",async()=>{const x=await context("manager");await saveAs("manager",{...all,expectedRevision:x.plan.revision});assert.equal((await view("parent-F4_0002","F4_0002")).events.length,1);assert.equal(writes.length,2);});
  console.log("PASS_STAGE2_OFFLINE",cases,"cases");
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{Module._load=original;});
