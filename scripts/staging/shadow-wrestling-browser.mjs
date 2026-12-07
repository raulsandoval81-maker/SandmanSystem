import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const project = 'sandman-combat-staging', origin = 'https://'+project+'.web.app';
const overlay = {
  "/athletes/shadow-trainer/pilot-combat-lock-v1.js": "1ce13c968b889a0d0b2834457ef48116c79295e8",
  "/athletes/shadow-trainer/pilot-timer-v1.css": "b11d5dabbaa206c9e20f945d7e9ce7bffd3a570b",
  "/athletes/shadow-trainer/pilot-timer-v1.js": "78672b32a6c957fe74d82c5676f284d58d94884e",
  "/assets/js/athlete-shadow-route.js": "d1e218e12e704409a0be97eeeb7598d338fdcd7c",
  "/athletes/arsenal/combat/index.html": "c561ec9cdea3e2601a462f109c22923050217a71",
  "/athletes/arsenal/combat/p2l/boxing/index.html": "49fe56926302cec8279360f5349b12dd22ddc4dc",
  "/athletes/arsenal/combat/p2l/kickboxing/index.html": "3a2995b3ef91b630223784358f5ef69e262511b2",
  "/athletes/shadow-trainer/auth-context.js": "577ddc0c4103f0e7ef7a5da681b6903c62778b23",
  "/athletes/shadow-trainer/bootstrap.js": "a8ddb7c89635d5bb4a2767b44482aa962dc90681",
  "/athletes/shadow-trainer/combat-entry.js": "224e1ff5960499552da66a2843b181b20d1d79fb",
  "/athletes/shadow-trainer/index.html": "e7a3a1f15ce1052840ad84523929281bc53ba38c",
  "/athletes/arsenal/combat/p2l/wrestling/index.html": "61b3b19831f8ed9ea30af87812fd2e23d98d4562",
  "/athletes/arsenal/combat/z2h/wrestling/index.html": "2ec6d2924a36c66475d3c565a0c12ff02c5838de"
};
// Legacy timer assets remain out of the expanded pilot.
for (const path of ["/lab/timer-engine/ui/athlete/sandman-timer-mobile.css","/lab/timer-engine/ui/athlete/sandman-timer-mobile.js","/assets/js/combat-lock.js","/lab/timer-engine/ui/athlete/sandman-timer-mobile.html"]) {
  assert.equal(Object.hasOwn(overlay, path), false, 'Legacy Wrestling asset must stay out of pilot: '+path);
}
const base = '/athletes/arsenal/combat';
const pages = {
  [base+'/']: base+'/index.html',
  '/athletes/shadow-trainer/': '/athletes/shadow-trainer/index.html',
};
const source = new Map(Object.entries(overlay).map(([path, expected])=>{
  const content = readFileSync('public'+path);
  assert.equal(createHash('sha1').update('blob '+content.length+'\0').update(content).digest('hex'), expected, path);
  return [path, content];
}));
console.log('PASS: exact 13-file Wrestling candidate and regression overlay verified');
if (process.argv[2]==='--verify') process.exit(0);
let stage = 'configured synthetic staging fixture', browser;
try {
  assert.equal(process.env.GITHUB_REPOSITORY, 'raulsandoval81-maker/SandmanSystem');
  assert.equal(process.env.GITHUB_WORKFLOW_REF, 'raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main');
  assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
  assert.equal(process.env.CONFIRM_PROJECT,project);
  assert.equal(process.env.CONFIRM_SHA,process.env.GITHUB_SHA);
  const f=JSON.parse(process.env.P0_STAGING_FIXTURES||'{}'), test=f.roles?.athlete;
  const own=f.ownAthlete, password=process.env.P0_STAGING_PASSWORD;
  const journey = process.env.SHADOW_WRESTLING_TEST_JOURNEY;
  assert.ok(['path2legend','road2champion'].includes(journey));
  const syntheticId = /^(?:staging-[\w-]+|F[48]_STAGING_[A-Z0-9_]+)$/;
  assert.ok(syntheticId.test(own||'') && syntheticId.test(test?.uid||'') &&
    /^[^@\s]+@example\.(?:com|net|org|invalid)$/.test(test?.email||'') && password);
  const res=await fetch(origin+'/staging-environment.json',{redirect:'error'});
  assert.ok(res.ok);
  const marker=await res.json();
  assert.ok(marker.projectId===project&&marker.environment==='staging'&&marker.syntheticDataOnly===true);

  const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
  browser=await chromium.launch({headless:true});
  const setup=async()=>{
    const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
    await ctx.route('**/*', async route=>{
      const req=route.request(), u=new URL(req.url()), method=req.method();
      const read=['GET','HEAD'].includes(method);
      if (u.origin===origin && read){
        const path=pages[u.pathname]||u.pathname, bytes=source.get(path);
        if (!bytes) return route.continue();
        const contentType=path.endsWith('.html')?'text/html; charset=utf-8':path.endsWith('.css')?'text/css':'text/javascript';
        return route.fulfill({status:200,contentType,body:bytes});
      }
      if(u.origin==='https://www.gstatic.com' && read) return route.continue();
      if(u.origin==='https://identitytoolkit.googleapis.com' && method==='POST' &&
        ['/v1/accounts:signInWithPassword','/v1/accounts:lookup'].includes(u.pathname))return route.continue();
      if(u.origin==='https://securetoken.googleapis.com' && method==='POST' && u.pathname==='/v1/token')return route.continue();
      if(u.origin==='https://firestore.googleapis.com'){
        const db='projects/'+project+'/databases/(default)';
        if (u.pathname==='/google.firestore.v1.Firestore/Listen/channel' && (read||method==='POST') &&
          u.searchParams.get('database')===db) return route.continue();
        if (read && u.pathname.startsWith('/v1/'+db+'/')) return route.continue();
      }
      return route.abort();
    });
    return ctx;
  };
  stage='signed-out view';
  let ctx=await setup(), page=await ctx.newPage();
  await page.goto(origin+'/athletes/shadow-trainer/?discipline=boxing');
  await page.getByText('Sign in to Athlete OS to open your assigned trainer.',{exact:true}).waitFor();
  assert.equal(await page.locator('.training-app').isVisible(),false);
  await ctx.close();

  stage='synthetic staging sign-in and ownership';
  ctx=await setup();page=await ctx.newPage();
  await page.goto(origin+'/staging-environment.json');
  assert.equal(new URL(page.url()).origin,origin);
  const record=await page.evaluate(async ({project,test,password,own})=>{
    const {auth}=await import('/assets/js/firebase-init.js');
    if(auth.app.options.projectId!==project) return null;
    const {signInWithEmailAndPassword}=await import('https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js');
    const {user}=await signInWithEmailAndPassword(auth,test.email,password);
    const {claims}=await user.getIdTokenResult();
    if(claims.aud!==project||claims.synthetic!==true||user.uid!==test.uid)return null;
    const {resolveSignedInSelfAthlete}=await import('/assets/js/athlete-dashboard-data.js');
    const {athleteId,athlete}=await resolveSignedInSelfAthlete();
    if(athleteId!==own||!athlete)return null;
    return {id:athleteId,primary:athlete.primaryDiscipline??athlete.discipline??athlete.art??athlete.sport,tier:athlete.tier??athlete.currentTier??athlete.curriculumTier??athlete.progressionTier??athlete.tierCode,
      ids:athlete.disciplineIds,disciplines:Object.fromEntries(Object.entries(athlete.disciplines||{}).map(([sport,d])=>
        [sport,d?.tier??d?.currentTier??d?.curriculumTier??d?.progressionTier??d?.tierCode]))};
  },{project,test,password,own});
  assert.ok(record);
  stage='synthetic fixture discipline and journey';
  const older = journey === 'path2legend';
  assert.match(record.id, older ? /^F4_STAGING_/ : /^F8_STAGING_/);
  const { normalizeDisciplineId: normalize } = await import('../../public/assets/js/discipline-policy.js');
  const programs=older
    ? [['boxing','Boxing',/Straight Shots/],['muay-thai','Muay Thai',/Close Range/],['wrestling','Wrestling',/Discipline \+ Footwork/]]
    : [['wrestling','Wrestling',/Discipline \+ Footwork/]];
  const assignedTiers = older ? {'boxing':1,'muay-thai':0,'wrestling':2} : {'wrestling':1};
  assert.ok(programs.every(([s])=>record.ids?.map(normalize).includes(s)));
  const tier=(s)=>{
    const value=normalize(record.primary)===s?record.tier:Object.entries(record.disciplines).find(([k])=>normalize(k)===s)?.[1];
    const match=String(value??'').match(/^(?:t)?([0-4])$/i);
    assert.ok(match);
    assert.equal(Number(match[1]),assignedTiers[s]);
    return Number(match[1]);
  };
  const ranks=older ? ['Apprentice','Warrior','Hero','Veteran','Legend'] : ['Shadow','Prospect','Competitor','Contender','Champion'];
  for(const [id, name, cue] of programs) {
    const dest=new URL(base+'/',origin);dest.searchParams.set('id',record.id);dest.searchParams.set('discipline',id);
    stage=name+': open Combat page';
    await page.goto(dest.href);
    const combatPage=base+(older?'/p2l/':'/z2h/')+(id==='muay-thai'?'kickboxing':id)+'/index.html';
    stage=name+': reach its Combat page with the unchanged athlete ID';
    await page.waitForURL(u=>u.origin===origin&&u.pathname===combatPage&&
      u.searchParams.get('id')===record.id&&u.searchParams.get('discipline')===id);
    stage=name+': find launcher markup for the assigned discipline';
    const launcher=page.locator('#assignedShadowLauncher');
    await launcher.waitFor({state:'attached'});
    assert.equal(await launcher.getAttribute('data-discipline'),id);
    stage=name+': load the same auth and route modules as the launcher';
    const routeCheck=await page.evaluate(async ({own,id})=>{
      const {verifyShadowSelf}=await import('/athletes/shadow-trainer/auth-context.js');
      const {resolveAthleteShadowRoute}=await import('/assets/js/athlete-shadow-route.js');
      const {user,verified}=await verifyShadowSelf();
      if(!user) return 'no-user';
      if(verified?.athleteId!==own) return 'wrong-owner';
      if(!resolveAthleteShadowRoute(verified,id)) return 'unresolved-route';
      return 'verified';
    },{own:record.id,id});
    const verifyLabels=new Map([
      ['no-user','restore signed-in athlete on Combat page'],
      ['wrong-owner','verify athlete ownership on Combat page'],
      ['unresolved-route','resolve assigned discipline and tier on Combat page'],
    ]);
    stage=name+': '+(verifyLabels.get(routeCheck)||'confirm canonical launcher eligibility');
    assert.equal(routeCheck,'verified');
    stage=name+': reveal eligible launcher';
    await launcher.waitFor({state:'visible'});
    const launch=page.getByRole('link',{name:'Open '+name+' Shadow Trainer',exact:true});
    stage=name+': find trainer launch link';
    await launch.waitFor();
    stage=name+': follow trainer launch link';
    await launch.click();
    stage=name+': reach trainer URL for assigned discipline';
    await page.waitForURL(u=>u.origin===origin&&u.pathname==='/athletes/shadow-trainer/'&&u.searchParams.get('discipline')===id);
    const rank=ranks[tier(id)];
    stage=name+': show assigned rank heading';
    await page.getByRole('heading',{name:rank+' '+name,exact:true}).waitFor();
    stage=name+': show expected warm-up cue';
    assert.match(await page.locator('#briefFocus').textContent(),cue);
    stage=name+': match assigned tier marker';
    assert.equal(await page.locator('body').getAttribute('data-assigned-tier'),'t'+tier(id));
    assert.equal(await page.locator('body').getAttribute('data-assigned-journey'),journey);
    if (id==='wrestling') {
      stage=name+': retain the expected journey round and recovery pace';
      assert.equal((await page.locator('#briefRounds').textContent())?.trim(),'10');
      assert.equal((await page.locator('#briefRecovery').textContent())?.trim(),older?'01:00':'00:45');
      assert.equal((await page.locator('#briefDuration').textContent())?.trim(),older?'30:05':'17:35');
    }
    stage=name+': start session';
    await page.getByRole('button',{name:'Start session',exact:true}).click();
    stage=name+': enter active round';
    await page.locator('body[data-training-state=working]').waitFor();
    stage=name+': show active coaching cue';
    assert.ok((await page.locator('#coachingCue').textContent()).trim());
    stage=name+': stop session';
    await page.getByRole('button',{name:'Stop',exact:true}).click();
    stage=name+': show finish screen';
    await page.locator('#shadowFinish').waitFor();
    console.log('PASS: '+name+' Combat entry, '+rank+' cues, live round and finish');
  }
  console.log('PASS: signed-in exact overlay; no Hosting deployment or athlete writes');
}catch{
  console.error('SHADOW STAGING STOPPED: '+stage);process.exitCode=1;
}finally{if(browser)await browser.close();}
