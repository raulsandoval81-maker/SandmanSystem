import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const project = 'sandman-combat-staging', origin = 'https://'+project+'.web.app';
const overlay = {
  "/assets/js/athlete-honor-card-context.js": "95656bb1f94d7dc07acb26563fb29dd97fc6594c",
  "/assets/js/challenge-block-client.js": "94bf571cfb21f6a7504f525696e5a2fdee71fa69",
  "/athletes/arsenal/arsenal.app.js": "c1146f3fd1cd9c69f3625e5fc8d6f3eaac82036c",
  "/athletes/arsenal/arsenal.css": "723b47f15911d33dd9887f0bfe6b4c882e29120d",
  "/athletes/arsenal/arsenal.html": "ad6a0e0d80c4ce21c9b7f22595726883f9eff1e5",
  "/athletes/hub/full-hub.html": "8d870e2204695ac65a29d5c9bd6c730fae7bf181",
  "/athletes/lanes/f4-conditioning/f4-conditioning.js": "337e40eaea6db1643b4498b2e00ad4c58a1c4cde",
  "/athletes/lanes/f4-conditioning/index.html": "ee3e545e60f71cd25c6fd628ca7beb3afd4cdfdf",
  "/athletes/leaderboard/teen/index.html": "9898626e71b1d46d82e56b16cc28f99412bbf7fb",
  "/assets/js/spartan-first-session.js": "d53884924de53cb39d1353edfe99a97cc0917d9e",
  "/athletes/lanes/honor/index.html": "c1d4644d5aad9de1062813729894e9f77a39c8f2",
  "/athletes/lanes/honor/honor.js": "388c696c2b2bedebebe1b913958588d74d378f31"
};
const pages = {
  '/athletes/lanes/honor/': '/athletes/lanes/honor/index.html',
  '/athletes/lanes/f4-conditioning/': '/athletes/lanes/f4-conditioning/index.html',
  '/athletes/leaderboard/teen/': '/athletes/leaderboard/teen/index.html',
};
const source = new Map(Object.entries(overlay).map(([path, expected])=>{
  const content = readFileSync('public'+path);
  assert.equal(createHash('sha1').update('blob '+content.length+'\0').update(content).digest('hex'), expected, path);
  return [path, content];
}));
console.log('PASS: exact twelve-file Honor and Arsenal browser overlay verified');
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
  const syntheticId = new RegExp('^F4_STAGING_HONOR_DIRECT_'+runId+'$');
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
  stage='Wrestling sees Spartan 1 at zero percent';
  await goArsenal('wrestling');
  const strength=page.locator('#strength-card');
  await strength.getByText('Spartan 1',{exact:true}).waitFor();
  await strength.getByText('0% of this level complete',{exact:true}).waitFor();
  await strength.getByText('Session 1 · Discipline Under Fatigue',{exact:true}).waitFor();
  stage='Session 1 opens as a read-only workout';
  await strength.getByText('Continue Session 1 ›',{exact:true}).click();
  await page.waitForURL(u=>u.origin===origin&&u.pathname==='/athletes/lanes/f4-conditioning/'&&u.searchParams.get('spartan')==='preview');
  const pane=page.locator('#lane-root');
  await pane.getByRole('heading',{name:'Discipline Under Fatigue',exact:true}).waitFor();
  assert.equal(await pane.locator('button,textarea,form').count(),0);
  console.log('PASS: eligible athlete at 0% opens Session 1 without an assignment or form');
  stage='actual signed-in Honor lesson renders from a link without an ID';
  await goArsenal('wrestling');
  await page.locator('#combat-card').getByText('40% of Warrior rank',{exact:true}).waitFor();
  await page.locator('#honor-card').getByText('Continue Session 1 ›',{exact:true}).click();
  await page.waitForURL(u=>u.origin===origin&&u.pathname==='/athletes/lanes/honor/'&&!u.searchParams.has('id'));
  const honor=page.locator('#honor-session-container');
  await honor.locator('textarea').first().waitFor({timeout:12000});
  assert.match(await honor.textContent(),/Session 1/);
  assert.equal(await page.getByText('Missing athlete id',{exact:true}).count(),0);
  console.log('PASS: Honor rendered the signed-in athlete’s Session 1 with no URL ID');
  await ctx.close();
}catch(err){
  console.error('HONOR DIRECT STAGING STOPPED: '+stage+' ('+(err?.name||'Error')+')');
  process.exitCode=1;
}finally{
  if(browser) await browser.close();
}
