const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { scheduleTesting } = require("../lib/modules/scheduleTesting");
const { startTesting } = require("../lib/modules/startTesting");
const { finalizeTestingSession, BASE_CHECK_SCORE_KEYS } = require("../lib/modules/finalizeTestingSession");
const { promoteTier } = require("../lib/modules/promotion/promoteTierAction");
const { retestAthlete } = require("../lib/modules/retestAthlete");
const { assertMayScheduleTesting, assertMayStartTesting } = require("../lib/policy/testingEntryPolicy");
const local = /^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "") &&
  process.env.GCLOUD_PROJECT === "demo-testing-walkthrough";
if (process.env.REQUIRE_TESTING_EMULATOR === "true" && !local) throw new Error("Isolated local test emulator is required");

function scores(total) {
  const values=Object.fromEntries(BASE_CHECK_SCORE_KEYS.map(k=>[k,5]));
  for (const k of BASE_CHECK_SCORE_KEYS.slice(0,(100-total)/5)) values[k]=0;
  return values;
}

test("readiness, scheduling, and earned rank XP are separate gates",()=>{
  assert.doesNotThrow(()=>assertMayScheduleTesting({state:"TEMPLE"}));
  assert.doesNotThrow(()=>assertMayScheduleTesting({state:"ELIGIBLE"}));
  assert.throws(()=>assertMayStartTesting({state:"READY"},900,1000),/ACTIVE_RANK_XP_REQUIREMENT_NOT_REACHED/);
  assert.doesNotThrow(()=>assertMayStartTesting({state:"READY"},1000,1000));
  assert.throws(()=>assertMayScheduleTesting({state:"COOLDOWN"}),/TEST_SCHEDULING_REQUIRES/);
  assert.throws(()=>assertMayStartTesting({state:"FREEZE"},1000,1000),/TEST_MUST_BE_SCHEDULED/);
});

test("two synthetic athletes pass through schedule, panel result, cooldown or freeze, and promotion or retest",{skip:!local},async()=>{
  const app=initializeApp({projectId:"demo-testing-walkthrough"}), db=getFirestore(app);
  const token=randomUUID().slice(0,8), coach="synthetic-coach-"+token, coachB="synthetic-coach-b-"+token;
  const read=async ref=>(await ref.get()).data();
  const call=(fn,uid,extra={})=>fn.run({auth:{uid:coach},data:{uid,...extra}});
  const view=await import("data:text/javascript;base64,"+readFileSync("../public/coaches/ceremonies/ceremony-planning-state.js").toString("base64"));
  const seed=(state,xp)=>({synthetic:true,trackBase:"F4",programKind:"wrestling",profileType:"teen",
    locationId:"fixture",coachIds:[coach,coachB],tier:"T0",rankName:"Apprentice",xp,xpCap:1000,xpLifetime:4321,stripeCount:4,testing:{state}});
  const ids=["F4_TEST_PASS_"+token,"F4_TEST_FAIL_"+token];
  try {
    for(const staff of [coach,coachB]) await db.doc("staff/"+staff).set({role:"coach",status:"active",locationIds:["fixture"]});
    await db.doc("athletes/"+ids[0]).set(seed("TEMPLE",900));
    await db.doc("athletes/"+ids[1]).set(seed("ELIGIBLE",1000));
    for (const [i,uid] of ids.entries()) {
      const ref=db.doc("athletes/"+uid), sessionId="fixture-session-"+i, testType="base-check-v1";
      await call(scheduleTesting,uid,{scheduledDate:new Date(Date.now()+86400000).toISOString().slice(0,10)});
      assert.equal((await read(ref)).testing.state,"READY");
      if(i===0){
        await assert.rejects(call(startTesting,uid),/ACTIVE_RANK_XP_REQUIREMENT_NOT_REACHED/);
        await ref.update({xp:1000});
      }
      await call(startTesting,uid);
      assert.equal((await read(ref)).testing.state,"TESTING");
      for(const [p,c,total] of [["A",coach,i===0?90:80],["B",coachB,80]]){
        await ref.collection("testingLogs").doc(sessionId+p).set({sessionId,testType,panel:p,coachId:c,
          testId:"test1",version:1,status:"final",scores:scores(total),total});
      }
      const result=await call(finalizeTestingSession,uid,{sessionId,testType});
      assert.equal(result.result,i===0?"PASS":"FAIL");
      const reviewed=await read(ref);
      assert.equal(reviewed.tier,"T0");
      assert.equal(reviewed.xp,1000);
      assert.equal(reviewed.xpLifetime,4321);
      if(i===0){
        assert.equal(reviewed.testing.state,"COOLDOWN");
        assert.match(view.ceremonyPlanningState(reviewed).status,/Cooldown.*planning only/);
        await assert.rejects(call(promoteTier,uid),/PROMOTION_COOLDOWN_NOT_COMPLETE/);
        assert.equal((await ref.collection("promotionHistory").get()).size,0);
        // Only the emulator fixture clock advances; no live or staged records.
        await ref.update({"testing.cooldownUntil":Timestamp.fromMillis(Date.now()-60000)});
        assert.match(view.ceremonyPlanningState(await read(ref)).status,/Awaiting promotion/);
        const promoted=await call(promoteTier,uid);
        assert.equal(promoted.toTier,"T1");
        const next=await read(ref);
        assert.equal(next.xp,0);
        assert.equal(next.xpLifetime,4321);
        assert.equal(next.stripeCount,0);
        assert.equal((await ref.collection("promotionHistory").get()).size,1);
        assert.match(view.ceremonyPlanningState(next).status,/Promotion recorded/);
      }else{
        assert.equal(reviewed.testing.state,"FREEZE");
        assert.equal(view.ceremonyPlanningState(reviewed),null);
        await assert.rejects(call(retestAthlete,uid),/freeze/i);
        await ref.update({"testing.freezeUntil":Timestamp.fromMillis(Date.now()-60000)});
        await call(retestAthlete,uid);
        const next=await read(ref);
        assert.equal(next.testing.state,"ELIGIBLE");
        assert.equal(next.tier,"T0");
        assert.equal(next.xp,1000);
        assert.equal((await ref.collection("promotionHistory").get()).size,0);
      }
    }
  }finally{await db.terminate();await deleteApp(app);}
});

test("ceremony planning never turns a generic certificate flag into a rank award",async()=>{
  const {ceremonyPlanningState}=await import("data:text/javascript;base64,"+readFileSync("../public/coaches/ceremonies/ceremony-planning-state.js").toString("base64"));
  assert.match(ceremonyPlanningState({certificate:{ready:true}}).status,/not a promotion/);
  assert.equal(ceremonyPlanningState({testing:{state:"FREEZE"},certificate:{ready:true}}),null);
  assert.equal(ceremonyPlanningState({tier:"T1",progressionCycle:{id:"current"},testing:{lastPromotion:{
    toTier:"T1",toCycleId:"different",promotedAt:Date.now(),result:{ok:true,logId:"old"},
  }}}),null);
});
