// Staging-only synthetic acceptance with a scoped, recoverable temporary schedule.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {isDeepStrictEqual} from "node:util";
import {randomBytes} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {initializeApp,deleteApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {HttpsError} from "firebase-functions/v2/https";
import {Firestore} from "@google-cloud/firestore";
import {GoogleAuth} from "google-auth-library";

const project="sandman-combat-staging", origin=`https://${project}.web.app`;
const repo="raulsandoval81-maker/SandmanSystem";
const candidate="2004d7abecd6de229a8b9f00300659130d41acaa";
const run=process.env.GITHUB_RUN_ID;
const caller=`https://us-central1-${project}.cloudfunctions.net/spartanSessionCall`;
const receipt=process.argv[2];
const checked=[], provisioned=[];
const day=new Intl.DateTimeFormat("en-US",{weekday:"short",timeZone:"America/Los_Angeles"});
const policyPath="spartanDeliverySettings/system";
const rollbackPath="spartanDeliverySettings/honor1129StageTestBackup";
const restoreOnly=process.argv[3]==="--restore-schedule";
let stage="scope", app, db, auth, ok=false, scheduleLive=false, scheduleRestored=false;
const read=(url, options={})=>fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(25000)});
function hardGuard(){
  assert.equal(process.env.GITHUB_REPOSITORY,repo);
  assert.equal(process.env.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.equal(process.env.GITHUB_REF,"refs/heads/main");
  assert.equal(process.env.GITHUB_WORKFLOW_REF,`${repo}/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main`);
  assert.equal(process.env.GITHUB_RUN_ATTEMPT,"1");
  assert.equal(process.env.CONFIRM_PROJECT,project);
  assert.equal(process.env.CONFIRM_PHASE,"STAGING_SYNTHETIC_1129_TEMP_SCHEDULE");
  assert.equal(process.env.CONFIRM_APPLICATION_SHA,candidate);
  assert.match(run,/^[0-9]{6,20}$/);
  assert.ok(receipt);
}
async function jsonPost(url,payload,bearer) {
  const r=await read(url,{method:"POST",headers:{"Content-Type":"application/json",
    Origin:origin,Referer:origin+"/",...(bearer?{Authorization:`Bearer ${bearer}`}:{})},body:JSON.stringify(payload)});
  let body={};try{body=await r.json();}catch{}
  return {code:r.status,body};
}
const boundaryReader = `
import sys
from urllib.request import HTTPRedirectHandler, Request, build_opener
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None
base = "https://sandman-combat-staging.web.app"
path = sys.argv[1]
if path not in {"/staging-environment.json", "/assets/js/runtime-environment.js"}:
    raise RuntimeError("Unexpected public staging boundary path")
with build_opener(NoRedirect()).open(Request(base+path, headers={"Cache-Control":"no-cache"}), timeout=20) as r:
    if r.status != 200 or r.url != base+path:
        raise RuntimeError("Staging boundary did not return the exact requested URL")
    sys.stdout.buffer.write(r.read(16384))
`;
async function clients(verifyCredentialBinding) {
  if(verifyCredentialBinding){
    const path=process.env.GOOGLE_APPLICATION_CREDENTIALS;
    assert.ok(path && path===process.env.GOOGLE_GHA_CREDS_PATH &&
              path===process.env.CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE,
              "Protected staging credential paths differ");
    const binding=JSON.parse(await readFile(path,"utf8"));
    assert.equal(binding.type,"external_account","Unexpected staging credential type");
    assert.equal(binding.audience,
      "//iam.googleapis.com/projects/991554514268/locations/global/workloadIdentityPools/sandman-github-staging/providers/sandman-hybrid-staging",
      "Unexpected staging identity provider");
    assert.equal(binding.token_url,"https://sts.googleapis.com/v1/token","Unexpected token service");
    assert.equal(binding.service_account_impersonation_url,
      "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/sandman-staging-deployer@sandman-combat-staging.iam.gserviceaccount.com:generateAccessToken",
      "Unexpected staging service account");
    // Parse the exact ADC format through the Google client without exchanging a token.
    const parsed=new GoogleAuth({scopes:["https://www.googleapis.com/auth/cloud-platform"]}).fromJSON(binding);
    assert.equal(typeof parsed.getAccessToken,"function","Google Firestore cannot load the protected identity");
  }
  const authToken=process.env.HONOR_STAGING_PUBLISHER_TOKEN ||
    (process.argv[2]==="--verify-hosting"?"non-live-smoke-test":null);
  assert.ok(authToken,"Protected staging Firebase Auth access token missing");
  app=initializeApp({projectId:project,credential:{getAccessToken:async()=>({access_token:authToken,expires_in:900})}});
  auth=getAuth(app);
  db=new Firestore({projectId:project});
}
async function browserSetup() {
  try {
    stage="read staging safety marker";
    const marker=JSON.parse(execFileSync("python3",["-c",boundaryReader,"/staging-environment.json"],
      {encoding:"utf-8",timeout:22000,maxBuffer:32768}));
    assert.equal(marker.projectId,project);
    assert.equal(marker.environment,"staging");
    assert.equal(marker.syntheticDataOnly,true);

    stage="read staging Firebase config";
    const text=execFileSync("python3",["-c",boundaryReader,"/assets/js/runtime-environment.js"],
      {encoding:"utf-8",timeout:22000,maxBuffer:32768});
    assert.match(text,/runtimeEnvironment\s*=\s*"staging"/);
    const config=JSON.parse(text.match(/runtimeFirebaseConfig\s*=\s*Object\.freeze\((\{[\s\S]*?\})\)/)?.[1]||"null");
    assert.equal(config?.projectId,project);
    assert.match(config.apiKey,/^[A-Za-z0-9_-]{25,150}$/);
    return config.apiKey;
  } catch(error) {
    if(error.code==="ERR_ASSERTION") throw error;
    throw new Error("Unable to verify public staging safety marker or Firebase config", {cause:error});
  }
}
async function signIn(key,email,password,uid) {
  const endpoint="https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key="+encodeURIComponent(key);
  const {code,body}=await jsonPost(endpoint,{email,password,returnSecureToken:true});
  assert.equal(code,200,"Synthetic sign-in failed");
  const data=JSON.parse(Buffer.from(body.idToken.split(".")[1],"base64url"));
  assert.equal(body.localId,uid);
  assert.equal(data.sub,uid);
  assert.equal(data.aud,project);
  assert.equal(data.synthetic,true);
  assert.equal(data.environment,"staging");
  return body.idToken;
}
const callableErrors=Object.fromEntries(["failed-precondition","permission-denied","unauthenticated","invalid-argument"].map(code=>{
  const err=new HttpsError(code,"Test response");
  return [code,{code:err.httpErrorCode.status,status:err.toJSON().status}];
}));
async function invoke(athleteId, token, action, extra={}, expect="ok") {
  const response=await jsonPost(caller,{data:{athleteId,action,...extra}},token);
  const target=expect==="ok"?{code:200,status:"OK"}:callableErrors[expect];
  assert.ok(target,"Unsupported callable test expectation");
  const raw=response.body.error?.status;
  const status=typeof raw==="string"&&/^[A-Z_]{1,40}$/.test(raw)?raw:
    (Object.hasOwn(response.body,"result")?"OK":"NO_CALLABLE_RESULT");
  assert.equal(response.code,target.code,
    action+" expected HTTP "+target.code+"/"+target.status+", received "+response.code+"/"+status);
  assert.equal(status,target.status,action+" expected "+target.status+", received "+status);
  return response.body.result;
}
async function lookup(id) {
  try {return await auth.getUser(id);}catch(e){if(e.code==="auth/user-not-found")return null;throw e;}
}
async function seat(key, role, track, coach) {
  const id=`${track.toUpperCase()}_STAGING_HONOR1129_${role}_${run}`;
  const email=id.toLowerCase()+"@example.invalid";
  const pw=randomBytes(25).toString("base64url")+"!8";
  const athlete=db.doc("athletes/"+id), lane=db.doc("laneSubmissions/"+id);
  assert.ok(!(await athlete.get()).exists && !(await lane.get()).exists && !(await lookup(id)));
  await auth.createUser({uid:id,email,password:pw,emailVerified:true});
  provisioned.push({id,email,athlete,lane});
  await auth.setCustomUserClaims(id,{synthetic:true,environment:"staging",honor1129Run:run});
  await athlete.create({uid:id,authUid:id,coachUid:coach,active:true,synthetic:true,syntheticDataOnly:true,honor1129Run:run,
    journey:role==="youth"?"ROAD2CHAMPION":role==="adult"?"QUEST2MASTERY":"PATH2LEGEND",profileType:role,
    primaryDiscipline:"wrestling",tier:"T2",progressionTier:"T2",stripeCount:2,xp:50,activeRankXp:50,xpStrength:0});
  return {id,athlete,lane,t:await signIn(key,email,pw,id)};
}
async function clean(f) {
  const a=await f.athlete.get(), user=await lookup(f.id);
  if(a.exists) assert.equal(a.get("honor1129Run"),run);
  if(user) assert.equal(user.email,f.email);
  if(a.exists) {
    // Source writes may exist only beneath these scratch documents.
    await db.recursiveDelete(f.lane);
    await f.athlete.delete();
  }
  if(user) await auth.deleteUser(f.id);
  assert.ok(!(await f.lane.get()).exists && !(await f.athlete.get()).exists && !(await lookup(f.id)));
}
async function coachRevision(id, key, coach, coachUid, expect=200) {
  const url=`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/laneSubmissions/${id}`;
  const mask=new URLSearchParams();
  for(const field of ["status","coachNote","reviewedAt","reviewedBy"])mask.append("updateMask.fieldPaths","\`"+key+"\`."+field);
  mask.set("currentDocument.exists","true");
  const r=await read(url+"?"+mask,{method:"PATCH",headers:{"Content-Type":"application/json",Authorization:"Bearer "+coach},
    body:JSON.stringify({fields:{[key]:{mapValue:{fields:{status:{stringValue:"needs_revision"},
    coachNote:{stringValue:"Add synthetic context"},reviewedAt:{timestampValue:new Date().toISOString()},reviewedBy:{stringValue:coachUid}}}}}})});
  assert.equal(r.status,expect,"Honor review write has incorrect live Rules decision");
}
async function checkTrack(f, role, track, coach, outsider, coachUid) {
  const {id,athlete,lane,t}=f, records=lane.collection("spartanSessions");
  await invoke(id,null,"delivery",{},"unauthenticated");
  await invoke(id,outsider,"delivery",{},"permission-denied");
  await invoke(id,t,"assign",{sessionN:1},"permission-denied");
  const preview=await invoke(id,t,"delivery",{});
  assert.equal(preview.session,null);
  if(!scheduleLive) await invoke(id,coach,"assign",{sessionN:1});
  const opened=await invoke(id,t,"delivery",{open:true});
  assert.equal(opened.session?.track,track);
  assert.equal(opened.session?.sessionN,1);
  await invoke(id,coach,"approve",{sessionN:1,revision:1,verifiedMinutes:30},"failed-precondition");
  const prior={sessionN:1,evidence:"Original synthetic workout"};
  await invoke(id,t,"submit",prior);
  assert.equal((await invoke(id,t,"submit",prior)).idempotent,true);
  await invoke(id,coach,"coach-schedule",{schedule:{kind:"custom",days:[day.format(Date.now()+86400000)]}});
  const scheduled=await invoke(id,t,"delivery");
  assert.equal(scheduled.nextSessionN,scheduleLive?2:1);
  if(scheduleLive) assert.equal(scheduled.delivery.state,"scheduled");
  await invoke(id,coach,"revision",{sessionN:1,revision:1,feedback:"Add synthetic round evidence"});
  const reopen=await invoke(id,t,"delivery",{open:true});
  assert.equal(reopen.revisionSession.evidence,prior.evidence);
  if(scheduleLive) assert.deepEqual(reopen.delivery,scheduled.delivery);
  await invoke(id,t,"submit",{sessionN:2,evidence:"Too early"},"failed-precondition");
  const corrected={...prior,revision:1,evidence:"Updated synthetic workout"};
  const one=await invoke(id,t,"submit",corrected);
  const two=await invoke(id,t,"submit",corrected);
  assert.equal(one.revision,2);
  assert.equal(two.idempotent,true);
  assert.equal((await records.doc("1").collection("revisions").get()).size,1);
  assert.equal((await records.doc("2").get()).exists,false);
  await invoke(id,t,"approve",{sessionN:1,revision:2,verifiedMinutes:30},"permission-denied");
  await invoke(id,t,"coach-schedule",{schedule:{kind:"default"}},"permission-denied");
  const policy=(await db.doc(policyPath).get()).data();
  const seg=String(policy?.honorSegment??"segment1").replace("segment","");
  assert.match(seg,/^[1-6]$/);
  const key=`HON${seg==="1"?"":seg}-001`;
  // A paused workout override must not prevent submitting already-open Honor.
  await records.doc("scheduleOverride").delete();
  await invoke(id,outsider,"honor-open",{key},"permission-denied");
  await invoke(id,t,"honor-submit",{key,body:"Cannot submit unopened",revision:0},"failed-precondition");
  assert.equal((await invoke(id,t,"honor-open",{key})).key,key);
  await invoke(id,coach,"coach-schedule",{schedule:{kind:"paused"}});
  assert.equal((await invoke(id,t,"honor-open",{key})).key,key);
  const reflection={key,body:"Original synthetic Honor",revision:0};
  assert.equal((await invoke(id,t,"honor-submit",reflection)).duplicate,false);
  assert.equal((await invoke(id,t,"honor-submit",reflection)).duplicate,true);
  await coachRevision(id,key,t,id,403);
  await coachRevision(id,key,coach,coachUid);
  await invoke(id,t,"honor-submit",{...reflection,revision:1,body:"Revised synthetic Honor"});
  assert.equal((await lane.collection("honorRevisions").doc(key+"-1").get()).get("body"),reflection.body);
  assert.equal((await lane.get()).data()?.[key]?.status,"pending");
  assert.equal((await athlete.get()).get("xp"),50);
  assert.equal((await athlete.get()).get("xpStrength"),0);
  checked.push(role);
}

function temporaryPolicy(original, now, owner) {
  assert.ok(original?.enabled!==true && !original?.honor1129TestRun,
    "The shared staging scheduler is not verifiably inactive");
  return {...(original??{}),enabled:true,enabledAt:now-14*86400000,
    honorSegment:"segment1",honor1129TestRun:owner};
}
async function enableStagingSchedule() {
  const docs=await db.collection("athletes").select("synthetic","syntheticDataOnly").limit(1001).get();
  assert.ok(docs.size>0 && docs.size<=1000 && docs.docs.every(d=>
    d.get("synthetic")===true || d.get("syntheticDataOnly")===true),
    "Could not prove every staging athlete is a synthetic record; scheduler left alone");
  const p=db.doc(policyPath), b=db.doc(rollbackPath), now=Date.now();
  await db.runTransaction(async tx=>{
    const [current,backup]=await tx.getAll(p,b);
    assert.ok(!backup.exists,"Existing staging test backup requires reconciliation; do not overwrite");
    const original=current.exists?current.data():null;
    const temporary=temporaryPolicy(original,now,run);
    tx.create(b,{original,temporary,run,project});
    tx.set(p,temporary);
  });
  assert.equal((await p.get()).get("honor1129TestRun"),run);
}
async function restoreStagingSchedule() {
  const p=db.doc(policyPath), b=db.doc(rollbackPath);
  const original=await db.runTransaction(async tx=>{
    const [current,backup]=await tx.getAll(p,b);
    if(!backup.exists){
      assert.ok(current.get("enabled")!==true && !current.get("honor1129TestRun"),
        "Scheduler is still active without this test's rollback record");
      return current.exists?current.data():null;
    }
    const saved=backup.data();
    assert.equal(saved.project,project,"Backup is not for staging");
    assert.equal(saved.run,run,"Refusing to restore another test's setting");
    assert.ok(saved.original?.enabled!==true && saved.original!==undefined,
      "Backup does not describe the original inactive setting");
    assert.ok(isDeepStrictEqual(current.data(),saved.temporary) &&
              current.get("honor1129TestRun")===run,
      "Shared setting changed during testing; refusing to overwrite concurrent edits");
    if(saved.original===null) tx.delete(p); else tx.set(p,saved.original);
    tx.delete(b);
    return saved.original;
  });
  const [after,backup]=await Promise.all([p.get(),b.get()]);
  assert.ok(!backup.exists && isDeepStrictEqual(after.exists?after.data():null, original) &&
            after.get("enabled")!==true,"Staging schedule rollback was not verified");
}
function safeCode(e){
  const code=(e.code ?? e.cause?.code ?? e.name ?? "UNKNOWN").toString();
  return /^[A-Za-z0-9_/-]{1,64}$/.test(code)?code:"UNKNOWN";
}

if(process.argv[2]==="--verify-hosting"){
  await browserSetup();
  await clients(true);
  assert.deepEqual(callableErrors["failed-precondition"],{code:400,status:"FAILED_PRECONDITION"});
  assert.deepEqual(callableErrors["permission-denied"],{code:403,status:"PERMISSION_DENIED"});
  assert.throws(()=>temporaryPolicy({enabled:true},2000000000,"8"));
  assert.deepEqual(temporaryPolicy({enabled:false,tag:"preserve"},2000000000,"8"),
    {enabled:true,tag:"preserve",enabledAt:790400000,honorSegment:"segment1",honor1129TestRun:"8"});
  await deleteApp(app);
  console.log("PASS: verified staging identity, client credentials, protocol and schedule guard");
} else {
  try {
    hardGuard();
    if(restoreOnly) {
      stage="verify hosting before fallback cleanup";
      await browserSetup();
      stage="verify or recover inactive staging scheduler";
      await clients(true);
      await restoreStagingSchedule();
      scheduleRestored=true;
      ok=true;
    } else {
      stage="verify synthetic hosting";
      const key=await browserSetup();
      stage="initialize the protected staging Firebase clients";
      await clients(true);
      stage="verify inactive staging schedule and test users";
      const oldPolicy=(await db.doc(policyPath).get()).data();
      temporaryPolicy(oldPolicy,Date.now(),run);
      const f=JSON.parse(process.env.P0_STAGING_FIXTURES||"{}");
      const co=f.roles?.coach;
      assert.match(co?.uid||"",/^staging-[a-z0-9-]+$/);
      assert.match(co?.email||"",/@example\.(?:invalid|net|com|org)$/);
      const staff=await db.doc("staff/"+co.uid).get();
      assert.equal(staff.get("synthetic"),true);
      assert.equal(staff.get("role"),"coach");
      const coach=await signIn(key,co.email,process.env.P0_STAGING_PASSWORD,co.uid);
      const outsider=await signIn(key,"coach.outsider@example.invalid",process.env.P0_STAGING_PASSWORD,"staging-outsider-coach");
      const tracks=[];
      for(const [role,track] of [["youth","f8"],["teen","f4"],["adult","f4"]]){
        stage="prepare disposable staging account "+role;
        tracks.push({role,track,seat:await seat(key,role,track,co.uid)});
      }
      stage="enable temporary staging-only schedule with atomic backup";
      await enableStagingSchedule();
      scheduleLive=true;
      for(const row of tracks){
        stage="signed-in scheduled staging acceptance "+row.role;
        await checkTrack(row.seat,row.role,row.track,coach,outsider,co.uid);
      }
      ok=true;
    }
  } catch(e) {
    console.error("Staging acceptance stopped at",stage);
    console.error("Failure code:",safeCode(e));
    if(e.code==="ERR_ASSERTION")console.error(e.message.split("\n")[0]);
    process.exitCode=1;
  } finally {
    if(db && !restoreOnly){
      try { await restoreStagingSchedule();scheduleRestored=true; }
      catch(e){console.error("Staging scheduler rollback not verified:",safeCode(e));process.exitCode=1;}
    }
    const cleanup=(await Promise.allSettled(provisioned.map(clean))).every(x=>x.status==="fulfilled");
    if(app)await deleteApp(app);
    const passed=ok&&cleanup&&scheduleRestored;
    if(receipt)await writeFile(receipt,JSON.stringify({status:passed?(restoreOnly?"PASS_STAGING_SCHEDULE_RESTORED":"PASS_AUTHENTICATED_STAGING"):"STOP_NO_RETRY",
      project,source:candidate,run,stage,checked,cleanup,scheduleLive,scheduleRestored,
      temporaryStagingActivation:scheduleLive,productionTouched:false},null,2)+"\n");
    if(!passed)process.exitCode=1;
  }
}
