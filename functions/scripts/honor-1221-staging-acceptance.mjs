import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const project = "sandman-combat-staging";
const owner = "raulsandoval81@gmail.com";
const endpoint = "https://us-central1-sandman-combat-staging.cloudfunctions.net/xpHttp";
const cf = "https://cloudfunctions.googleapis.com/v2/projects/sandman-combat-staging/locations/us-central1/functions/xpHttp";
const markerUrl = "https://sandman-combat-staging.web.app/staging-environment.json";
const key = "HON-003";
const kind = "HONOR_RECONCILE_EXISTING";
const jobUrl = "https://cloudscheduler.googleapis.com/v1/projects/sandman-combat-staging/locations/us-central1/jobs/firebase-schedule-stagingSessionAutoAwards-us-central1";
export function requireAcceptanceJournal(journal, revision) {
  assert(Array.isArray(journal) && journal.length >= 3);
  assert(journal.every(row=>row.project===project && row.candidate==="91987c097e527c7c56e9010136fc2230b32ce410"));
  assert.equal(journal.at(-2)?.stage,"HONOR_STAGING_BACKEND_BYTES_VERIFIED");
  assert.equal(journal.at(-2)?.revision,revision);
  assert.equal(journal.at(-1)?.stage,"START_HONOR_SYNTHETIC_ACCEPTANCE");
  assert(!journal.slice(0,-1).some(row=>row.stage==="START_HONOR_SYNTHETIC_ACCEPTANCE"),"Do not retry a started journal");
}

const command = (...args) => execFileSync("gcloud", args, {
  encoding:"utf8", stdio:["ignore","pipe","pipe"], timeout:20000,
}).trim();

async function call(url, { token, method = "GET", body } = {}) {
  const headers = { "Content-Type":"application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(url, {method, headers, redirect:"error", signal:AbortSignal.timeout(12000),
    body:body === undefined ? undefined : JSON.stringify(body)});
  return {ok:response.ok,status:response.status, body:await response.json()};
}

async function main() {
  const [journalPath, reportPath]=process.argv.slice(2);
  const env=process.env;
  assert(process.argv.length===4 && journalPath.startsWith("/tmp/") && reportPath.startsWith("/tmp/"));
  assert(["HONOR_1221_STAGE_ONLY_INSTALL_AND_TEST","HONOR_1221_STAGE_ONLY_RESUME_TEST"].includes(env.HONOR_STAGE_INSTALL_PHASE));
  assert(!env.FIRESTORE_EMULATOR_HOST && !env.FIREBASE_AUTH_EMULATOR_HOST && !env.GOOGLE_APPLICATION_CREDENTIALS &&
    !env.CI && !env.GITHUB_ACTIONS && !env.CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT &&
    !env.CLOUDSDK_AUTH_ACCESS_TOKEN && !env.CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE);
  for(const envKey of ["GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT", "CLOUDSDK_CORE_PROJECT"])
    if(env[envKey]) assert.equal(env[envKey],project);
  const revision=env.HONOR_STAGE_EXPECTED_REVISION;
  assert.match(revision??"",/^xphttp-[a-z0-9-]+$/);
  const journal=readFileSync(journalPath,"utf8").trim().split("\n").map(line=>JSON.parse(line));
  requireAcceptanceJournal(journal, revision);
  const web=env.HONOR_STAGE_WEB_KEY;
  assert.match(web??"",/^AIza[A-Za-z0-9_-]{30,50}$/);

  const run=randomBytes(12).toString("hex"), uid="F4_honor1221_"+run, coach="honor1221-coach-"+run, email=coach+"@example.invalid";
  const report={status:"STOP_NO_RETRY_RECONCILE_IF_UNCERTAIN",phase:"owner-and-staging-boundary",project,revision,run,uid,coach};
  writeFileSync(reportPath,JSON.stringify(report)+"\n",{flag:"wx",mode:0o600});
  const save=()=>writeFileSync(reportPath,JSON.stringify(report,null,2)+"\n");
  assert.equal(command("auth","list","--filter=status:ACTIVE","--format=value(account)"),owner);
  const token=command("auth","print-access-token","--account="+owner);
  const identity=await call("https://www.googleapis.com/oauth2/v2/userinfo",{token});
  assert(identity.ok && identity.body.email===owner);
  const gate=await call(cf,{token}), publicMarker=await call(markerUrl), job=await call(jobUrl,{token});
  assert(gate.ok && gate.body.serviceConfig.revision===revision && gate.body.serviceConfig.allTrafficOnLatestRevision===true);
  assert(publicMarker.ok && publicMarker.body.projectId===project && publicMarker.body.syntheticDataOnly===true);
  assert(job.ok && job.body.state==="PAUSED");
  const { initializeApp, deleteApp } = await import("firebase-admin/app");
  const { getAuth } = await import("firebase-admin/auth");
  const { Firestore, Timestamp } = await import("@google-cloud/firestore");
  const { GoogleAuth, OAuth2Client } = await import("google-auth-library");
  const oauth=new OAuth2Client();
  oauth.setCredentials({access_token:token});
  const app=initializeApp({projectId:project,credential:{getAccessToken:async()=>({access_token:token,expires_in:900})}},
    "honor-1221-synthetic");
  const db=new Firestore({projectId:project,preferRest:true,auth:new GoogleAuth({authClient:oauth,projectId:project})});
  const auth=getAuth(app);
  const ownership={synthetic:true,honor1221Run:run};
  const owned=d=>d?.synthetic===true && d?.honor1221Run===run;
  const awardIdentity="lane-submission:honor:"+key;
  const receiptId=createHash("sha256").update("xp-award-v1|"+uid+"|"+awardIdentity).digest("hex").slice(0,32);
  const refs=[db.doc("staff/"+coach),db.doc("athletes/"+uid),db.doc("laneSubmissions/"+uid),
    db.doc("laneHistory/"+uid+"__"+key),db.doc("xpAwardReceipts/"+receiptId)];
  const pilot=db.doc("sessionAutoAwardSettings/staging");
  let authAttempted=false, docAttempted=false, requestUnsettled=false, success=false;
  async function verifyNoNewXp() {
    for (const coll of ["xpAwardReceipts","xpLogs","xp_logs","xp_monthly"]) {
      const q=await db.collection(coll).where("uid","==",uid).get();
      if(coll==="xpAwardReceipts") assert.deepEqual(q.docs.map(s=>s.ref.path),[refs[4].path]);
      else assert(q.empty);
    }
    for(const branch of ["months/"+new Date().toISOString().slice(0,7),"lifetime/summary"]) {
      const q=await db.collection("leaderboards/foundry4/"+branch+"/entries").where("uid","==",uid).get();
      assert(q.empty);
    }
  }

  try {
    assert(!(await pilot.get()).exists);
    assert((await db.getAll(...refs)).every(doc=>!doc.exists));
    await assert.rejects(auth.getUser(coach), {code:"auth/user-not-found"});
    await assert.rejects(auth.getUserByEmail(email), {code:"auth/user-not-found"});
    const password=randomBytes(30).toString("base64url")+"Aa1!";
    report.phase="synthetic-coach-sign-in"; save();
    authAttempted=true;
    await auth.createUser({uid:coach,email,password,emailVerified:true,displayName:"Synthetic Honor review test"});
    const signIn=await call("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key="+web,
      {method:"POST",body:{email,password,returnSecureToken:true}});
    assert(signIn.ok && signIn.body.localId===coach);
    const decoded=await auth.verifyIdToken(signIn.body.idToken);
    assert(decoded.uid===coach && decoded.aud===project);
    const when=Timestamp.now(), body="Fictional Honor test; not a real submission.";
    const seed=[
      {...ownership,role:"coach",status:"active",locationIds:[]},
      {...ownership,publicName:"Synthetic Honor test",coachUid:coach,coachIds:[coach],xp:5,activeRankXp:5},
      {...ownership,[key]:{status:"pending",lane:"honor",segmentId:"segment1",sessionN:3,submittedAt:when,body}},
      {...ownership,athleteId:uid,sourceAthleteId:uid,sourceKey:key,sourceCollection:"laneSubmissions",
       lane:"honor",segmentId:"segment1",sessionN:3,status:"closed",historyType:"submission",
       submittedAt:when,body,awardedXp:5,xpAwarded:5},
      {...ownership,uid,kind:"HONOR",awardIdentity,createdAt:when,result:{delta:5,awardedAmount:5}},
    ];
    const create=db.batch();
    refs.forEach((ref,i)=>create.create(ref,seed[i]));
    report.phase="create-synthetic-existing-receipt"; save();
    docAttempted=true;
    await create.commit();
    await verifyNoNewXp();
    report.phase="close-with-existing-five-and-replay"; save();
    const awardRequest={data:{kind,action:"closeRecordedHonorReview",uid,key}};
    const anonymous=await call(endpoint,{method:"POST",body:awardRequest});
    assert.equal(anonymous.status,401);
    async function close() {
      requestUnsettled=true;
      const response=await call(endpoint,{method:"POST",token:signIn.body.idToken,body:awardRequest});
      requestUnsettled=false;
      assert(response.ok && response.body.ok && response.body.operation===kind && response.body.newXp===0 &&
        response.body.awardedAmount===5);
      return response.body;
    }
    const before=await db.getAll(...refs);
    assert.equal((await close()).alreadyClosed,false);
    const after=await db.getAll(...refs);
    const reviewed=after[2].get(key);
    assert(reviewed.status==="closed" && reviewed.reviewedBy===coach && reviewed.awardedXp===5 &&
      reviewed.awardReceiptId===receiptId && reviewed.body===body);
    for(const n of [0,1,3,4]) {
      assert(after[n].updateTime.isEqual(before[n].updateTime));
      assert.deepEqual(after[n].data(),before[n].data());
    }
    assert.equal((await close()).alreadyClosed,true);
    assert((await refs[2].get()).updateTime.isEqual(after[2].updateTime));
    await verifyNoNewXp();
    assert(!(await pilot.get()).exists);
    success=true;
  } finally {
    try {
      if(!success) report.failurePhase=report.phase;
      report.phase="verify-fixture-cleanup"; save();
      if(requestUnsettled) throw new Error("Uncertain in-flight request");
      if(docAttempted) {
        const found=await db.getAll(...refs);
        assert(found.every(s=>!s.exists || owned(s.data())));
        if(found[4].exists) await verifyNoNewXp();
        const cleanup=db.batch();
        for(const s of found) if(s.exists) cleanup.delete(s.ref,{lastUpdateTime:s.updateTime});
        await cleanup.commit();
        assert((await db.getAll(...refs)).every(s=>!s.exists));
      }
      if(authAttempted) {
        let user;
        try { user=await auth.getUser(coach); } catch(e) { if(e?.code!=="auth/user-not-found") throw e; }
        if(user) {
          assert(user.email===email && user.displayName==="Synthetic Honor review test");
          await auth.deleteUser(coach);
        }
        await assert.rejects(auth.getUser(coach),{code:"auth/user-not-found"});
      }
      const current=await call(jobUrl,{token});
      assert(current.ok && current.body.state==="PAUSED" && !(await pilot.get()).exists);
      report.status=success?"PASS_EXISTING_FIVE_XP_NO_NEW_AWARD_AND_CLEAN":"STOP_TEST_FAILED_CLEANUP_VERIFIED";
    } finally {
      save();
      await db.terminate();
      await deleteApp(app);
    }
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  main().catch(()=>{ process.exitCode=1; });
}
