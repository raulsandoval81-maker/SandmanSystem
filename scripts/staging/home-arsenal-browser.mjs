import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const project = 'sandman-combat-staging', origin = 'https://'+project+'.web.app';
const overlay = {
  "/assets/js/athlete-honor-card-context.js": "95656bb1f94d7dc07acb26563fb29dd97fc6594c",
  "/assets/js/challenge-block-client.js": "94bf571cfb21f6a7504f525696e5a2fdee71fa69",
  "/athletes/arsenal/arsenal.app.js": "979c061e8c09d3f2b5a500013f9293bacb977142",
  "/athletes/arsenal/arsenal.css": "723b47f15911d33dd9887f0bfe6b4c882e29120d",
  "/athletes/arsenal/arsenal.html": "1c71392bfd7032598a01049d66f480e9ab40da49",
  "/athletes/hub/full-hub.html": "8d870e2204695ac65a29d5c9bd6c730fae7bf181",
  "/athletes/lanes/f4-conditioning/f4-conditioning.js": "28f9c8ac403ff3f32d7cf93d1518ca278a6eb190",
  "/athletes/lanes/f4-conditioning/index.html": "79ee051f1f71f15ffceba3eca004156f109804ff",
  "/athletes/leaderboard/teen/index.html": "9898626e71b1d46d82e56b16cc28f99412bbf7fb"
};
const pages = {
  '/athletes/lanes/f4-conditioning/': '/athletes/lanes/f4-conditioning/index.html',
  '/athletes/leaderboard/teen/': '/athletes/leaderboard/teen/index.html',
};
const source = new Map(Object.entries(overlay).map(([path, expected])=>{
  const content = readFileSync('public'+path);
  assert.equal(createHash('sha1').update('blob '+content.length+'\0').update(content).digest('hex'), expected, path);
  return [path, content];
}));
console.log('PASS: exact nine-file Home and Arsenal candidate overlay verified');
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
  const runId = process.env.GITHUB_RUN_ID || '';
  assert.match(runId,/^[0-9]{6,20}$/);
  const syntheticId = new RegExp('^F4_STAGING_HOME_ARSENAL_'+runId+'$');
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
      if (u.origin==='https://us-central1-'+project+'.cloudfunctions.net'
          && ['/spartanSessionCall','/challengeBlockCall'].includes(u.pathname)) {
        if (method==='OPTIONS') return route.continue();
        if (method==='POST') {
          const data=req.postDataJSON()?.data;
          if(data?.action==='load' && data?.athleteId===own) return route.continue();
        }
      }
      return route.abort();
    });
    return ctx;
  };
  stage='synthetic staging sign-in and ownership';
  const ctx=await setup(), page=await ctx.newPage();
  await page.goto(origin+'/staging-environment.json');
  const signedIn=await page.evaluate(async ({project,test,password,own})=>{
    const {auth}=await import('/assets/js/firebase-init.js');
    if(auth.app.options.projectId!==project) return false;
    const {signInWithEmailAndPassword}=await import('https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js');
    const {user}=await signInWithEmailAndPassword(auth,test.email,password);
    const {claims}=await user.getIdTokenResult();
    if(claims.aud!==project||claims.synthetic!==true||user.uid!==own) return false;
    const {resolveSignedInSelfAthlete}=await import('/assets/js/athlete-dashboard-data.js');
    const {athleteId,athlete}=await resolveSignedInSelfAthlete();
    return athleteId===own&&athlete?.synthetic===true;
  },{project,test,password,own});
  assert.equal(signedIn,true);
  stage='Home Base keeps the drawer and four read-only summaries';
  await page.goto(origin+'/athletes/hub/');
  await page.waitForURL(u=>u.origin===origin&&u.pathname==='/athletes/hub/full-hub.html'&&u.searchParams.get('id')===own);
  await page.getByText('Welcome back, Synthetic Home and Arsenal '+runId+'.',{exact:true}).waitFor();
  assert.equal(await page.locator('.athlete-journey-grid article').count(),4);
  assert.equal(await page.locator('.athlete-journey-grid a').count(),0);
  assert.equal(await page.locator('#coach-challenge-block').count(),0);
  console.log('PASS: Home Base summaries are not links');

  const goArsenal=async(sport)=>{
    await page.goto(origin+'/athletes/arsenal/?discipline='+sport);
    await page.waitForURL(u=>u.origin===origin&&u.pathname==='/athletes/arsenal/arsenal.html'&&u.searchParams.get('id')===own);
    await page.waitForFunction(sport=>{
      const href=document.querySelector('#combat-card')?.getAttribute('href');
      return href && new URL(href,location.origin).searchParams.get('discipline')===sport;
    },sport);
  };
  stage='Arsenal Boxing remains locked at Stripe 0';
  await goArsenal('boxing');
  for(const lane of ['strength','honor']){
    const card=page.locator('#'+lane+'-card');
    await card.getByText(/Earn Stripe/).waitFor();
    assert.equal(await card.getAttribute('href'),null);
  }
  stage='Arsenal Wrestling shares assigned Spartan conditioning';
  await goArsenal('wrestling');
  assert.match(await page.locator('#combat-card .pillar-progress').textContent(),/40%/);
  assert.doesNotMatch(await page.locator('.pillar-progress').allTextContents().then(rows=>rows.join(' ')),/\d\s*XP/);
  await page.getByText('Continue Spartan ›',{exact:true}).click();
  await page.waitForURL(u=>u.origin===origin&&u.pathname==='/athletes/lanes/f4-conditioning/'&&u.searchParams.get('spartan')==='assigned');
  await page.locator('#lane-root').getByText('Session Plan',{exact:true}).waitFor();
  console.log('PASS: unlocked Spartan opens the assigned session directly');

  stage='Arsenal Wrestling opens the current Character session';
  await goArsenal('wrestling');
  await page.getByText('Continue Character ›',{exact:true}).click();
  await page.waitForURL(u=>u.origin===origin&&u.pathname==='/athletes/lanes/honor/');
  console.log('PASS: unlocked Character opens Honor directly');
  stage='Coach’s Challenge Block is after the competition cards';
  await page.goto(origin+'/athletes/leaderboard/');
  await page.waitForURL(u=>u.origin===origin&&u.pathname==='/athletes/leaderboard/teen/');
  assert.equal(await page.locator('.comp-box + #coach-challenge-block').count(),1);
  console.log('PASS: Challenge Block placement verified');
  await ctx.close();
}catch(err){
  console.error('HOME AND ARSENAL STAGING STOPPED: '+stage+' ('+(err?.name||'Error')+')');
  process.exitCode=1;
}finally{
  if(browser) await browser.close();
}
