import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve, sep} from 'node:path';

const project='sandman-combat-staging';
const repo='raulsandoval81-maker/SandmanSystem';
const origin='https://'+project+'.web.app';
const callable='https://us-central1-'+project+'.cloudfunctions.net/getAthleteLeaderboard';
const attempt=process.env.GITHUB_RUN_ID||'';
const [bundle]=process.argv.slice(2);
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const kinds={youth:'F8',teen:'F4'};
const added=[];
const seats={};
let stage='scope verification', admin, auth, db, browser, passed=false, cleanup=true;

const lookup=async uid=>{
  try{return await auth.getUser(uid);}
  catch(e){if(e.code==='auth/user-not-found')return null;throw e;}
};

function identifiers(role) {
  const pref=kinds[role];
  const id=pref+'_STAGING_LEADERBOARD_'+attempt;
  return {id,uid:id,email:id.toLowerCase()+'@example.invalid',name:'Synthetic Leaderboard '+pref+' '+attempt,owned:true};
}

function exactScope() {
  assert(process.env.GITHUB_REPOSITORY===repo && process.env.GITHUB_REF==='refs/heads/main' &&
    process.env.GITHUB_WORKFLOW_REF===repo+'/.github/workflows/staging-exact-sha-release.yml@refs/heads/main' &&
    process.env.GITHUB_EVENT_NAME==='workflow_dispatch' && process.env.GITHUB_RUN_ATTEMPT==='1' &&
    process.env.CONFIRM_PROJECT===project && process.env.ATHLETE_OS_ACTION==='leaderboard-staging-deploy' &&
    process.env.ATHLETE_OS_RELEASE_ID==='leaderboard-1092' &&
    ['APPROVE_LEADERBOARD_STAGING_APPLICATION_AUTH_TWO_TEST_ATHLETES','APPROVE_LEADERBOARD_STAGING_615_REPAIR_ONE_ENDPOINT','APPROVE_LEADERBOARD_STAGING_619_RUNTIME_ACCOUNT_AND_ACCEPTANCE','APPROVE_LEADERBOARD_621_STAGING_BROWSER_TEST_ONLY'].includes(process.env.ATHLETE_OS_RELEASE_APPROVAL) &&
    /^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA||'') && process.env.GITHUB_SHA===process.env.ATHLETE_OS_SOURCE &&
    /^[0-9]{6,20}$/.test(attempt) && bundle && process.env.LB_HOSTING_TOKEN && process.env.LB_PRACTICE_TOKEN,
    'Wrong staging scope');
}

async function safeExisting(role, fixture, password) {
  if(!fixture||!password||!new RegExp('^'+kinds[role]+'_[A-Za-z0-9_-]{1,110}$').test(fixture.id)||
     fixture.id!==fixture.uid||!/^[-+.\w]+@example\.(invalid|com|org|net)$/.test(fixture.email)) return null;
  const [user, snap] = await Promise.all([lookup(fixture.uid), db.doc('athletes/'+fixture.id).get()]);
  const a=snap.data();
  if(!a||user?.disabled!==false||user.email!==fixture.email||!user.customClaims?.synthetic||
     user.customClaims.environment!=='staging'||a.synthetic!==true||a.syntheticDataOnly!==true||
     (a.authUid!=null&&a.authUid!==fixture.uid)||a.active===false||a.isDev===true||a.isTest===true||
     a.devMode===true||a.rosterStatus==='suspended'||/_TEST_|GHOST/i.test(fixture.id)||
     (!/^[-\w]{1,128}$/.test(a.locationId||'')&&!/^[-\w]{1,128}$/.test(a.academyId||'')))return null;
  return {id:fixture.id,uid:fixture.uid,email:fixture.email,password,owned:false};
}

async function createSeat(role) {
  const f=identifiers(role), ref=db.doc('athletes/'+f.id);
  assert(!(await lookup(f.uid))&&!(await ref.get()).exists,'Staging fixture already exists; refuse to overwrite');
  const pwd='Temp-'+randomBytes(28).toString('base64url');
  f.password=pwd;
  added.push(f);
  await auth.createUser({uid:f.uid,email:f.email,password:pwd,emailVerified:true,displayName:f.name});
  await auth.setCustomUserClaims(f.uid,{synthetic:true,environment:'staging',leaderboardRun:attempt});
  const track=role==='youth'?'zero2hero':'path2legend', rank=role==='youth'?'Shadow':'Apprentice';
  await ref.create({name:f.name,publicName:f.name,uid:f.uid,authUid:f.uid,synthetic:true,syntheticDataOnly:true,
    leaderboardRun:attempt,profileType:role,active:true,rosterStatus:'active',
    locationId:'staging-lb-'+attempt,academyId:'staging-lb',
    discipline:'wrestling',primaryDiscipline:'wrestling',disciplineIds:['wrestling'],
    track,programTrack:track,journey:track,tier:'T0',rankName:rank,
    xp:role==='youth'?7:11,lifetimeXp:role==='youth'?17:21,
    lifetimeCombatXp:5,lifetimeCombatByDiscipline:{wrestling:5},lifetimeStrengthXp:3,lifetimeHonorXp:2});
  return f;
}

async function clean(f) {
  const ref=db.doc('athletes/'+f.id);
  const results=await Promise.allSettled([
    (async()=>{
      await db.runTransaction(async tx=>{
        const snap=await tx.get(ref);
        if(snap.exists){
          const a=snap.data();
          assert(a.synthetic===true&&a.syntheticDataOnly===true&&a.leaderboardRun===attempt&&a.authUid===f.uid,
            'Refusing to remove an unverified fixture record');
          tx.delete(ref);
        }
      });
      assert(!(await ref.get()).exists,'Temporary Firestore record still exists');
    })(),
    (async()=>{
      const user=await lookup(f.uid);
      if(user){
        assert(user.uid===f.uid&&user.email===f.email&&user.displayName===f.name,'Refusing to remove an unverified Auth account');
        await auth.deleteUser(f.uid);
      }
      assert(!(await lookup(f.uid)),'Temporary Auth account still exists');
    })()
  ]);
  assert(results.every(r=>r.status==='fulfilled'),'Fixture cleanup unverified');
}

function releasePhase(phase) {
  const run=spawnSync('python3',['scripts/staging/leaderboard-1092-release.py',phase,bundle],
    {stdio:'inherit',timeout:700000});
  assert(run.status===0,'Protected release phase failed');
}

const overlayPaths=['/athletes/leaderboard/leaderboard.app.js','/athletes/leaderboard/youth/index.html',
  '/athletes/leaderboard/teen/index.html'];
const resultKeys=['board','ownLifetime','ownPosition','target','top','zone'];
const rowKeys=['displayName','isSelf','position','rank','score','stripe','tier'];

async function useBrowser(role, f, preflight=false) {
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  try{
    await ctx.route('**/*',async route=>{
      const req=route.request(), u=new URL(req.url()), method=req.method();
      if(u.origin===origin&&method==='GET'){
        let pathname=u.pathname;
        if(overlayPaths.includes(pathname) && !preflight){
          const root=resolve(bundle,'hosting-overlay');
          const file=resolve(root,pathname.slice(1));
          assert(file.startsWith(root+sep),'Overlay path escaped');
          return route.fulfill({body:await readFile(file),contentType:pathname.endsWith('.js')?'text/javascript':'text/html'});
        }
        return route.continue();
      }
      if(u.origin==='https://www.gstatic.com'&&method==='GET'&&u.pathname.startsWith('/firebasejs/10.13.1/'))return route.continue();
      if(u.origin==='https://identitytoolkit.googleapis.com'&&['OPTIONS','POST'].includes(method)&&
         ['/v1/accounts:signInWithPassword','/v1/accounts:lookup'].includes(u.pathname))return route.continue();
      if(!preflight&&req.url()===callable&&['OPTIONS','POST'].includes(method))return route.continue();
      return route.abort();
    });
    const page=await ctx.newPage();
    await page.goto(origin+'/staging-environment.json');
    const session=await page.evaluate(async ({project,email,password,uid})=>{
      const {auth}=await import('/assets/js/firebase-init.js');
      if(auth.app.options.projectId!==project) return false;
      const {signInWithEmailAndPassword}=await import('https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js');
      const {user}=await signInWithEmailAndPassword(auth,email,password);
      const {claims}=await user.getIdTokenResult();
      return user.uid===uid&&claims.aud===project&&claims.synthetic===true&&claims.environment==='staging';
    },{project,email:f.email,password:f.password,uid:f.uid});
    assert(session===true,'Approved staging sign-in or claims not verified');
    if(preflight)return;
    const wait=page.waitForResponse(r=>r.url()===callable&&r.request().method()==='POST',{timeout:28000});
    await page.goto(origin+'/athletes/leaderboard/'+role+'/index.html?athleteId='+encodeURIComponent(f.id)+'&discipline=wrestling');
    const response=await wait;
    assert(response.ok(),'Leaderboard did not respond for signed-in '+role);
    const body=(await response.json()).result;
    assert(body&&JSON.stringify(Object.keys(body).sort())===JSON.stringify(resultKeys)&&
      Array.isArray(body.top)&&body.top.length>0&&body.top.length<=8&&
      Array.isArray(body.zone)&&body.zone.length<=5&&Number.isInteger(body.ownPosition)&&
      [...body.top,...body.zone].every(row=>JSON.stringify(Object.keys(row).sort())===JSON.stringify(rowKeys)),
      'Unexpected or empty Leaderboard response shape');
    assert(!JSON.stringify(body).includes(seats[role==='youth'?'teen':'youth'].uid),'Unexpected identifier in leaderboard response');
    if(f.owned){
      assert(body.ownPosition===1&&body.top.length===1&&body.top[0].isSelf===true&&
        body.top[0].score===(role==='youth'?7:11),'Isolated synthetic standings differ');
    }
    await page.locator('#top8-list').filter({hasText:body.top[0].displayName}).waitFor({state:'visible',timeout:10000});
    for(const [selector,value,key] of [['#view-mode','overall','view'],['#rank-mode','lifetime','mode']]){
      const next=page.waitForResponse(r=> {
        if(r.url()!==callable||r.request().method()!=='POST')return false;
        return r.request().postDataJSON()?.data?.[key]===value;
      },{timeout:28000});
      await page.selectOption(selector,value);
      const testResponse=await next;
      assert(testResponse.ok(),'A view or score filter failed');
      const filtered=(await testResponse.json()).result;
      assert(filtered?.top?.length>0&&Number.isInteger(filtered.ownPosition),'Filtered standings missing');
      if(f.owned&&key==='mode'){
        assert(filtered.top.length===1&&filtered.top[0].score===(role==='youth'?17:21),'Lifetime XP differs');
      }
    }

  }finally{await ctx.close();}
}

try {
  exactScope();
  stage='preserve and qualify live staging baseline before any write';
  releasePhase('preflight');
  const {verifyStagingBoundary}=await import('../../scripts/staging/verify-staging-boundary.mjs');
  assert((await verifyStagingBoundary()).projectId===project,'Unexpected Firebase staging identity');
  const marker=await fetch(origin+'/staging-environment.json',{redirect:'error',signal:AbortSignal.timeout(15000)}).then(r=>r.json());
  assert(marker.projectId===project&&marker.environment==='staging'&&marker.syntheticDataOnly===true,'Staging marker not verified');
  const {initializeApp}=await import('firebase-admin/app');
  const {getAuth}=await import('firebase-admin/auth');
  const {Firestore}=await import('@google-cloud/firestore');
  admin=initializeApp({projectId:project,credential:{getAccessToken:async()=>({access_token:process.env.LB_HOSTING_TOKEN,expires_in:900})}});
  auth=getAuth(admin);db=new Firestore({projectId:project});
  const {chromium}=await import(process.env.LB_PLAYWRIGHT);
  browser=await chromium.launch({headless:true});

  stage='verify approved Youth and Teen sign-in or create isolated staging fixtures';
  const fixture=JSON.parse(process.env.P0_STAGING_FIXTURES||'{}');
  const old=fixture.roles?.athlete;
  const candidate=old&&fixture.ownAthlete?{id:fixture.ownAthlete,uid:old.uid,email:old.email}:null;
  for(const role of Object.keys(kinds)){
    seats[role]=await safeExisting(role,candidate,process.env.P0_STAGING_PASSWORD);
    if(seats[role]){
      try{await useBrowser(role,seats[role],true);}
      catch{seats[role]=null;}
    }
    if(!seats[role]){
      seats[role]=await createSeat(role);
      await useBrowser(role,seats[role],true);
    }
  }
  stage=process.env.ATHLETE_OS_RELEASE_APPROVAL==='APPROVE_LEADERBOARD_621_STAGING_BROWSER_TEST_ONLY'?
    'check the verified staged endpoint and enable Firebase browser sign-in without deploying source':
    process.env.ATHLETE_OS_RELEASE_APPROVAL==='APPROVE_LEADERBOARD_STAGING_619_RUNTIME_ACCOUNT_AND_ACCEPTANCE'?
    'switch only the approved staging runtime account and configure Firebase application authentication':
    process.env.ATHLETE_OS_RELEASE_APPROVAL==='APPROVE_LEADERBOARD_STAGING_615_REPAIR_ONE_ENDPOINT'?
    'repair only the pinned failed callable and configure Firebase application authentication':
    'create only the pinned callable and configure Firebase application authentication';
  releasePhase('create');
  stage='verify signed-out rejection and signed-in browser behavior';
  const signedOut=await fetch(callable,{method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
    headers:{'Content-Type':'application/json'},body:'{"data":{}}'});
  assert(signedOut.status===401&&(await signedOut.json()).error?.status==='UNAUTHENTICATED',
    'Signed-out request did not reach Firebase application authentication');
  for(const role of Object.keys(kinds))await useBrowser(role,seats[role]);
  passed=true;
}catch{ console.error('STOP_NO_RETRY: '+stage); }
finally {
  const outcomes=await Promise.allSettled(added.map(clean));
  cleanup=outcomes.every(x=>x.status==='fulfilled');
  console.log(cleanup?'PASS: any temporary staging Auth and athlete records were verified absent':'STOP: temporary fixture cleanup not verified');
  if(browser)await browser.close();
  if(db)await db.terminate();
  if(admin){const {deleteApp}=await import('firebase-admin/app');await deleteApp(admin);}
}
if(!passed||!cleanup)process.exit(1);
await writeFile('leaderboard-staging-acceptance.json',JSON.stringify({project,run:attempt,source:process.env.GITHUB_SHA,
  signedOutDenied:true,youth:true,teen:true,cleanupVerified:true}),{flag:'wx'});
console.log('PASS: signed-out rejection and signed-in staging Youth and Teen board checks');
if(['APPROVE_LEADERBOARD_STAGING_619_RUNTIME_ACCOUNT_AND_ACCEPTANCE','APPROVE_LEADERBOARD_621_STAGING_BROWSER_TEST_ONLY'].includes(process.env.ATHLETE_OS_RELEASE_APPROVAL)){
  console.log('PASS_STAGING_RUNTIME_RESUME: approved account and signed-in checks verified; no Hosting publish');
}else releasePhase('publish');
