import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { Firestore, Timestamp } from "@google-cloud/firestore";
import { verifyStagingBoundary } from "../../scripts/staging/verify-staging-boundary.mjs";
import { readFile, writeFile } from "node:fs/promises";

const project="sandman-combat-staging", site="https://"+project+".web.app";
const endpoint="https://us-central1-"+project+".cloudfunctions.net/";
const allowed=new Set(["scheduleTesting","startTesting","finalizeTestingSession","promoteTier","retestAthlete"]);
const repo="raulsandoval81-maker/SandmanSystem", id=process.env.GITHUB_RUN_ID||"";
const suffix=id+"_"+randomBytes(4).toString("hex"), locationId="testing_fixture_"+suffix;
const actors=["a","b"].map(ch=>"stg_test_coach_"+ch+"_"+suffix);
const ids=["pass","fail"].map(ch=>"F4_STG_TEST_"+ch+"_"+suffix);
// Browser fixture must not be filtered from the staging-only ceremony roster.
const browserId="F4_STG_QA_PASS_"+suffix.toUpperCase();
const stagedReceipt=JSON.parse(await readFile(process.env.TRANSPORT_RECEIPT,"utf8"));
assert.equal(process.env.GITHUB_REPOSITORY,repo);
assert.equal(process.env.GITHUB_WORKFLOW_REF,repo+"/.github/workflows/staging-exact-sha-release.yml@refs/heads/main");
assert.equal(process.env.GITHUB_REF,"refs/heads/main");
assert.equal(process.env.GITHUB_EVENT_NAME,"workflow_dispatch");
assert.equal(process.env.GITHUB_RUN_ATTEMPT,"1");
const browserMode=["APPROVE_TESTING_PROMOTION_BROWSER_FIXTURES","APPROVE_TESTING_PROMOTION_BROWSER_AND_RESULTS_HOSTING","APPROVE_TESTING_PROMOTION_BROWSER_AND_CEREMONY_ROSTER"].includes(process.env.FIXTURE_APPROVAL);
assert.ok(browserMode || process.env.FIXTURE_APPROVAL==="APPROVE_TESTING_PROMOTION_EPHEMERAL_FIXTURES");
assert.match(id,/^[0-9]{6,20}$/);
assert.equal((await verifyStagingBoundary()).projectId,project);
assert.equal(stagedReceipt.project,project);
assert.deepEqual(new Set(stagedReceipt.verified),allowed);
assert.ok(!stagedReceipt.reverted);
const response=await fetch(site+"/staging-environment.json",{redirect:"error",signal:AbortSignal.timeout(15000)});
assert.ok(response.ok,"No staging marker");const marker=await response.json();
assert.equal(marker.projectId,project);assert.equal(marker.environment,"staging");assert.equal(marker.syntheticDataOnly,true);
const conf=await fetch(site+"/assets/js/runtime-environment.js",{redirect:"error",signal:AbortSignal.timeout(15000)});
assert.ok(conf.ok,"No staging runtime configuration");
const src=await conf.text(), raw=src.match(/runtimeFirebaseConfig\s*=\s*Object\.freeze\((\{[\s\S]*?\})\)/);
assert.ok(raw && /runtimeEnvironment\s*=\s*"staging"/.test(src),"Unexpected staging config");
const config=JSON.parse(raw[1]);assert.equal(config.projectId,project);assert.equal(config.authDomain,project+".firebaseapp.com");assert.match(config.apiKey,/^AIza[\w-]+$/);
const receipt={project, fixtureRun:id, mode:browserMode?"browser":"callables", checks:[], cleanup:false};
const app=initializeApp({projectId:project,credential:{getAccessToken:async()=>({access_token:process.env.SANDMAN_STAGING_ACCESS_TOKEN,expires_in:1200})}},"progression-staging-fixtures");
const db=new Firestore({projectId:project});const auth=getAuth(app);
const ownStaff=new Set(), ownAthletes=new Set(), ownAuth=new Set();
const check = (ok,msg) => { if(!ok) throw Error(msg); };
const checkOwned=(snap)=>check(snap.exists&&snap.get("synthetic")===true&&snap.get("testingFixtureRun")===id,"Refusing to touch a record not created by this run");
const record=(name)=>{receipt.checks.push(name);console.log("PASS: "+name);};
const ref=(kind,uid)=>db.doc(kind+"/"+uid);
async function fixtureUpdate(f, fields){
  check(ownAthletes.has(f.id),"Refusing to update unknown athlete");
  await db.runTransaction(async tx=>{checkOwned(await tx.get(f));tx.update(f,fields);});
}
async function signIn(email,password,uid){
  const response=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key="+encodeURIComponent(config.apiKey),{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,returnSecureToken:true}),
    redirect:"error",signal:AbortSignal.timeout(20000)});
  const j=await response.json();
  check(response.ok&&j.localId===uid&&typeof j.idToken==="string","Synthetic coach Firebase authentication failed");
  return j.idToken;
}
async function call(name,token,uid,fields={},expectedError=null){
  check(allowed.has(name)&&ownAthletes.has(uid),"Unexpected callable or fixture");
  const res=await fetch(endpoint+name,{method:"POST",redirect:"error",signal:AbortSignal.timeout(25000),
    headers:{"Content-Type":"application/json",Origin:site,Authorization:"Bearer "+token},body:JSON.stringify({data:{uid,...fields}})});
  if(expectedError) {
    const err=await res.json();
    check(!res.ok&&expectedError.test(err.error?.message||""),"Unexpected rejection: "+name);
    return;
  }
  check(res.ok,name+" failed with HTTP "+res.status);
  return (await res.json()).result;
}
async function cleanTopLevel(uid){
  for(const coll of ["testingEvents","xp_logs"]){
    const found = await db.collection(coll).where("uid","==",uid).limit(40).get();
    check(found.size<40,"Unexpected synthetic event count");
    await Promise.all(found.docs.map(d=>db.runTransaction(async tx=>{
      const s=await tx.get(d.ref); if(s.exists){check(s.get("uid")===uid&&ownAthletes.has(uid),"Unknown synthetic event");tx.delete(d.ref);}
    })));
    check((await db.collection(coll).where("uid","==",uid).limit(1).get()).empty,"Synthetic events were not cleaned up");
  }
}
let failure;
try{
  const { BASE_CHECK_SCORE_KEYS: keys } = await import("../lib/modules/finalizeTestingSession.js");
  check(Array.isArray(keys)&&keys.length===20,"Unexpected score template");
  const ceremony=await import("data:text/javascript;base64,"+Buffer.from(await (await fetch(site+"/coaches/ceremonies/ceremony-planning-state.js",{redirect:"error",signal:AbortSignal.timeout(12000)})).arrayBuffer()).toString("base64"));
  const sessions=[],coaches=[];
  for (const uid of actors){
    const email=uid+"@example.invalid",password=randomBytes(30).toString("base64url")+"Aa7!";
    await auth.createUser({uid,email,password,emailVerified:true,displayName:"Synthetic Testing Coach"});
    ownAuth.add(uid);
    await auth.setCustomUserClaims(uid,{synthetic:true,environment:"staging",testingFixtureRun:id});
    await ref("staff",uid).create({role:"coach",status:"active",locationIds:[locationId],synthetic:true,testingFixtureRun:id});
    ownStaff.add(uid);
    if(browserMode) coaches.push({email,password,uid});
    else sessions.push(await signIn(email,password,uid));
  }
  if(browserMode) {
    const uid=browserId, athlete=ref("athletes",uid);
    await athlete.create({uid,synthetic:true,testingFixtureRun:id,trackBase:"F4",programKind:"wrestling",profileType:"teen",rosterStatus:"current",
      locationId,coachIds:actors,tier:"T0",rankName:"Apprentice",xp:1000,xpCap:1000,xpLifetime:4321,stripeCount:4,
      testing:{state:"ELIGIBLE"},publicName:"Synthetic QA Progression"});
    ownAthletes.add(uid);
    const read=async()=>{const snap=await athlete.get();checkOwned(snap);return snap.data();};
    const { chromium }=await import("playwright");
    const { runCoachBrowser }=await import("./testing-promotion-staging-browser.mjs");
    await runCoachBrowser({chromium,site,coaches,athleteId:uid,date:new Date(Date.now()+86400000).toISOString().slice(0,10),read,record,
      advance:()=>fixtureUpdate(athlete,{"testing.cooldownUntil":Timestamp.fromMillis(Date.now()-60000)})});
    assert.equal((await athlete.collection("promotionHistory").get()).size,1);
  } else {
  record("Two fictional coach accounts signed in to staging");
  for(const [i,uid] of ids.entries()){
    const athlete=ref("athletes",uid);
    await athlete.create({uid,synthetic:true,testingFixtureRun:id,trackBase:"F4",programKind:"wrestling",profileType:"teen",
      locationId,coachIds:actors,tier:"T0",rankName:"Apprentice",xp:i===0?900:1000,xpCap:1000,xpLifetime:4321,stripeCount:4,
      testing:{state:i===0?"TEMPLE":"ELIGIBLE"},publicName:"Synthetic Progression Athlete"});
    ownAthletes.add(uid);
    const read=async()=>{const s=await athlete.get();checkOwned(s);return s.data();};
    const sessionId="fixture_"+suffix+"_"+i,testType="base-check-v1";
    await call("scheduleTesting",sessions[0],uid,{scheduledDate:new Date(Date.now()+86400000).toISOString().slice(0,10)});
    assert.equal((await read()).testing.state,"READY");
    if(i===0)await fixtureUpdate(athlete,{xp:1000});
    await call("startTesting",sessions[0],uid);
    assert.equal((await read()).testing.state,"TESTING");
    for(const [k,panel] of ["A","B"].entries()){
      const total=(i===0&&k===0)?90:80;
      const scores=Object.fromEntries(keys.map((k,j)=>[k,j<(100-total)/5?0:5]));
      await athlete.collection("testingLogs").doc(sessionId+panel).create({sessionId,testType,panel,coachId:actors[k],
        testId:"test1",version:1,status:"final",scores,total,synthetic:true,testingFixtureRun:id});
    }
    const result=await call("finalizeTestingSession",sessions[0],uid,{sessionId,testType});
    assert.equal(result.result,i===0?"PASS":"FAIL");
    const tested=await read();assert.equal(tested.tier,"T0");assert.equal(tested.xp,1000);assert.equal(tested.xpLifetime,4321);
    if(i===0){
      assert.equal(tested.testing.state,"COOLDOWN");
      assert.match(ceremony.ceremonyPlanningState(tested).status,/Cooldown.*planning only/);
      await call("promoteTier",sessions[0],uid,{},/PROMOTION_COOLDOWN_NOT_COMPLETE/);
      assert.equal((await athlete.collection("promotionHistory").get()).size,0);
      await fixtureUpdate(athlete,{"testing.cooldownUntil":Timestamp.fromMillis(Date.now()-60000)});
      assert.match(ceremony.ceremonyPlanningState(await read()).status,/Awaiting promotion/);
      const promoted=await call("promoteTier",sessions[0],uid);
      assert.equal(promoted.toTier,"T1");
      const next=await read();assert.equal(next.tier,"T1");assert.equal(next.xp,0);assert.equal(next.xpLifetime,4321);assert.equal(next.stripeCount,0);
      assert.equal((await athlete.collection("promotionHistory").get()).size,1);
      assert.match(ceremony.ceremonyPlanningState(next).status,/Promotion recorded/);
      record("PASS retained rank during cooldown; confirmed promotion advanced one rank and preserved lifetime XP");
    }else{
      assert.equal(tested.testing.state,"FREEZE");
      assert.equal(ceremony.ceremonyPlanningState(tested),null);
      await call("retestAthlete",sessions[0],uid,{},/freeze/i);
      await fixtureUpdate(athlete,{"testing.freezeUntil":Timestamp.fromMillis(Date.now()-60000)});
      await call("retestAthlete",sessions[0],uid);
      const next=await read();assert.equal(next.testing.state,"ELIGIBLE");assert.equal(next.tier,"T0");assert.equal(next.xp,1000);
      assert.equal((await athlete.collection("promotionHistory").get()).size,0);
      record("FAIL kept rank and XP; retest only became available after the freeze");
    }
  }
  }
}catch(e){failure=e;console.error("STOP: "+String(e.message).slice(0,240));}
finally{
  const cleanup=[];
  for (const uid of ownAthletes){
    cleanup.push((async()=>{const f=ref("athletes",uid);checkOwned(await f.get());await cleanTopLevel(uid);
      await db.recursiveDelete(f);check(!(await f.get()).exists,"Synthetic athlete was not removed");})());
  }
  for (const uid of ownStaff) cleanup.push(db.runTransaction(async tx=>{const f=ref("staff",uid);const q=await tx.get(f);
    if(q.exists){checkOwned(q);tx.delete(f);}}));
  for (const uid of ownAuth) cleanup.push((async()=>{const u=await auth.getUser(uid);
    check(u.uid===uid&&u.email===uid+"@example.invalid","Unrecognized synthetic Auth user");await auth.deleteUser(uid);
    try {await auth.getUser(uid);} catch(e){if(e.code==="auth/user-not-found")return;throw e;}throw Error("Synthetic Auth account was not removed");})());
  const done=await Promise.allSettled(cleanup);receipt.cleanup=done.every(r=>r.status==="fulfilled");
  receipt.cleanupUnverified=done.filter(r=>r.status==="rejected").length;
  await writeFile("testing-promotion-staging-acceptance.json",JSON.stringify(receipt,null,2)+"\n",{flag:"wx"});
  await db.terminate();await deleteApp(app);
  if(!receipt.cleanup){console.error("STOP: synthetic cleanup unverified in "+receipt.cleanupUnverified+" branch(es)");process.exitCode=1;}
  else console.log("PASS: all temporary staging records and accounts removed");
}
if(failure)process.exitCode=1;
