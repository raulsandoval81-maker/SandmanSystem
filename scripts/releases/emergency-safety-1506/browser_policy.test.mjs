import test from "node:test";
import assert from "node:assert/strict";
import {allowed} from "./stage_browser.mjs";
const ids={local:"F8_912345678901",visitor:"F8_912345678902"};
const base="https://us-central1-sandman-combat-staging.cloudfunctions.net";
test("one exact staging read callable only",()=>{
 const req=(url,body,method="POST")=>({url,method,body});
 assert.equal(allowed(req(base+"/getCoachSafetyProfile",{data:{athleteId:ids.local}}),ids),true);
 assert.equal(allowed(req(base+"/getCoachSafetyProfile",{data:{athleteId:"not-fixture"}}),ids),false);
 assert.equal(allowed(req(base+"/getCoachSafetyProfile",{data:{athleteId:ids.local,amount:10}}),ids),false);
 assert.equal(allowed(req(base+"/incrementXp",{data:{athleteId:ids.local}}),ids),false);
 assert.equal(allowed(req("https://us-central1-sandmandashboard.cloudfunctions.net/getCoachSafetyProfile",{data:{athleteId:ids.local}}),ids),false);
 assert.equal(allowed(req("https://firestore.googleapis.com/v1/projects/sandman-combat-staging/databases/(default)/documents:commit",{}),ids),false);
});
