import {test} from "node:test";
import assert from "node:assert/strict";
import {safe,origin} from "./stage_browser_policy.mjs";
const roster={data:{action:"listWeekendClinicRoster",hostLocationId:"santa-ynez-valley",discipline:"wrestling"}};
const req=(url,method="POST",body=roster)=>({url:()=>url,method:()=>method,postDataJSON:()=>body});
test("same-origin stage roster and explicit staging endpoint permitted",()=>{
 assert.ok(safe(req(origin+"/xp")));
 assert.ok(safe(req("https://us-central1-sandman-combat-staging.cloudfunctions.net/xpHttp")));
});
test("award and mixed action/kind rejected on both endpoints",()=>{
 for(const url of [origin+"/xp","https://us-central1-sandman-combat-staging.cloudfunctions.net/xpHttp"]){
  assert.equal(safe(req(url,"POST",{data:{kind:"WEEKEND_CLINIC",uid:"staging-test"}})),false);
  assert.equal(safe(req(url,"POST",{data:{...roster.data,kind:"WEEKEND_CLINIC"}})),false);
  assert.equal(safe(req(url,"POST",{...roster,kind:"WEEKEND_CLINIC"})),false);
 }
});
test("production, Firestore writes, other routes and incorrect host denied",()=>{
 assert.equal(safe(req("https://sandmancombat.com/xp")),false);
 assert.equal(safe(req("https://us-central1-sandmandashboard.cloudfunctions.net/xpHttp")),false);
 assert.equal(safe(req(origin+"/xp","POST",{data:{...roster.data,hostLocationId:"lompoc"}})),false);
 assert.equal(safe(req(origin+"/arena")),false);
 assert.equal(safe(req("https://firestore.googleapis.com/google.firestore.v1.Firestore/Write/channel?database=projects%2Fsandman-combat-staging%2Fdatabases%2F(default)")),false);
});
