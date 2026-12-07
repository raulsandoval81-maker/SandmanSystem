import {randomBytes} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const project='sandman-combat-staging';
const repo='raulsandoval81-maker/SandmanSystem';
const workflow=repo+'/.github/workflows/staging-exact-sha-release.yml@refs/heads/main';
const require=(ok)=>{if(!ok)throw Error('Staging fixture guard failed');};
const id=process.env.GITHUB_RUN_ID||'';
const token=process.env.SANDMAN_STAGING_ACCESS_TOKEN;
const mode=process.env.FIXTURE_APPROVAL==='APPROVE_1083_BOARD'?'leaderboard':'shortcuts';
const uid='F4_STAGING_SHORTCUTS_1083_'+id;
const email=uid.toLowerCase()+'@example.invalid';
const name='Synthetic Athlete Shortcuts '+id;
let scratch;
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
    ['APPROVE_1083_ONE_TEMP_STAGING_ATHLETE','APPROVE_1083_BOARD'].includes(process.env.FIXTURE_APPROVAL) && token);
  stage='verify and extract exact #1083 candidate';
  const sha='bc32a3bfdf33ce3ed23fdfc9e8d7f397f2529405';
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:90000}).trim();
  git('fetch','--no-tags','--depth=1','origin',sha);
  require(git('rev-parse','FETCH_HEAD')===sha);
  require(git('rev-parse','FETCH_HEAD^{tree}')==='25feeee2aade927bbc10d0f48885186308d1c8fc');
  scratch=mkdtempSync(join(tmpdir(),'athlete-shortcuts-1083-'));
  const archive=join(scratch,'public.tar');
  const candidate=join(scratch,'candidate');
  mkdirSync(candidate);
  git('archive','--output',archive,sha,'public/');
  execFileSync('tar',['-xf',archive,'-C',candidate],{timeout:90000});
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
  await auth.setCustomUserClaims(uid,{synthetic:true,environment:'staging',shortcutsFixtureRun:id});
  stage='create isolated Wrestling test record';
  recordStarted=true;
  await ref.create({synthetic:true,syntheticDataOnly:true,shortcutsFixtureRun:id,authUid:uid,uid,
    name,fullName:name,active:true,status:'active',rosterStatus:'active',profileType:'teen',
    locationId:'santa-ynez-valley',academyId:'staging-academy',

      journey:'path2legend',programTrack:'path2legend',track:'path2legend',trackCode:'path2legend-wrestling',primaryDiscipline:'wrestling',
      discipline:'wrestling',disciplineIds:['wrestling'],
      tier:'T2',rank:'Hero',rankName:'Hero',xp:0,xpCap:2400,stripeCount:0,
      disciplines:{wrestling:{state:'active',trackCode:'path2legend-wrestling',journey:'path2legend',programTrack:'path2legend',track:'path2legend',tier:'T2',rankName:'Hero',xp:0,xpCap:2400,stripeCount:0}}
  });

  console.log('PASS: one temporary test athlete created in staging only');
  stage='signed-in browser acceptance';
  // The browser process receives only the synthetic password and read-only browser configuration.
  const env=Object.fromEntries(['PATH','HOME','TMPDIR','RUNNER_TEMP','GITHUB_REPOSITORY','GITHUB_WORKFLOW_REF',
    'GITHUB_EVENT_NAME','GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT','CONFIRM_PROJECT','CONFIRM_SHA','GITHUB_SHA','P0_PLAYWRIGHT']
    .map(k=>[k,process.env[k]]).filter(([,v])=>v!==undefined));
  const run=spawnSync(process.execPath,['scripts/staging/athlete-shortcuts-1083-browser.mjs'],{
    timeout:120_000,stdio:'inherit',env:{...env,ATHLETE_SHORTCUTS_CANDIDATE:candidate,ATHLETE_SHORTCUTS_TEST_MODE:mode,P0_STAGING_PASSWORD:password,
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
        require(snap.get('synthetic')===true&&snap.get('shortcutsFixtureRun')===id&&snap.get('authUid')===uid);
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
  if(scratch)rmSync(scratch,{recursive:true,force:true});
}
if(!outcome||!cleaned)process.exitCode=1;
