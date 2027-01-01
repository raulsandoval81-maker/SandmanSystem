import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(path.join(process.env.PLAYWRIGHT_DIR,'package.json'));
const {chromium}=require('playwright');
const base='https://team.test';
const expected=[
  ['/coaches/team/communication.html','Team Communication'],
  ['/coaches/team/logistics.html','Team Logistics'],
  ['/coaches/team/culture.html','Team Culture'],
  ['/coaches/team/progress.html','Team Progress'],
  ['/coaches/xp-recovery/','Request Missing XP']
];
const routes={
  '/coaches/team/':'public/coaches/team/index.html',
  '/coaches/team/index.html':'public/coaches/team/index.html',
  '/coaches/team/logistics.html':process.env.LOGISTICS_HTML,
  '/coaches/_ui/coach-shell.css':process.env.SHELL_CSS,
  '/coaches/_ui/coach-shell.js':process.env.SHELL_JS,
  '/coaches/team/team.css':process.env.TEAM_CSS
};
const browser=await chromium.launch({headless:true});
let count=0;
try {
  for(const viewport of [{width:390,height:844,columns:1},{width:844,height:390,columns:2},{width:1440,height:900,columns:3}]){
    for(const theme of ['light','dark']){
      const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},reducedMotion:'reduce'});
      await context.route('**/*',async route=>{
        const u=new URL(route.request().url());
        assert.equal(route.request().method(),'GET','Unexpected write request');
        if(u.origin!==base)return route.abort();
        const p=u.pathname;
        if(p==='/assets/js/portal-frame.js')return route.fulfill({contentType:'application/javascript',body:'export function mountFrame() {}'});
        if(p==='/assets/js/notice-attention.js')return route.fulfill({contentType:'application/javascript',body:'export function drawerRefresh(){return ()=>Promise.resolve()} export function refreshCommunications(){} export function watchAttention(){} export function refreshOnReturn(){}'});
        if(routes[p])return route.fulfill({contentType:p.endsWith('.css')?'text/css':p.endsWith('.js')?'application/javascript':'text/html',body:fs.readFileSync(routes[p])});
        return route.fulfill({status:404,body:'Not found'});
      });
      const page=await context.newPage();
      await page.addInitScript(t=>localStorage.setItem('coachHubTheme',t),theme);
      await page.goto(base+'/coaches/team/');
      await page.locator('.coach-shell__main').waitFor();
      assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
      assert.equal(await page.getByRole('heading',{name:'Team Operations',exact:true}).count(),1);
      assert.equal(await page.locator('.coach-shell__context-nav-wrap').isVisible(),false);
      assert.equal(await page.locator('.team-flow,.operation-label,.team-governance-note').count(),0);
      const cards=page.locator('main .team-operation-card');
      assert.equal(await cards.count(),5);
      for(let i=0;i<expected.length;i++){
        const [href,title]=expected[i]; const card=cards.nth(i);
        assert.equal(await card.getAttribute('href'),href);
        assert.equal(await card.getByRole('heading',{name:title,exact:true}).count(),1);
        const b=await card.boundingBox();
        assert.ok(b&&b.width>100&&b.height>=44&&b.x>=0&&b.x+b.width<=viewport.width+2);
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
      assert.equal(await page.locator('.team-operations-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),viewport.columns);
      assert.equal(await page.locator('main form,main input,main textarea').count(),0);
      assert.ok((await cards.nth(4).innerText()).includes('Requests do not award XP'));
      const drawer=page.locator('#coachShellDrawer');
      const navLink=drawer.getByRole('link',{name:'Competition Operations',exact:true});
      if(viewport.width<=900){
        const toggle=page.locator('#coachShellMenuToggle');
        await toggle.click();
        assert.equal(await toggle.getAttribute('aria-expanded'),'true');
        await navLink.waitFor({state:'visible'});
        assert.equal(await navLink.getAttribute('href'),'/coaches/competition/');
        await page.keyboard.press('Escape');
        assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      } else {
        assert.ok(await navLink.isVisible());
        assert.equal(await navLink.getAttribute('href'),'/coaches/competition/');
      }
      if(process.env.SCREENSHOT_DIR){
        fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});
        await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`team-${viewport.width}-${theme}.png`),fullPage:true});
      }
      await cards.nth(1).click();
      await page.getByRole('heading',{name:'Team Logistics',exact:true}).waitFor();
      await page.locator('.coach-shell__context-nav-wrap').waitFor({state:'visible'});
      assert.ok(await page.locator('.coach-shell__context-nav-wrap').isVisible(),'Subpage team navigation must remain');
      for(const href of ['/communications/coach/schedule.html','/coaches/competition-schedule/','/coaches/execution/arena-flow/','/coaches/competition/','/coaches/athletes/','/communications/coach/broadcast.html']){
        assert.equal(await page.locator(`main a[href="${href}"]`).count(),1);
      }
      await context.close(); count++;
    }
  }
} finally {await browser.close()}
console.log(`PASS: ${count} responsive/theme scenarios, five routes, intact drawer and Logistics navigation.`);
