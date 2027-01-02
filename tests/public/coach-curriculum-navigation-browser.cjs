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
    if(fs.existsSync(f)&&fs.statSync(f).isFile()&&(p.endsWith('.html')||p.endsWith('.css')||p==='/coaches/_ui/coach-shell.js'||p==='/coaches/cards/youth/road2champion-placement-index.js'||p==='/assets/js/curriculum-catalog.js'||p==='/coaches/cards/curriculum-location.js'||p==='/coaches/execution/session-builder/session-entry-policy.js'||p==='/admin/curriculum/curriculum.js'||p==='/assets/js/admin-nav.js'||p.endsWith('-placement-manifest.json')||['/coaches/cards/card-actions.js','/coaches/cards/youth/working-card.js','/assets/js/youth-instruction.js','/assets/data/youth-instruction-v3.json'].includes(p)))
     return route.fulfill({contentType:p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':p.endsWith('.json')?'application/json':'text/html; charset=utf-8',body:fs.readFileSync(f)});
    if(p.endsWith('.js'))return route.fulfill({contentType:'application/javascript',body:'// no external service access'});
    return route.fulfill({status:404,body:'isolated fixture'});
   });
   // Direct goto has an empty referrer and missed the location shadowing regression.
   if(viewport.width===390 && theme==='light'){
    const links=await ctx.newPage();
    for(const hub of ['/coaches/cards/youth/','/coaches/cards/master/']){
     await links.goto(base+hub);
     for(const slug of ['wrestling','kickboxing']){
      const destination='/coaches/cards/youth/z2h-'+slug+'/';
      await links.locator('[data-catalog-program] a[href="'+destination+'"]').click();
      await links.waitForURL(base+destination);
      assert.equal(await links.evaluate(()=>document.referrer),base+hub);
      await links.locator('[data-r2c-coach-index]').filter({hasNotText:'Loading approved placements'}).waitFor();
      assert.deepEqual(await links.locator('.placement-section').evaluateAll(xs=>xs.map(x=>x.querySelectorAll('.placement-card').length)),[17,20,23,25,29,7]);
      const back=links.locator('main .curriculum-back');
      assert.equal(await back.getAttribute('href'),hub);
      await back.click();
      await links.waitForURL(base+hub);
     }
    }
    await links.close();
   }
   if(viewport.width!==844){
    const cards=await ctx.newPage();
    await cards.addInitScript(t=>localStorage.setItem('coachHubTheme',t),theme);
    const cases=[
     ['teen/p2l-wrestling',1,'Warrior','Teen Wrestling',true],
     ['teen/p2l-boxing',0,'Apprentice','Teen Boxing',true],
     ['teen/p2l-kickboxing',3,'Veteran','Teen Muay Thai',false],
     ['adult/q2m-mma',2,'Hero','Adult MMA',false],
    ];
    for(const [route,tier,rank,label,assigned] of cases){
     const hub='/coaches/cards/'+route+'/';
     const ranks=hub+'t'+tier+'/';
     await cards.goto(base+'/coaches/cards/master/');
     await cards.locator('#curriculumScopeLabel').filter({hasText:'Santa Ynez Valley'}).waitFor();
     const entry=cards.locator('[data-catalog-program] a[href="'+hub+'"]');
     assert.equal(await entry.isVisible(),assigned);
     // Exercise unassigned libraries from their existing static discipline pages only.
     if(assigned)await entry.click();
     else await cards.goto(base+hub);
     const rankRow=cards.locator('details.rank-entry[data-coach-rank="T'+tier+'"]');
     assert.equal(await rankRow.count(),1);
     const link=rankRow.locator('a[href^="'+ranks+'skill-01-"]').first();
     assert.equal(await link.isVisible(),false);
     await rankRow.locator('summary').click();
     assert.equal(await link.isVisible(),true);
     const url=await link.getAttribute('href');
     await link.click();
     await cards.waitForURL(base+url);
     assert.equal(await cards.evaluate(()=>document.referrer),base+hub);
     await cards.locator('header[data-rank="'+rank+'"]').waitFor();
     const title=await cards.locator('.coach-card header').innerText();
     assert.ok(title.includes(label)&&title.includes(rank+' · Tier '+tier+' · Lesson 1'),title);
     assert.equal(await cards.locator('dialog').count(),0);
     assert.equal(await cards.locator('.back-to-clipboard').getAttribute('href'),'/coaches/execution/clipboard-2.0/');
     assert.deepEqual(await cards.locator('.coach-card h3').allTextContents(),['Structure (A/B/C)','Coaching Cues','Common Mistakes','Drill Ideas','Progression']);
     assert.ok(await cards.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
      [...document.querySelectorAll('.back-to-clipboard,[data-assign]')].every(b=>b.getBoundingClientRect().height>=44)));
     const source=await cards.locator('[data-add-card]').evaluate(b=>({...b.dataset}));
     await cards.evaluate(()=>localStorage.removeItem('sandman_clipboard_v1'));
     for(const lane of ['technique','drill','live','live'])await cards.locator('[data-assign="'+lane+'"]').click();
     const saved=await cards.evaluate(()=>JSON.parse(localStorage.getItem('sandman_clipboard_v1')));
     assert.deepEqual(saved.map(c=>c.lane),['technique','drill','live']);
     for(const c of saved){
      assert.equal(c.href,url);
      for(const key of ['id','title','discipline','journey','tier','timer'])assert.equal(c[key],source[key]);
     }
    }
    for(const [slug,rank] of [['teen/p2l-wrestling','Legend'],['adult/q2m-mma','Master']]){
     await cards.goto(base+'/coaches/cards/'+slug+'/t4/index.html');
     await cards.locator('a[href*="/t4/skill-01-"]').first().click();
     await cards.getByText(rank+' · Tier 4 · Lesson 1',{exact:true}).waitFor();
    }
    await cards.close();
   }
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
   // Exercise the original working card, including the post-DOMContentLoaded handlers.
   const lesson=await ctx.newPage();
   await lesson.addInitScript(t=>localStorage.setItem('coachHubTheme',t),theme);
   const mental='/coaches/cards/youth/z2h-kickboxing/t6/skill-09-mental-pressure.html';
   const id='youth-z2h-kickboxing-t6-skill-09-mental-pressure';
   const clipboard=()=>lesson.evaluate(()=>JSON.parse(localStorage.getItem('sandman_clipboard_v1')||'[]'));
   await lesson.goto(base+'/coaches/cards/youth/z2h-kickboxing/');
   await lesson.evaluate(()=>{
    localStorage.setItem('sandman_clipboard_filter_v1',JSON.stringify({discipline:'kickboxing',tier:'t6'}));
    localStorage.removeItem('sandman_clipboard_v1');
   });
   const champion=lesson.locator('[data-placement="T4"]');
   await champion.locator('summary').click();
   await champion.locator('.placement-card').nth(22).click();
   await lesson.waitForURL(base+mental);
   await lesson.locator('header[data-rank="Champion"]').waitFor();
   assert.match(await lesson.locator('header').innerText(),/Youth Muay Thai[\s\S]*Mental Pressure[\s\S]*Champion · Tier 4 · Lesson 23/);
   assert.doesNotMatch(await lesson.locator('body').innerText(),/Extension 2|T[5-8]|Skill 9/);
   assert.equal(await lesson.locator('dialog').count(),0);
   assert.equal(await lesson.locator('.back-to-clipboard').getAttribute('href'),'/coaches/execution/clipboard-2.0/');
   assert.ok(await lesson.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
    [...document.querySelectorAll('[data-assign],.back-to-clipboard')].every(el=>el.getBoundingClientRect().height>=44)));
   const lanes=['technique','drill','live'];
   for(const lane of lanes)await lesson.locator('[data-assign="'+lane+'"]').click();
   await lesson.locator('[data-assign="live"]').click();
   const saved=await clipboard();
   assert.deepEqual(saved.map(c=>c.lane),lanes);
   for(const c of saved){
    assert.equal(c.id,id);
    assert.equal(c.href,mental);
    assert.equal(c.tier,'t6');
    assert.equal(c.discipline,'kickboxing');
    assert.equal(c.title,'Road2Champion Muay Thai T6 — Mental Pressure');
    assert.equal(c.cue,'Control the mind.');
   }
   // Preserve duplicate protection for legacy entries saved under their path.
   await lesson.evaluate(path=>localStorage.setItem('sandman_clipboard_v1',JSON.stringify([{id:path,lane:'live'}])),mental);
   await lesson.locator('[data-assign="live"]').click();
   assert.deepEqual(await clipboard(),[{id:mental,lane:'live'}]);
   await lesson.evaluate(records=>{
    localStorage.setItem('sandman_clipboard_v1',JSON.stringify(records));
    localStorage.setItem('sandman_clipboard_filter_v1',JSON.stringify({discipline:'wrestling'}));
   },saved);
   await lesson.reload();
   assert.equal(await lesson.locator('[data-assign]:disabled').count(),3);
   assert.deepEqual(await clipboard(),saved);
   await lesson.locator('.back-to-clipboard').click();
   await lesson.waitForURL(base+'/coaches/execution/clipboard-2.0/');
   for(const [file,rank] of [
    ['wrestling/t1/skill-03-double-leg-finish','Shadow · Tier 0 · Lesson 8'],
    ['boxing/t0/skill-01-stance','Shadow · Tier 0 · Lesson 1'],
    ['wrestling/t7/skill-07-upper-body-mastery','Champion Extended Development · Optional · Lesson 1']
   ]){
    await lesson.goto(base+'/coaches/cards/youth/z2h-'+file+'.html');
    await lesson.getByText(rank,{exact:true}).waitFor();
    assert.doesNotMatch(await lesson.locator('body').innerText(),/Extension [123]|T[5-8]/);
   }
   await lesson.close();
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
   for(const label of ['Wrestling','Road to Champion','All journeys']){
    assert.equal(await page.locator('#catalogTrail button').count(),1);
    await page.getByRole('button',{name:'Back to '+label,exact:true}).click();
   }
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
