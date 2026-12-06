import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { Firestore } from "@google-cloud/firestore";
import { verifyStagingBoundary } from "../../scripts/staging/verify-staging-boundary.mjs";

const project="sandman-combat-staging",id=process.env.GITHUB_RUN_ID||"",token=process.env.SANDMAN_STAGING_ACCESS_TOKEN;
const check=(ok)=>{if(!ok)throw Error("Guard failed");};
let step="environment guard", app, userCreated=false, recordCreated=false, ref, auth, db, result=false, cleanupOk=false;
try{
  check(process.env.GITHUB_REPOSITORY==="raulsandoval81-maker/SandmanSystem" &&
    process.env.GITHUB_WORKFLOW_REF==="raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main" &&
    process.env.GITHUB_RUN_ATTEMPT==="1" && /^[0-9]{6,20}$/.test(id) &&
    process.env.FIXTURE_APPROVAL==="APPROVE_ARSENAL_STAGING_ONE_EPHEMERAL_TEEN" && token);
  check((await verifyStagingBoundary()).projectId===project);
  const marker=await (await fetch("https://"+project+".web.app/staging-environment.json",{redirect:"error"})).json();
  check(marker.projectId===project&&marker.environment==="staging"&&marker.syntheticDataOnly===true);
  const uid="F4_STAGING_ARSENAL_"+id;
  const email=uid.toLowerCase()+"@example.invalid";
  const password="Synthetic-"+randomBytes(24).toString("base64url");
  console.log("::add-mask::"+password);
  app=initializeApp({projectId:project,credential:{getAccessToken:async()=>({access_token:token,expires_in:900})}},"arsenal-stage-fixture");
  auth=getAuth(app);
  db=new Firestore({projectId:project});
  ref=db.doc("athletes/"+uid);
  step="check the unique synthetic namespace";
  try{await auth.getUser(uid);throw Error("Existing Auth user");}
  catch(e){check(e.code==="auth/user-not-found");}
  check(!(await ref.get()).exists);
  step="create isolated Auth fixture";
  await auth.createUser({uid,email,password,emailVerified:true,displayName:"Synthetic Arsenal Teen"});
  userCreated=true;
  await auth.setCustomUserClaims(uid,{synthetic:true,environment:"staging",arsenalFixtureRun:id});
  step="create isolated athlete fixture";
  await ref.create({
    synthetic:true,syntheticDataOnly:true,arsenalFixtureRun:id,authUid:uid,uid,
    name:"Synthetic Arsenal Teen",fullName:"Synthetic Arsenal Teen",
    active:true,rosterStatus:"active",status:"active",locationId:"santa-ynez-valley",academyId:"staging-academy",
    profileType:"teen",journey:"P2L",programTrack:"Path2Legend",trackCode:"F4",
    primaryDiscipline:"wrestling",discipline:"wrestling",disciplineIds:["wrestling","boxing"],
    rank:"Warrior",rankName:"Warrior",tier:1,xp:640,xpCap:1600,stripeCount:2,
    disciplines:{
      wrestling:{state:"active",trackCode:"F4",rankName:"Warrior",tier:1,xp:640,xpCap:1600,stripeCount:2},
      boxing:{state:"active",trackCode:"F4",rankName:"Apprentice",tier:0,xp:180,xpCap:1000,stripeCount:0}
    },
  });
  recordCreated=true;
  console.log("PASS: created one isolated teen fixture in staging");
  step="run protected signed-in checks";
  const { SANDMAN_STAGING_ACCESS_TOKEN: _noAuth, GOOGLE_APPLICATION_CREDENTIALS: _noAdc, CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE: _noOverride, GOOGLE_GHA_CREDS_PATH: _noGha, ...env }=process.env;
  const ran=spawnSync(process.execPath,["scripts/staging/arsenal-pillar-authenticated-acceptance.mjs"],{
    timeout:120000,stdio:"inherit",env:{...env,P0_EPHEMERAL_ARSENAL_FIXTURE:"true",P0_STAGING_FIXTURES:JSON.stringify({ownAthlete:uid,roles:{athlete:{uid,email}}}),P0_STAGING_PASSWORD:password},
  });
  check(ran.status===0);
  result=true;
}catch{console.error("SYNTHETIC TEEN TEST STOPPED: "+step);}
finally{
  const cleanup=[];
  if(recordCreated)cleanup.push(db.runTransaction(async tx=>{
    const s=await tx.get(ref);
    if(s.exists){check(s.get("synthetic")===true&&s.get("arsenalFixtureRun")===id);tx.delete(ref);}
  }).then(async()=>check(!(await ref.get()).exists)));
  if(userCreated)cleanup.push((async()=>{
    const uid="F4_STAGING_ARSENAL_"+id;
    await auth.deleteUser(uid);
    try{await auth.getUser(uid);throw Error("User remains");}catch(e){check(e.code==="auth/user-not-found");}
  })());
  const results=await Promise.allSettled(cleanup);
  cleanupOk=results.every(x=>x.status==="fulfilled");
  console.log(cleanupOk?(cleanup.length?"PASS: temporary staging fixture cleaned up":"No fixture records were created"):"STOP: fixture cleanup could not be verified");
  if(app) await deleteApp(app);
}
if(!result||!cleanupOk)process.exitCode=1;
