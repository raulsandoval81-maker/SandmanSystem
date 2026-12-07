import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const project='sandman-combat-staging';
const repo='raulsandoval81-maker/SandmanSystem';
const workflow=repo+'/.github/workflows/staging-exact-sha-release.yml@refs/heads/main';
const require=(ok)=>{if(!ok)throw Error('Staging fixture guard failed');};
const id=process.env.GITHUB_RUN_ID||'';
const token=process.env.SANDMAN_STAGING_ACCESS_TOKEN;
const uid='F4_STAGING_HOME_ARSENAL_'+id;
const email=uid.toLowerCase()+'@example.invalid';
const name='Synthetic Home and Arsenal '+id;
let stage='environment guard', app, auth, db, ref, authStarted=false, recordStarted=false, session, sessionStarted=false, outcome=false, cleaned=false;

const lookupUser=async()=>{
  try{return await auth.getUser(uid);}
  catch(err){if(err.code==='auth/user-not-found')return null;throw err;}
};

try{
  require(process.env.GITHUB_REPOSITORY===repo && process.env.GITHUB_WORKFLOW_REF===workflow &&
    process.env.GITHUB_REF==='refs/heads/main' && process.env.GITHUB_EVENT_NAME==='workflow_dispatch' &&
    process.env.GITHUB_RUN_ATTEMPT==='1' && /^[0-9]{6,20}$/.test(id) &&
    process.env.CONFIRM_PROJECT===project && /^[0-9a-f]{40}$/.test(process.env.CONFIRM_SHA||'') &&
    process.env.CONFIRM_SHA===process.env.GITHUB_SHA &&
    process.env.FIXTURE_APPROVAL==='APPROVE_HOME_ARSENAL_SYNTHETIC_STAGING' && token);
  stage='verify staging identity and marker';
  const {verifyStagingBoundary}=await import('../../scripts/staging/verify-staging-boundary.mjs');
  require((await verifyStagingBoundary()).projectId===project);
  const res=await fetch('https://'+project+'.web.app/staging-environment.json',{redirect:'error'});
  require(res.ok);
  const marker=await res.json();
  require(marker.projectId===project&&marker.environment==='staging'&&marker.syntheticDataOnly===true);
  const {initializeApp}=await import('firebase-admin/app');
  const {getAuth}=await import('firebase-admin/auth');
  const {Firestore}=await import('@google-cloud/firestore');
  app=initializeApp({projectId:project,credential:{getAccessToken:async()=>({access_token:token,expires_in:900})}},'home-arsenal-fixture');
  auth=getAuth(app);db=new Firestore({projectId:project});ref=db.doc('athletes/'+uid);
  session=db.doc('laneSubmissions/'+uid+'/spartanSessions/1');
  stage='check unique test identity before writes';
  require(!(await lookupUser())&&!(await ref.get()).exists&&!(await session.get()).exists);
  const password='Synthetic-'+randomBytes(24).toString('base64url');
  console.log('::add-mask::'+password);
  stage='create isolated Auth test account';
  authStarted=true;
  await auth.createUser({uid,email,password,displayName:name,emailVerified:true});
  await auth.setCustomUserClaims(uid,{synthetic:true,environment:'staging',homeArsenalFixtureRun:id});
  stage='create isolated test athlete and one unsubmitted Spartan assignment';
  recordStarted=true;
  await ref.create({synthetic:true,syntheticDataOnly:true,homeArsenalFixtureRun:id,authUid:uid,uid,
    name,fullName:name,active:true,status:'active',rosterStatus:'active',profileType:'teen',
    locationId:'santa-ynez-valley',academyId:'staging-academy',journey:'P2L',programTrack:'Path2Legend',
    trackCode:'F4',primaryDiscipline:'wrestling',discipline:'wrestling',disciplineIds:['wrestling','boxing'],
    tier:1,rank:'Warrior',rankName:'Warrior',xp:640,xpCap:1600,stripeCount:2,
    disciplines:{wrestling:{state:'active',trackCode:'F4',tier:1,rankName:'Warrior',xp:640,xpCap:1600,stripeCount:2},
      boxing:{state:'active',trackCode:'F4',tier:0,rankName:'Apprentice',xp:180,xpCap:1000,stripeCount:0}}});
  sessionStarted=true;
  await session.create({status:'assigned',track:'f4',sessionN:1,level:1,
    delivery:'coach-supervised',synthetic:true,homeArsenalFixtureRun:id});
  console.log('PASS: one temporary staging-only athlete and Spartan assignment');
  stage='signed-in browser acceptance';
  // The browser process receives only the synthetic password and read-only browser configuration.
  const env=Object.fromEntries(['PATH','HOME','TMPDIR','RUNNER_TEMP','GITHUB_REPOSITORY','GITHUB_WORKFLOW_REF',
    'GITHUB_EVENT_NAME','GITHUB_RUN_ATTEMPT','GITHUB_RUN_ID','CONFIRM_PROJECT','CONFIRM_SHA','GITHUB_SHA','P0_PLAYWRIGHT']
    .map(k=>[k,process.env[k]]).filter(([,v])=>v!==undefined));
  const run=spawnSync(process.execPath,['scripts/staging/home-arsenal-browser.mjs'],{
    timeout:120_000,stdio:'inherit',env:{...env,P0_STAGING_PASSWORD:password,
      P0_STAGING_FIXTURES:JSON.stringify({ownAthlete:uid,roles:{athlete:{uid,email}}})}});
  require(run.status===0);
  outcome=true;
}catch{console.error('HOME_ARSENAL FIXTURE STOPPED: '+stage);}
finally {
  const tasks=[];
  if(sessionStarted)tasks.push((async()=>{
    await db.runTransaction(async tx=>{
      const snap=await tx.get(session);
      if(snap.exists){
        require(snap.get('synthetic')===true&&snap.get('homeArsenalFixtureRun')===id&&snap.get('status')==='assigned');
        tx.delete(session);
      }
    });
    require(!(await session.get()).exists);
  })());
  if(recordStarted)tasks.push((async()=>{
    await db.runTransaction(async tx=>{
      const snap=await tx.get(ref);
      if(snap.exists){
        require(snap.get('synthetic')===true&&snap.get('homeArsenalFixtureRun')===id&&snap.get('authUid')===uid);
        tx.delete(ref);
      }
    });
    require(!(await ref.get()).exists);
  })());
  if(authStarted)tasks.push((async()=>{
    const account=await lookupUser();
    if(account){
      require(account.uid===uid&&account.email===email&&account.displayName===name);
      await auth.deleteUser(uid);
    }
    require(!(await lookupUser()));
  })());
  const reads=await Promise.allSettled(tasks);
  cleaned=reads.every(r=>r.status==='fulfilled');
  console.log(cleaned?(tasks.length?'PASS: temporary staging Auth, athlete record, and Spartan assignment confirmed absent':'No fixture writes attempted'):
    'STOP: temporary staging fixture cleanup could not be verified');
  if(app){const {deleteApp}=await import('firebase-admin/app');await deleteApp(app);}
  if(db)await db.terminate();
}
if(!outcome||!cleaned)process.exitCode=1;
