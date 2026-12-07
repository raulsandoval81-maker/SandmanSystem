import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const project='sandman-combat-staging';
const repo='raulsandoval81-maker/SandmanSystem';
const workflow=repo+'/.github/workflows/staging-exact-sha-release.yml@refs/heads/main';
const require=(ok)=>{if(!ok)throw Error('Staging fixture guard failed');};
const id=process.env.GITHUB_RUN_ID||'';
const token=process.env.SANDMAN_STAGING_ACCESS_TOKEN;
const scenario=process.argv[2];
const older=scenario==='path2legend';
const uid=(older?'F4':'F8')+'_STAGING_SHADOW_WRESTLING_'+id;
const email=uid.toLowerCase()+'@example.invalid';
const name='Synthetic Shadow Trainer '+id;
let stage='environment guard', app, auth, db, ref, authStarted=false, recordStarted=false, outcome=false, cleaned=false;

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
    process.env.FIXTURE_APPROVAL==='APPROVE_SHADOW_TWO_SEQUENTIAL_TEMP_STAGING_ATHLETES' &&
    ['path2legend','road2champion'].includes(scenario) && token);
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
  app=initializeApp({projectId:project,credential:{getAccessToken:async()=>({access_token:token,expires_in:900})}},'shadow-staging-fixture');
  auth=getAuth(app);db=new Firestore({projectId:project});ref=db.doc('athletes/'+uid);
  stage='check unique test identity before writes';
  require(!(await lookupUser())&&!(await ref.get()).exists);
  const password='Synthetic-'+randomBytes(24).toString('base64url');
  console.log('::add-mask::'+password);
  stage='create isolated Auth test account';
  authStarted=true;
  await auth.createUser({uid,email,password,displayName:name,emailVerified:true});
  await auth.setCustomUserClaims(uid,{synthetic:true,environment:'staging',shadowFixtureRun:id});
  stage='create isolated Wrestling test record';
  recordStarted=true;
  await ref.create({synthetic:true,syntheticDataOnly:true,shadowFixtureRun:id,authUid:uid,uid,
    name,fullName:name,active:true,status:'active',rosterStatus:'active',profileType:older?'teen':'youth',
    locationId:'santa-ynez-valley',academyId:'staging-academy',
    ...(older ? {
      journey:'path2legend',programTrack:'path2legend',track:'path2legend',trackCode:'path2legend-wrestling',primaryDiscipline:'wrestling',
      discipline:'wrestling',disciplineIds:['boxing','muay-thai','wrestling'],
      tier:'T2',rank:'Hero',rankName:'Hero',xp:0,xpCap:2400,stripeCount:0,
      disciplines:{boxing:{state:'active',trackCode:'F4',tier:1,rankName:'Warrior',xp:0,xpCap:1600,stripeCount:0},
        'muay-thai':{state:'active',trackCode:'F4',tier:0,rankName:'Apprentice',xp:0,xpCap:1000,stripeCount:0},
        wrestling:{state:'active',trackCode:'path2legend-wrestling',journey:'path2legend',programTrack:'path2legend',track:'path2legend',tier:'T2',rankName:'Hero',xp:0,xpCap:2400,stripeCount:0}}
    } : {
      journey:'Z2H',programTrack:'Road2Champion',trackCode:'F8',primaryDiscipline:'wrestling',
      discipline:'wrestling',disciplineIds:['wrestling'],tier:1,curriculumTier:'T1',rank:'Prospect',
      rankName:'Prospect',xp:0,xpCap:1600,stripeCount:0,
      disciplines:{wrestling:{state:'active',trackCode:'F8',tier:1,rankName:'Prospect',xp:0,xpCap:1600,stripeCount:0}}
    })});

  console.log('PASS: one temporary test athlete created in staging only');
  stage='signed-in browser acceptance';
  // The browser process receives only the synthetic password and read-only browser configuration.
  const env=Object.fromEntries(['PATH','HOME','TMPDIR','RUNNER_TEMP','GITHUB_REPOSITORY','GITHUB_WORKFLOW_REF',
    'GITHUB_EVENT_NAME','GITHUB_RUN_ATTEMPT','CONFIRM_PROJECT','CONFIRM_SHA','GITHUB_SHA','P0_PLAYWRIGHT']
    .map(k=>[k,process.env[k]]).filter(([,v])=>v!==undefined));
  const run=spawnSync(process.execPath,['scripts/staging/shadow-wrestling-browser.mjs'],{
    timeout:120_000,stdio:'inherit',env:{...env,SHADOW_WRESTLING_TEST_JOURNEY:scenario,P0_STAGING_PASSWORD:password,
      P0_STAGING_FIXTURES:JSON.stringify({ownAthlete:uid,roles:{athlete:{uid,email}}})}});
  require(run.status===0);
  outcome=true;
}catch{console.error('SHADOW FIXTURE STOPPED: '+stage);}
finally {
  const tasks=[];
  if(recordStarted)tasks.push((async()=>{
    await db.runTransaction(async tx=>{
      const snap=await tx.get(ref);
      if(snap.exists){
        require(snap.get('synthetic')===true&&snap.get('shadowFixtureRun')===id&&snap.get('authUid')===uid);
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
  console.log(cleaned?(tasks.length?'PASS: temporary staging Auth account and athlete writes confirmed absent':'No fixture writes attempted'):
    'STOP: temporary staging fixture cleanup could not be verified');
  if(app){const {deleteApp}=await import('firebase-admin/app');await deleteApp(app);}
  if(db)await db.terminate();
}
if(!outcome||!cleaned)process.exitCode=1;
