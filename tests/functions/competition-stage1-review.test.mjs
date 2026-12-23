import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
const require = createRequire(import.meta.url);
const {normalizeCompetitionReview:normalize,reviewedCompetitionMetadata:annotate,competitionAthleteFacts:facts} = require("../../functions/lib/competitions/competitionStage1Review.js");
const event = {
  eventId:"synthetic-stage1-state",name:"Synthetic Cadet State",startDate:"2027-03-05",endDate:"2027-03-07",
  locationName:"Synthetic venue",seasonYear:2027,locationIds:["santa-ynez-valley"],programScopes:["wrestling"],
  disciplineId:"wrestling",eventType:"competition",visibility:"internal",teamIds:[],status:"active",publicationStatus:"published",
};
const input={organization:"CA-USAW",groups:["16U"],note:"Confirm entry.",rules:{status:"verified",disciplineId:"wrestling",divisions:[{name:"16U",birthYears:[2011,2012]}]}};
const saved={...event,competitionReview:normalize(input,event)};
const older=facts({dob:"2012-04-19",grade:8,divisionCategory:"boys"},["wrestling"]);
const younger=facts({dob:"2014-01-01"},["wrestling"]);

test("metadata binds to exact stored event identity and does not infer grade/category",()=>{
  assert.deepEqual(saved.competitionReview.reviewedFor.locationIds,["santa-ynez-valley"]);
  assert.equal(saved.competitionReview.reviewedFor.eventId,event.eventId);
  assert.equal(older.grade,undefined);
  assert.equal(older.divisionCategory,undefined);
  assert.equal(annotate(saved,older).match,"match");
  assert.equal(annotate(saved,younger).match,"other");
  assert.equal(annotate(saved,facts({},["wrestling"])).match,"review");
  assert.equal(annotate(saved).organization,"CA-USAW");
  assert.ok(!("match" in annotate(saved)));
});
test("other locations, disciplines, hidden records and changed event details never inherit reviewed metadata",()=>{
  for(const patch of [{locationIds:["lompoc"]},{locationIds:["santa-ynez-valley","lompoc"]},{disciplineId:"boxing"},{visibility:"public"}]){
    assert.equal(annotate({...saved,...patch},older),undefined);
    assert.throws(()=>normalize(input,{...event,...patch}));
  }
  for(const patch of [{name:"Other event"},{startDate:"2027-03-06"},{endDate:"2027-03-08"},{locationName:"Other venue"},{teamIds:["different-team"]},{eventId:"other-event"}]){
    const review=annotate({...saved,...patch},older);
    assert.equal(review.match,"review"); assert.equal(review.organization,"");
  }
  assert.equal(annotate(event,older).match,"review");
});
test("verified grade and qualification are never manufactured",()=>{
  const mixed={...input,rules:{...input.rules,divisions:[{name:"Grades 6–8",grade:{min:6,max:8},bornOnOrAfter:"2011-06-15"}]}};
  const gradeEvent={...event,competitionReview:normalize(mixed,event)};
  assert.equal(annotate(gradeEvent,older).match,"review");
  assert.equal(annotate(gradeEvent,{...older,grade:8}).match,"match");
  const select={...input,rules:{...input.rules,divisions:[{name:"16U",birthYears:[2011,2012],entry:"selected"}]}};
  assert.equal(annotate({...event,competitionReview:normalize(select,event)},older).match,"review");
});
test("unverified, spectator and planning records cannot become matched",()=>{
  for(const [review,status] of [
    [{...input,rules:{...input.rules,status:"tentative"}},"review"],
    [{...input,rules:{...input.rules,status:"verified",divisions:[],spectatorOnly:true}},"spectator"],
    [{...input,planningOnly:true,rules:{...input.rules,status:"unverified",divisions:[]}},"planning"],
  ]) assert.equal(annotate({...event,competitionReview:normalize(review,event)},older).match,status);
});
test("invalid metadata fails closed and cannot claim verification with no valid rules",()=>{
  for(const raw of [null,{}, {...input,organization:""}, {...input,rules:{...input.rules,divisions:[]}},
    {...input,rules:{...input.rules,divisions:[{name:"fake",age:{on:"bad",min:10}}]}},
    {...input,rules:{...input.rules,divisions:[{name:"fake",grade:{min:10,max:6}}]}},
    {...input,rules:{...input.rules,divisions:[{name:"fake",birthYears:[2012],entry:"pretend"}]}}])
    assert.throws(()=>normalize(raw,event));
  assert.equal(annotate({...saved,competitionReview:{...saved.competitionReview,rules:{...input.rules,divisions:[]}}},older).match,"review");
});
test("member and staff annotation occurs only after canonical authorized read filtering; upsert never publishes",()=>{
  const src=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
  const member=src("functions/src/competitions/listMyCompetitionEvents.ts");
  assert.ok(member.indexOf("canReadAsGuardian(db")<member.indexOf("reviewedCompetitionMetadata(event, facts)"));
  assert.ok(member.indexOf('event.publicationStatus !== "published"')<member.indexOf("reviewedCompetitionMetadata(event, facts)"));
  assert.ok(member.indexOf('eventLocations.some')<member.indexOf("reviewedCompetitionMetadata(event, facts)"));
  const staff=src("functions/src/competitions/listCompetitionEvents.ts");
  assert.ok(staff.indexOf("requireActiveStaff(req.auth.uid")<staff.indexOf("reviewedCompetitionMetadata(event)"));
  assert.ok(staff.indexOf("staffHasLocation(actor.staff")<staff.indexOf("reviewedCompetitionMetadata(event)"));
  const save=src("functions/src/competitions/upsertCompetitionEvent.ts");
  assert.ok(save.indexOf("requireActiveStaff(req.auth.uid")<save.indexOf("normalizeCompetitionReview(req.data.competitionReview"));
  assert.ok(save.includes('competitionReview !== undefined ? { competitionReview } : {}'));
  assert.ok(save.includes('const publicationStatus = snap.exists ? String(existing.publicationStatus || "draft") : "draft"'));
});
test("Parent and Athlete honor reviewed match instead of stale age labels",async()=>{
  const module=async p=>import("data:text/javascript;base64,"+Buffer.from(readFileSync(new URL("../../"+p,import.meta.url))).toString("base64"));
  const parent=await module("public/parent/schedule/schedule-presentation.js");
  const shared=await module("public/assets/js/competition-events.js");
  const match={ageGroups:["Youth"],stage1CompetitionReview:{match:"match",groups:["16U"]}};
  const other={ageGroups:["Teen"],stage1CompetitionReview:{match:"other"}};
  const review={ageGroups:["Teen"],stage1CompetitionReview:{match:"review"}};
  const legacy={ageGroups:["Teen"]};
  assert.deepEqual(parent.splitParentCompetitions([match,other,review,legacy],{age:14}),{matched:[match,legacy],review:[review],other:[other]});
  assert.deepEqual(shared.splitAuditedMemberCompetitionEvents([match,other,review,legacy]),{matched:[match,legacy],review:[review],other:[other]});
});

test("synthetic signed-in member and staff callable reads enforce existing viewer scope",async()=>{
  const Module = require("node:module");
  const originalLoad=Module._load;
  const allEvents=[saved,{...saved,eventId:"boxing",disciplineId:"boxing",programScopes:["boxing"],competitionReview:undefined},{...saved,eventId:"unpublished",publicationStatus:"draft"},{...saved,eventId:"other-city",locationIds:["lompoc"]}];
  const athlete={authUid:"athlete-user",parentUid:"parent-user",dob:"2012-04-19",locationId:"santa-ynez-valley",disciplineIds:["wrestling"]};
  const chain=docs=>({where:()=>chain(docs),get:async()=>({docs:docs.map(d=>({id:d.eventId,data:()=>d}))})});
  const db={doc:key=>({get:async()=>({exists:key==="athletes/TEST",data:()=>athlete})}),
    collection:name=>chain(name==="events"?allEvents:[])};
  class MockHttpsError extends Error {constructor(code,message){super(message);this.code=code}}
  Module._load=function(name,...rest){
    if(name==="firebase-admin/firestore")return {getFirestore:()=>db,Timestamp:{now:()=>({toMillis:()=>0})}};
    if(name==="firebase-functions/v2/https")return {onCall:fn=>fn,HttpsError:MockHttpsError};
    if(name.endsWith("/guardianRelationship"))return {canReadAsGuardian:async(_db,uid,id,parent)=>uid===parent&&id==="TEST"};
    if(name.endsWith("/staffAuthorization"))return {OPERATIONAL_STAFF_ROLES:["coach","management","admin"],requireActiveStaff:async(uid)=>{if(uid!=="manager")throw new MockHttpsError("permission-denied","Denied");return {role:"management",staff:{locationIds:["santa-ynez-valley"]}}},staffHasLocation:(staff,loc)=>staff.locationIds.includes(loc)};
    return originalLoad.call(this,name,...rest);
  };
  let member,staff;
  try {
    member=require("../../functions/lib/competitions/listMyCompetitionEvents.js").listMyCompetitionEvents;
    staff=require("../../functions/lib/competitions/listCompetitionEvents.js").listCompetitionEvents;
  } finally {Module._load=originalLoad;}
  for(const uid of ["athlete-user","parent-user"]){
    const result=await member({auth:{uid},data:{athleteId:"TEST"}});
    assert.deepEqual(result.events.map(e=>e.eventId),[event.eventId]);
    assert.equal(result.events[0].stage1CompetitionReview.match,"match");
    assert.ok(!("dob" in result.events[0].stage1CompetitionReview));
  }
  await assert.rejects(()=>member({auth:{uid:"stranger"},data:{athleteId:"TEST"}}),e=>e.code==="permission-denied");
  const managed=await staff({auth:{uid:"manager"},data:{disciplineId:"wrestling"}});
  assert.ok(!managed.events.some(e=>e.locationIds.includes("lompoc")));
  assert.ok(managed.events.some(e=>e.stage1CompetitionReview?.organization==="CA-USAW"));
  await assert.rejects(()=>staff({auth:{uid:"stranger"},data:{}}),e=>e.code==="permission-denied");
});
