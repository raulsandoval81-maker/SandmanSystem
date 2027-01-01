import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require=createRequire(path.join(process.env.PLAYWRIGHT_DIR,'package.json'));
const { chromium }=require('playwright');
const browser=await chromium.launch({headless:true});
const root=path.resolve('public');
const base='https://fear.test';
const htmlPath='/coaches/team/culture.html';
const files={
 '/coaches/_ui/coach-shell.css':process.env.SHELL_CSS,
 '/coaches/_ui/coach-shell.js':process.env.SHELL_JS,
 '/coaches/team/team.css':process.env.TEAM_CSS
};
let count=0;
try {
 for(const viewport of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}]){
  for(const theme of ['light','dark']){
   const context=await browser.newContext({viewport});
   const page=await context.newPage();
   await context.route('**/*', async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==base)return route.abort();
    const p=u.pathname;
    if(p==='/assets/js/portal-frame.js')return route.fulfill({contentType:'application/javascript',body:'export function mountFrame() {}'});
    if(files[p])return route.fulfill({contentType:p.endsWith('.css')?'text/css':'application/javascript',body:fs.readFileSync(files[p])});
    if(p===htmlPath || /^\/coaches\/team\/lessons\/(youth|teen)\/(focus|effort|attitude|respect)\.pdf$/.test(p)){
     return route.fulfill({contentType:p.endsWith('.pdf')?'application/pdf':'text/html',body:fs.readFileSync(path.join(root,p))});
    }
    return route.fulfill({status:404,body:'Not found'});
   });
   await page.addInitScript(t=>{ localStorage.setItem('coachHubTheme',t); },theme);
   await page.goto(base+htmlPath);
   await page.locator('.coach-shell__main').waitFor();
   await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   assert.equal(await page.getByRole('heading',{name:'Team Culture',exact:true}).count(),1);
   assert.equal(await page.locator('.fear-track').count(),2);
   assert.equal(await page.locator('.fear-tracks details,.fear-tracks summary').count(),0);
   assert.equal(await page.locator('.fear-packet:visible').count(),8);
   assert.ok(await page.getByRole('heading',{name:/Road to Champion/}).isVisible());
   assert.ok(await page.getByRole('heading',{name:/Path to Legend/}).isVisible());
   assert.equal(await page.locator('.fear-back').getAttribute('href'),'/coaches/team/');
   for(const age of ['youth','teen']){
    assert.equal(await page.locator('#fear-'+age+' h2').isVisible(),true);
    const links=page.locator('#fear-'+age+' .fear-packet');
    assert.equal(await links.count(),4);
    for(const link of await links.all()){
     assert.equal(await link.isVisible(),true);
     const href=await link.getAttribute('href');
     assert.ok(href.includes('/'+age+'/'));
     const bounds=await link.boundingBox();
     assert.ok(bounds.width>100 && bounds.height>=44);
     assert.ok(bounds.x>=0 && bounds.x+bounds.width<=viewport.width+2);
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   }
   assert.equal(await page.locator('.fear-reference').count(),0);
   assert.equal(await page.getByText('The Sandman Way',{exact:true}).count(),0);
   if(process.env.SCREENSHOT_DIR){
    fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});
    await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`fear-${viewport.width}-${theme}.png`),fullPage:true});
   }
   await context.close(); count++;
  }
 }
} finally {await browser.close();}
console.log(`PASS: ${count} isolated responsive/theme scenarios.`);
