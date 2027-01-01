const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');
const {chromium}=createRequire(path.join(process.env.PLAYWRIGHT_DIR,'package.json'))('playwright');
const paths=['/coaches/cards/index.html','/coaches/cards/master/index.html','/coaches/cards/youth/index.html','/coaches/cards/teen/index.html','/coaches/cards/adult/index.html','/coaches/cards/warmup/index.html'];
const extra=['wrestling','boxing','kickboxing'].flatMap(slug=>['/coaches/cards/youth/z2h-'+slug+'/index.html','/coaches/cards/teen/p2l-'+slug+'/index.html',...Array.from({length:5},(_,i)=>'/coaches/cards/teen/p2l-'+slug+'/t'+i+'/index.html')]); extra.push('/coaches/cards/mat-talk/index.html');paths.push(...extra);
const base='https://curriculum-fixture.test',root=path.resolve('public');
(async()=>{
 const browser=await chromium.launch({headless:true});let checks=0;
 try{
  for(const viewport of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}])for(const theme of ['light','dark']){
   const ctx=await browser.newContext({viewport,serviceWorkers:'block'});
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    assert.equal(req.method(),'GET');
    if(u.origin!==base)return route.abort();
    let p=u.pathname;if(p.endsWith('/'))p+='index.html';
    if(p==='/assets/js/coach-guard.js')return route.fulfill({contentType:'application/javascript',body:'export async function requireCoach(){return {scope:{locationIds:["santa-ynez-valley"]},isSystemAdmin:false}};export const coachLoginUrl=()=>"/coaches/auth/login.html";export const isCoachAuthenticationError=()=>false;'});
    if(p==='/assets/js/admin-guard.js')return route.fulfill({contentType:'application/javascript',body:'export async function requireAdmin(){return {role:"admin",status:"active"}};'});
    if(p==='/assets/js/firebase-init.js')return route.fulfill({contentType:'application/javascript',body:`
      export const functions={}, auth={currentUser:{uid:"fixture"},authStateReady:async()=>{},onAuthStateChanged:()=>()=>{}};
      export const httpsCallable=()=>async ({view,discipline,location,cardId})=>{
        if(view==="coach"&&(discipline==="boxing"||location!=="santa-ynez-valley"))throw Error("Unassigned");
        const m=await (await fetch("/assets/data/youth-"+discipline+"-placement-manifest.json")).json();
        const cards=m.placements.filter(e=>!cardId||cardId===e.cardId).map(e=>({id:e.cardId,prerequisites:[]}));
        return {data:{version:"youth-curriculum-preview-v1",cards}};
      };`});
    const f=path.join(root,p);
    if(fs.existsSync(f)&&fs.statSync(f).isFile()&&(p.endsWith('.html')||p.endsWith('.css')||p==='/coaches/_ui/coach-shell.js'||p==='/coaches/cards/youth/road2champion-placement-index.js'||p==='/assets/js/curriculum-catalog.js'||p==='/coaches/cards/curriculum-location.js'||p==='/coaches/execution/session-builder/session-entry-policy.js'||p==='/admin/curriculum/curriculum.js'||p==='/assets/js/admin-nav.js'||p.endsWith('-placement-manifest.json')||['/assets/js/youth-instruction.js','/assets/data/youth-instruction-v3.json'].includes(p)))
     return route.fulfill({contentType:p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':p.endsWith('.json')?'application/json':'text/html',body:fs.readFileSync(f)});
    if(p.endsWith('.js'))return route.fulfill({contentType:'application/javascript',body:'// no external service access'});
    return route.fulfill({status:404,body:'isolated fixture'});
   });
   const page=await ctx.newPage();
   await page.addInitScript(t=>{
    localStorage.setItem('coachHubTheme',t);
    localStorage.setItem('sandman_clipboard_filter_v1',JSON.stringify({discipline:'muay-thai',journey:'p2l'}));
    localStorage.setItem('sandmanMasterQueue',JSON.stringify([{title:'Synthetic reference card',href:'/fixture'}]));
   },theme);
   for(const route of paths){
    await page.goto(base+route);
    await page.locator('.coach-shell__main').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
    assert.equal(await page.locator('main h1').count(),1,route);
    assert.equal(await page.locator('main .curriculum-heading .curriculum-back').isVisible(),true,route);
    assert.equal(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+2),true,route+' '+viewport.width);
    if([paths[0],paths[1],paths[2],paths[3],paths[4]].includes(route)){
     await page.locator('#curriculumScopeLabel').filter({hasText:'Santa Ynez Valley'}).waitFor();
     assert.equal(await page.locator('[data-catalog-journey="Q2M"]:visible,[data-catalog-program="adult-q2m-mma"]:visible').count(),0);
     assert.equal(await page.locator('[data-catalog-program="youth-z2h-boxing"]:visible,[data-catalog-program="teen-p2l-muay-thai"]:visible').count(),0);
     if(route===paths[1])assert.equal(await page.locator('.curriculum-card-grid .item:visible').count(),4);
     if(route===paths[2]||route===paths[3])assert.equal(await page.locator('article[data-catalog-program]:visible').count(),2);
    }
    if(route===paths[0]){
     assert.equal(await page.locator('.curriculum-feature a').getAttribute('href'),'/coaches/cards/master/index.html');
     assert.equal(await page.locator('main a[href="/coaches/cards/shared/index.html"]').count(),0);
    }
    if(route===paths[1]){
     const active=page.locator('.curriculum-card-grid [data-journey="p2l"][data-discipline="kickboxing"]');
     assert.equal(await active.count(),1);
     assert.equal(await active.isVisible(),false,'an active Clipboard filter cannot expose an unassigned program');
     assert.equal(await active.evaluate(e=>e.classList.contains('active-session')),true);
     const dormant=page.locator('.curriculum-card-grid [data-journey="p2l"][data-discipline="wrestling"] a');
     assert.equal(await dormant.getAttribute('data-session-locked'),'1');
     const legacy=page.locator('details.reference').filter({hasText:'Legacy session mix'});
     await legacy.locator('summary').click();
     assert.match(await page.locator('#mixList').innerText(),/Synthetic reference card/);
     assert.equal(await page.getByRole('button',{name:'Run',exact:true}).isVisible(),true);
    }
    if(route.includes('/youth/z2h-')){
     if(route.includes('z2h-boxing')){
      await page.getByText('Approved placement index is temporarily unavailable.').waitFor();
      assert.equal(await page.locator('.placement-card').count(),0);
      checks++;
      continue;
     }
     await page.locator('.placement-section').first().waitFor();
     assert.equal(await page.locator('.placement-section').count(),6,route);
     assert.deepEqual(await page.locator('.placement-section').evaluateAll(xs=>xs.map(x=>x.querySelectorAll('.placement-card').length)),[17,20,23,25,29,7]);
     const expected=['Shadow' ,'Prospect','Competitor','Contender','Champion'];
     for(let i=0;i<5;i++)assert.match(await page.locator('.placement-summary').nth(i).innerText(),new RegExp('^'+expected[i]+' —'));
     await page.locator('.placement-summary').first().click();
     assert.equal(await page.locator('.placement-card').first().isVisible(),true);
     assert.equal(await page.locator('[data-legacy-base],.legacy-reference').count(),0);
    }
    if(route.includes('/teen/p2l-')&&!/\/t[0-4]\//.test(route)){
     assert.equal(await page.locator('.rank-entry').count(),5);
     assert.match(await page.locator('.rank-title').last().innerText(),/^Legend ·/);
    }
    if(extra.includes(route)){
     const selector=route.includes('/youth/')?'.placement-card strong':route.includes('/mat-talk/')?'.mat-tile h3':/\/t[0-4]\//.test(route)?'.placement-card strong':'.rank-title';
     const contrast=await page.locator(selector).first().evaluate(el=>{
      const rgb=v=>v.match(/[\d.]+/g).slice(0,3).map(Number);
      const lum=c=>rgb(c).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
      let bg=el;while(bg&&getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;
      const a=lum(getComputedStyle(el).color),b=lum(getComputedStyle(bg).backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
     });
     assert.ok(contrast>=4.5,route+' contrast '+contrast);
     assert.equal(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+2),true,route+' open content '+viewport.width);
    }
    checks++;
   }
   await page.goto(base+'/admin/curriculum/');
   await page.getByRole('button',{name:'Open disciplines'}).first().waitFor();
   assert.equal(await page.getByRole('button',{name:'Open disciplines'}).count(),3);
   await page.locator('.catalog-card').filter({hasText:'Road to Champion'}).getByRole('button').click();
   assert.equal(await page.getByRole('button',{name:'Open ranks'}).count(),3);
   await page.locator('.catalog-card').filter({hasText:'Wrestling'}).getByRole('button').click();
   await page.getByRole('button',{name:'Open cards'}).first().waitFor();
   assert.equal(await page.getByRole('button',{name:'Open cards'}).count(),5);
   await page.getByRole('button',{name:'Open cards'}).first().click();
   await page.getByRole('button',{name:'View card'}).first().waitFor();
   assert.equal(await page.getByRole('button',{name:'View card'}).count(),17);
   await page.getByRole('button',{name:'View card'}).nth(7).click();
   await page.locator('dialog .coach-card h3').first().waitFor();
   assert.equal(await page.locator('dialog .coach-card button,dialog .coach-card a,dialog .coach-card form').count(),0);
   assert.match(await page.locator('dialog .coach-card').innerText(),/Shadow/);
   assert.match(await page.locator('dialog .coach-card').innerText(),/Double Leg Finish/);
   assert.deepEqual(await page.locator('dialog h3').allTextContents(),['Structure (A/B/C)','Coaching Cues','Common Mistakes','Drill Ideas','Progression']);
   assert.ok(await page.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth));
   await page.locator('dialog button').click();
   await page.getByRole('button',{name:'All journeys'}).click();
   await page.locator('.catalog-card').filter({hasText:'Quest to Mastery'}).getByRole('button').click();
   assert.equal(await page.getByRole('button',{name:'Open ranks'}).count(),1);
   assert.match(await page.locator('.catalog-unavailable').innerText(),/No-Gi Submission Grappling/);
   await page.getByRole('button',{name:'Open ranks'}).click();
   await page.getByRole('button',{name:'Open cards'}).first().waitFor();
   assert.equal(await page.getByRole('button',{name:'Open cards'}).count(),5);
   assert.match(await page.locator('.catalog-rank').last().innerText(),/Master/);
   assert.equal(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+2),true,'Admin width');
   // Denied Admin must not reveal the catalog or fetch teaching data.
   await page.route('**/assets/js/admin-guard.js',r=>r.fulfill({contentType:'application/javascript',body:'export async function requireAdmin(){throw Error("Denied")};'}));
   await page.goto(base+'/admin/curriculum/');
   await page.waitForURL('**/admin/auth/login.html?returnUrl=*');
   await page.route('**/assets/js/coach-guard.js',r=>r.fulfill({contentType:'application/javascript',body:'export async function requireCoach(){return {scope:{locationIds:["lompoc","santa-ynez-valley"]},isSystemAdmin:false}};export const coachLoginUrl=()=>"/coaches/auth/login.html";export const isCoachAuthenticationError=()=>false;'}));
   await page.goto(base+paths[1]);
   await page.locator('#curriculumLocation').waitFor({state:'visible'});
   await page.locator('#curriculumLocation').selectOption('lompoc');
   await page.locator('#curriculumScopeLabel').filter({hasText:'No curriculum programs assigned'}).waitFor();
   assert.equal(await page.locator('.curriculum-card-grid .item:visible').count(),0);
   await page.goto(base+'/coaches/cards/youth/z2h-wrestling/');
   await page.getByText('Approved placement index is temporarily unavailable.').waitFor();
   assert.equal(await page.locator('.placement-card').count(),0);
   await page.goto(base+paths[1]);
   await page.locator('#curriculumLocation').selectOption('santa-ynez-valley');
   await page.locator('#curriculumScopeLabel').filter({hasText:'Assigned curriculum'}).waitFor();
   assert.equal(await page.locator('.curriculum-card-grid .item:visible').count(),4);
   await page.route('**/assets/js/coach-guard.js',r=>r.fulfill({contentType:'application/javascript',body:'export async function requireCoach(){throw Error("Denied")};export const coachLoginUrl=()=>"/coaches/auth/login.html";export const isCoachAuthenticationError=()=>false;'}));
   await page.goto(base+paths[0]);
   await page.locator('#curriculumScopeLabel').filter({hasText:'Coach access could not be verified'}).waitFor();
   assert.equal(await page.locator('[data-catalog-journey]:visible,[data-catalog-program]:visible').count(),0);
   await page.goto(base+'/coaches/cards/youth/z2h-wrestling/');
   await page.getByText('Approved placement index is temporarily unavailable.').waitFor();
   assert.equal(await page.locator('.placement-card').count(),0);
   await ctx.close();console.log('PASS',viewport.width,theme);
  }
 }finally{await browser.close()}
 console.log('PASS',checks,'isolated page checks; no actual service calls');
})().catch(e=>{console.error(e);process.exit(1)});
