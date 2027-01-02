import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(path.join(process.env.PLAYWRIGHT_DIR,'package.json'));
const {chromium}=require('playwright');
const root=path.resolve('public'), base='https://coach-system.test';
const pages=['/coaches/team/','/coaches/team/communication.html','/coaches/team/logistics.html','/communications/coach/hub.html','/communications/coach/broadcast.html','/communications/coach/announcements-feed.html','/coaches/support/'];
(async()=>{const browser=await chromium.launch({headless:true});let cases=0;try{for(const viewport of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}])for(const theme of ['light','dark']){
 const ctx=await browser.newContext({viewport,serviceWorkers:'block'});
 await ctx.route('**/*',async route=>{const u=new URL(route.request().url());assert.equal(route.request().method(),'GET');if(u.origin!==base)return route.abort();let p=u.pathname;if(p.endsWith('/'))p+='index.html';
 if(p==='/assets/js/portal-frame.js')return route.fulfill({contentType:'application/javascript',body:'export function mountFrame() {}'});
 if(p==='/assets/js/notice-attention.js')return route.fulfill({contentType:'application/javascript',body:'export const drawerRefresh=()=>()=>Promise.resolve(); export function refreshCommunications(){} export function watchAttention(){} export function refreshOnReturn(){}'});
 if(p==='/assets/js/firebase-init.js')return route.fulfill({contentType:'application/javascript',body:'export const functions={}; export function httpsCallable(){return async()=>{throw new Error("Unexpected callable in denied fixture")}}'});
 if(p==='/assets/js/coach-guard.js')return route.fulfill({contentType:'application/javascript',body:'export async function requireCoach(){throw new Error("Synthetic denied viewer")}'});
 for(const dir of [root]){const f=path.join(dir,p);if((p.endsWith('.css') || p.endsWith('.html') || ['/coaches/_ui/coach-shell.js','/coaches/xp-recovery/recovery.js','/coaches/academy-xp-reconciliation/report.js'].includes(p))&&fs.existsSync(f)&&fs.statSync(f).isFile())return route.fulfill({contentType:p.endsWith('.css')?'text/css':p.endsWith('.js')?'application/javascript':'text/html',body:fs.readFileSync(f)});}
 return route.fulfill({status:404,body:'fixture only'});
 });const page=await ctx.newPage();await page.addInitScript(t=>localStorage.setItem('coachHubTheme',t),theme);
 async function check(){await page.locator('.coach-shell__main').waitFor();assert.equal(await page.locator('html').getAttribute('data-theme'),theme);assert.equal(await page.locator('#coachShellDrawer a[href="/coaches/system/"]').count(),1);assert.equal(await page.getByRole('navigation',{name:'Team tools'}).count(),0);const order=await page.locator('#coachShellDrawer nav a').allTextContents();assert.ok(order.indexOf('Emergency Operations')===order.indexOf('Team Operations')+1);for(const href of ['/communications/coach/hub.html','/communications/coach/broadcast.html','/communications/coach/announcements-feed.html','/coaches/support/','/coaches/settings/'])assert.equal(await page.locator('#coachShellDrawer a[href="'+href+'"]').count(),1);assert.equal(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+2),true,page.url());if(await page.locator('body.coach-comms-modern').count()){const style=await page.locator('#coachShellMenuToggle').evaluate(e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e).color]);assert.deepEqual(style,['rgb(35, 35, 35)','rgb(247, 247, 245)'],page.url());for(const [href,label] of [['hub.html','Conversation · Messaging'],['broadcast.html','Broadcast · Announcements'],['announcements-feed.html','Bulletin · Post']])assert.equal((await page.locator('#coachShellDrawer a[href="/communications/coach/'+href+'"]').textContent()).trim(),label);}}
 await page.goto(base+'/coaches/team/');await check();assert.equal(await page.locator('main .team-operation-card').count(),4);await page.locator('main a[href="/coaches/team/communication.html"]').click();await check();
 const cards=page.locator('.team-routing-grid a');assert.deepEqual(await cards.locator('h2').allTextContents(),['Conversation · Messaging','Broadcast · Announcements','Bulletin · Post','Support Request']);
 for(const [url,heading] of [[pages[3],'Conversation · Messaging'],[pages[4],'Broadcast · Announcements'],[pages[5],'Bulletin · Post'],[pages[6],'Support Request']]){
 await page.locator('main a[href="'+url+'"]').click();await check();await page.getByRole('heading',{name:heading,exact:true}).waitFor();
 if(url===pages[3]){for(const id of ['new-message','recipient-search','status','list','conversation-archive','archive-list'])assert.equal(await page.locator('#'+id).count(),1);}
 if(url===pages[6]){await page.locator('main a[href="/coaches/system/xp-corrections/"]').click();await check();await page.getByRole('heading',{name:'XP Corrections',exact:true}).waitFor();for(const [route,title,form] of [['/coaches/xp-recovery/','Missing Practice XP Report','#recoveryForm'],['/coaches/academy-xp-reconciliation/','Academy-Wide XP Reconciliation','#paperForm']]){
 await page.locator('main a[href="'+route+'"]').click();await check();await page.getByRole('heading',{name:title,exact:true}).waitFor();assert.equal(await page.locator(form).count(),1);await page.waitForFunction(()=>document.querySelector('#submit')?.disabled===true&&document.querySelector('#access')?.textContent?.includes('authorization required'));assert.equal(await page.locator('#reports').count(),1);await page.locator('main a[href="/coaches/system/xp-corrections/"]').click();await check();
 }
 await page.goto(base+'/coaches/support/');await check();}
 await page.locator('main a[href="/coaches/team/communication.html"]').click();await check();
 }
 await page.goto(base+'/coaches/team/logistics.html');await check();assert.equal(await page.locator('main a[href="/communications/coach/schedule.html"]').count(),1);
 await page.goto(base+'/coaches/system/');await check();
 assert.deepEqual(await page.locator('main .operations-card h2').allTextContents(),['Curriculum','Coach Tools','Forms & Templates','Published Schedule','XP Corrections']);
 await page.locator('main a[href="/coaches/tools/"]').click();await check();assert.equal(await page.locator('main a[href="/communications/coach/bilingual-comms.html"]').count(),1);
 await page.locator('main a[href="/coaches/system/"]').click();await check();
 await page.locator('main a[href="/coaches/forms/"]').click();await check();
 for(const href of ['/lab/arena-track/engine/templates/match-sheet-print.html','/lab/arena-track/engine/templates/dual-meet-sheet.html','/coaches/team/culture.html'])assert.equal(await page.locator('main a[href="'+href+'"]').count(),1);
 await page.locator('main a[href="/coaches/system/"]').click();await check();
 await page.locator('main a[href="/coaches/system/xp-corrections/"]').click();await check();assert.equal(await page.locator('main .operations-card').count(),2);
 for (const [route,title] of [['/communications/coach/coach-thread.html','Conversation · Messaging'],['/communications/coach/bilingual-comms.html','Bilingual Message Builder']]) {
  await page.goto(base+route);await check();
  await page.getByRole('heading',{name:title,exact:true}).waitFor();
  assert.equal(await page.locator('main .comms-return').count(),1);
 }
 await page.goto(base+'/communications/coach/broadcast.html');await check();
 assert.equal(await page.locator('.comms-broadcast-history').getAttribute('open'),null);
 await page.locator('.comms-broadcast-history > summary').click();
 assert.equal(await page.locator('#toggle-archived').isVisible(),true);
 await page.goto(base+'/communications/coach/hub.html');await check();
 assert.equal(await page.locator('#new-message').isVisible(),true);
 assert.equal(await page.locator('#open-id').count(),0);
 await ctx.close();cases++;console.log('PASS',viewport.width,theme);
 }}finally{await browser.close()}console.log('PASS '+cases+' local navigation cases; no real calls');})().catch(e=>{console.error(e);process.exit(1)});
