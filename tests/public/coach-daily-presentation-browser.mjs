import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR,"node_modules/playwright/index.mjs")).href);
const root=path.resolve("public");
const origin="http://coach-daily-fixture.test";
const noticeStub="export const drawerRefresh=()=>()=>Promise.resolve();export const watchAttention=()=>{};export const refreshOnReturn=()=>{};export const refreshCommunications=()=>{};";
const ids=["count-management-notices","count-strength","count-iron","count-conditioning","count-conditioning-requests","count-honor","count-recognition","count-testing"];
const stub=authorized=>authorized?
 `document.querySelector("[data-daily-protected]").hidden=false;document.getElementById("dailyStatus").hidden=true;
 for(const [i,id] of ${JSON.stringify(ids)}.entries()) document.getElementById(id).textContent=String(i+1);
 document.getElementById("dashboard-publish-status").textContent="Home count: published (36) · synthetic fixture";
 document.getElementById("list-conditioning").textContent="SYNTHETIC";`:
 `document.getElementById("dailyStatus").classList.add("is-error");document.getElementById("dailyStatus").textContent="Coach access is required";`;
const browser=await chromium.launch({headless:true});
let count=0;
try{
 for(const width of [320,360,768,1366,1920]){
  for(const theme of ["light","dark"]){
   for(const allowed of [false,true]){
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block"});
    const unexpected=[];
    await context.route("**/*",async route=>{
     const u=new URL(route.request().url());
     if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
     const p=u.pathname;
     if(p==="/assets/js/notice-attention.js")return route.fulfill({body:noticeStub,contentType:"text/javascript"});
     if(p==="/coaches/today/today.js")return route.fulfill({body:stub(allowed),contentType:"text/javascript"});
     const files=["/coaches/today/index.html","/coaches/today/today.css","/coaches/today/daily-clarity.js","/coaches/_ui/coach-shell.js","/coaches/_ui/coach-shell.css"];
     if(!files.includes(p))return route.fulfill({status:404,body:"fixture only"});
     return route.fulfill({body:await fs.readFile(path.join(root,p.slice(1))),contentType:p.endsWith(".css")?"text/css":p.endsWith(".js")?"text/javascript":"text/html"});
    });
    await context.addInitScript(({theme})=>localStorage.setItem("coachHubTheme",theme),{theme});
    const page=await context.newPage();
    await page.goto(origin+"/coaches/today/index.html",{waitUntil:"load"});
    await page.locator(".coach-shell").waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme);
    assert.equal(await page.locator("[data-daily-protected]").isVisible(),allowed);
    assert.equal(await page.locator("#dailyStatus").isVisible(),!allowed);
    if(allowed){
     await page.waitForFunction(()=>document.getElementById("strength-review-ping").textContent==="2 Strength · 14 known");
     assert.ok(await page.locator("main.daily-page").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
     assert.equal(await page.locator("#count-strength").isVisible(),false);
     assert.equal(await page.locator("#list-conditioning").isVisible(),false);
     assert.equal(await page.locator("#dashboard-publish-status").isVisible(),false);
     assert.equal(await page.locator("#dashboard-count-warning").isVisible(),false);
     await page.evaluate(()=>{for(const id of ["count-strength","count-iron","count-conditioning","count-conditioning-requests"])document.getElementById(id).textContent="0";document.getElementById("dashboard-publish-status").textContent="Home count: publish failed";document.getElementById("management-assessment-summary").textContent="Management request count unavailable."});
     await page.waitForFunction(()=>document.getElementById("strength-review-ping").textContent==="0 Strength · 0 known"&&document.getElementById("management-review-ping").textContent==="Unavailable"&&!document.getElementById("dashboard-count-warning").hidden);
     const dims=await page.locator("main.daily-page").evaluate(el=>({scroll:el.scrollWidth,w:el.clientWidth}));
     assert.ok(dims.scroll<=dims.w+1,`${width} ${theme}: ${JSON.stringify(dims)}`);
     assert.equal(await page.locator(".operation-card").count(),3);
     if(process.env.SCREENSHOT_DIR&&((width===360&&theme==="dark")||(width===1366&&theme==="light"))){
      await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});
      await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`daily-${width}-${theme}.png`),fullPage:true});
     }
    }
    assert.deepEqual(unexpected,[]);
    count++;await context.close();
   }
  }
 }
 console.log(`${count} offline viewport/theme/authorized-or-denied UI checks passed. Synthetic display only; no real backend requests, counts, data, or writes.`);
} finally {await browser.close()}
