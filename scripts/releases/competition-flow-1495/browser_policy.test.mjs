import assert from "node:assert/strict";
import test from "node:test";
import {allowed} from "./browser_policy.mjs";
const f={eventId:"synthetic-1495-test",host:"santa-ynez-valley",ids:{local:"F4_LOCAL",visitor:"F4_VISITOR",absent:"F4_ABSENT",noncompeted:"F4_NONCOMPETED",denied:"F4_DENIED",archived:"F4_ARCHIVED"}};
const endpoint="https://us-central1-sandman-combat-staging.cloudfunctions.net/";
const post=(name,data)=>({url:endpoint+name,method:"POST",body:{data}});
const save={eventId:f.eventId,locationId:f.host,competitionAttendance:{expectedRevision:0,expectedEvent:{eventId:f.eventId},rows:[{athleteId:f.ids.visitor,planned:true,attendance:"present"}]}};
test("only exact synthetic fixture attendance write allowed",()=>{
 assert.ok(allowed(post("upsertCompetitionEvent",save),f));
 for(const p of [{...save,eventId:"another-event"},{...save,locationId:"lompoc"},{...save,name:"Unapproved edit"},{...save,competitionAttendance:{...save.competitionAttendance,rows:[{athleteId:f.ids.denied,planned:true,attendance:"present"}]}}])assert.equal(allowed(post("upsertCompetitionEvent",p),f),false);
});
test("verified results write is separate and limited",()=>{
 const d={eventId:f.eventId,locationId:f.host,competitionResults:{expectedRevision:2,expectedEvent:{eventId:f.eventId},rows:[{athleteId:f.ids.local,result:{state:"competed"}}]}};
 assert.ok(allowed(post("upsertCompetitionEvent",d),f));
 assert.equal(allowed(post("upsertCompetitionEvent",{...d,competitionAttendance:save.competitionAttendance}),f),false);
});
test("approved read paths; block award endpoints and any production requests",()=>{
 assert.ok(allowed(post("listCompetitionEvents",{scopeAction:"competition-attendance",locationId:f.host,eventId:f.eventId}),f));
 assert.ok(allowed(post("listCompetitionEvents",{scopeAction:"status"}),f));
 assert.equal(allowed(post("xpHttp",{uid:f.ids.local,kind:"ARENA/WEEKEND_BATTLE"}),f),false);
 assert.equal(allowed({url:"https://sandmancombat.com/coaches/competition/",method:"GET"},f),false);
 assert.equal(allowed({url:"https://firestore.googleapis.com/google.firestore.v1.Firestore/Write/channel?database=projects%2Fsandman-combat-staging%2Fdatabases%2F%28default%29",method:"POST"},f),false);
});
