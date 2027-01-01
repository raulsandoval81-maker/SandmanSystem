import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(path.join(process.env.PLAYWRIGHT_DIR,'package.json'));
const {chromium}=require('playwright');
const base='https://team-xp.test';
const source=path.resolve('reviewed/public');
const fixture=process.env.TEAM_FIXTURE_DIR;
const targets=['/coaches/team/index.html','/coaches/system/index.html','/coaches/system/xp-corrections/index.html','/coaches/xp-recovery/index.html','/coaches/academy-xp-reconciliation/index.html','/coaches/_ui/coach-shell.js'];
const deps=['/coaches/_ui/coach-shell.css','/coaches/team/team.css','/coaches/_ui/operations-hub.css','/coaches/team/logistics.html','/coaches/xp-recovery/recovery.js','/coaches/academy-xp-reconciliation/report.js'];
const routes=new Map([...targets.map(p=>[p,path.join(source,p)]),...deps.map(p=>[p,path.join(fixture,p)])]);
for(const p of targets.filter(p=>p.endsWith('/index.html')))routes.set(p.replace(/index\.html$/,''),routes.get(p));
const expected=[['/coaches/team/communication.html','Team Communications'],['/coaches/team/logistics.html','Team Logistics'],['/coaches/team/progress.html','Team Progress'],['/coaches/team/culture.html','Team Culture']];
const browser=await chromium.launch({headless:true});
let count=0;
try {
 for(const viewport of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}]){
  for(const theme of ['light','dark']){
   const ctx=await browser.newContext({viewport,reducedMotion:'reduce'});
   await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());assert.equal(route.request().method(),'GET','Unexpected write request');
    if(u.origin!==base)return route.abort();
    const p=u.pathname;
    if(p==='/assets/js/portal-frame.js')return route.fulfill({contentType:'application/javascript',body:'export function mountFrame() {}'});
    if(p==='/assets/js/notice-attention.js')return route.fulfill({contentType:'application/javascript',body:'export function drawerRefresh(){return ()=>Promise.resolve()} export function refreshCommunications(){} export function watchAttention(){} export function refreshOnReturn(){}'});
    if(p==='/assets/js/firebase-init.js')return route.fulfill({contentType:'application/javascript',body:'export const functions={}; export function httpsCallable(){return async()=>{throw new Error("Unexpected callable in denied fixture")}}'});
    if(p==='/assets/js/coach-guard.js')return route.fulfill({contentType:'application/javascript',body:'export async function requireCoach(){throw new Error("Synthetic denied viewer")} '});
    if(routes.has(p))return route.fulfill({contentType:p.endsWith('.css')?'text/css':p.endsWith('.js')?'application/javascript':'text/html',body:fs.readFileSync(routes.get(p))});
    return route.fulfill({status:404,body:'fixture not found'});
   });
   const page=await ctx.newPage();
   await page.addInitScript(t=>localStorage.setItem('coachHubTheme',t),theme);
   const shellReady=async()=>{await page.locator('.coach-shell__main').waitFor();assert.equal(await page.locator('html').getAttribute('data-theme'),theme)};
   const screenshot=async name=>{if(process.env.SCREENSHOT_DIR){fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`${name}-${viewport.width}-${theme}.png`),fullPage:true})}};
   const systemActive=async()=>assert.equal(await page.locator('#coachShellDrawer a[href="/coaches/system/"]').getAttribute('aria-current'),'page');
   await page.goto(base+'/coaches/team/');await shellReady();
   assert.equal(await page.locator('.coach-shell__context-nav-wrap').count(),0);
   assert.equal(await page.locator('.team-flow').count(),0);
   const cards=page.locator('main .team-operation-card');assert.equal(await cards.count(),4);
   for(let i=0;i<expected.length;i++){
    const [href,title]=expected[i];const card=cards.nth(i);
    assert.equal(await card.getAttribute('href'),href);
    assert.equal(await card.getByRole('heading',{name:title,exact:true}).count(),1);
    const box=await card.boundingBox();assert.ok(box&&box.width>100&&box.height>=44&&box.x>=0&&box.x+box.width<=viewport.width+2);
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await screenshot('team');
   await cards.nth(1).click();await shellReady();
   await page.getByRole('heading',{name:'Team Logistics',exact:true}).waitFor();
   assert.ok(await page.getByRole('navigation',{name:'Team tools'}).isVisible());
   // Use the existing global Coach drawer to navigate to System Operations.
   const drawer=page.locator('#coachShellDrawer');
   if(viewport.width<=900){await page.locator('#coachShellMenuToggle').click();assert.equal(await page.locator('#coachShellMenuToggle').getAttribute('aria-expanded'),'true')}
   const systemLink=drawer.getByRole('link',{name:'System Operations',exact:true});await systemLink.waitFor({state:'visible'});await systemLink.click();await shellReady();
   await page.getByRole('heading',{name:'System Operations',exact:true}).waitFor();await systemActive();
   const xp=page.locator('main a[href="/coaches/system/xp-corrections/"]');assert.equal(await xp.count(),1);await xp.click();await shellReady();
   await page.getByRole('heading',{name:'XP Corrections',exact:true}).waitFor();await systemActive();
   assert.equal(await page.locator('main .operations-card').count(),2);assert.equal(await page.locator('.coach-shell__context-nav-wrap').count(),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await screenshot('xp-corrections');
   for(const [route,title,form] of [['/coaches/xp-recovery/','Missing Practice XP Report','#recoveryForm'],['/coaches/academy-xp-reconciliation/','Academy-Wide XP Reconciliation','#paperForm']]){
    await page.locator(`main a[href="${route}"]`).click();await shellReady();
    await page.getByRole('heading',{name:title,exact:true}).waitFor();await systemActive();
    assert.equal(await page.locator(form).count(),1);
    await page.waitForFunction(()=>document.querySelector('#submit')?.disabled===true&&document.querySelector('#access')?.textContent?.includes('authorization required'));
    assert.equal(await page.locator('main #reports').count(),1);
    assert.equal(await page.locator('main a[href="/coaches/system/xp-corrections/"]').count(),1);
    await page.locator('main a[href="/coaches/system/xp-corrections/"]').click();await shellReady();
    await page.getByRole('heading',{name:'XP Corrections',exact:true}).waitFor();
   }
   await page.locator('main a[href="/coaches/system/"]').click();await shellReady();
   await page.getByRole('heading',{name:'System Operations',exact:true}).waitFor();
   await ctx.close();count++;
  }
 }
} finally {await browser.close()}
console.log(`PASS: ${count} isolated responsive/theme cases, four Team cards, System XP chooser, both form round trips and denied-viewer safeguards; no real data or calls.`);
