import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR,"node_modules/playwright/index.mjs")).href);
const publicRoot=path.resolve("public");
const screenshots=process.env.SCREENSHOT_DIR;
const pages=["index.html","lookup.html","protocols.html","medical.html","facility.html"];
const origin="http://emergency-fixture.test";
const stubLookup=`document.getElementById('lookupBtn').addEventListener('click',()=>{
 const box=document.getElementById('profileBox');box.classList.remove('hidden');
 box.innerHTML='<h3>Safety Profile (synthetic UI fixture)</h3><div class="profile-row"><div class="label">Emergency Contact</div><div class="value">Not recorded</div></div><div class="profile-row"><div class="label">Medical Notes</div><div class="value">Example only; no production data.</div></div>';
 document.getElementById('status').textContent='Synthetic example loaded.';
});`;
const noticeStub="export const drawerRefresh=()=>()=>Promise.resolve();export const watchAttention=()=>{};export const refreshOnReturn=()=>{};export const refreshCommunications=()=>{};";
const browser=await chromium.launch({headless:true});
let count=0;
try{
 for(const w of [320,360,768,1366,1920]){
  for(const theme of ["light","dark"]){
   const context=await browser.newContext({viewport:{width:w,height:900},serviceWorkers:"block"});
   const unexpected=[];
   await context.route("**/*",async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
    const p=u.pathname;
    if(p==="/assets/js/notice-attention.js")return route.fulfill({body:noticeStub,contentType:"text/javascript"});
    if(p==="/coaches/safety/safety.js")return route.fulfill({body:stubLookup,contentType:"text/javascript"});
    const allow=[...pages.map(x=>"/coaches/safety/"+x),"/coaches/safety/safety.css","/coaches/_ui/coach-shell.js","/coaches/_ui/coach-shell.css"];
    if(!allow.includes(p))return route.fulfill({status:404,body:"local fixture only"});
    return route.fulfill({body:await fs.readFile(path.join(publicRoot,p.slice(1))),contentType:p.endsWith(".css")?"text/css":p.endsWith(".js")?"text/javascript":"text/html"});
   });
   await context.addInitScript(({theme})=>localStorage.setItem("coachHubTheme",theme),{theme});
   const page=await context.newPage();
   for(const f of pages){
    await page.goto(origin+"/coaches/safety/"+f,{waitUntil:"domcontentloaded"});
    await page.locator(".coach-shell").waitFor();
    assert.equal(await page.locator("main.safety-page h1").count(),1);
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme);
    const dims=await page.locator("main.safety-page").evaluate(el=>({scroll:el.scrollWidth,w:el.clientWidth}));
    assert.ok(dims.scroll<=dims.w+1,`${w} ${theme} ${f}: ${JSON.stringify(dims)}`);
    if(f==="index.html")assert.equal(await page.locator("main .safety-link").count(),4);
    if(f==="lookup.html"){
     await page.locator("#athleteSearch").fill("SYNTHETIC");
     await page.locator("#lookupBtn").click();
     assert.ok(await page.locator("#profileBox").isVisible());
     assert.equal(await page.locator("#status").innerText(),"Synthetic example loaded.");
    }
    if(f==="protocols.html"){
     assert.equal(await page.locator("main details").count(),8);
     await page.locator("summary").last().click();
     assert.notEqual(await page.locator("main details").last().getAttribute("open"),null);
    }
    if(screenshots&&((w===360&&theme==="dark")||(w===1366&&theme==="light"))){
     await fs.mkdir(screenshots,{recursive:true});
     await page.screenshot({path:path.join(screenshots,`${w}-${theme}-${f}.png`),fullPage:true});
    }
    count++;
   }
   assert.deepEqual(unexpected,[]);
   await context.close();
  }
 }
 console.log(`${count} offline browser viewport/theme/page checks passed; synthetic lookup UI only; no production requests or records.`);
} finally{await browser.close()}
