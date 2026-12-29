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
const authStub="export const onAuthStateChanged=(auth,listener)=>{listener(auth.currentUser);return ()=>{};};";
const firebaseStub=`export const auth={currentUser:{uid:"synthetic-coach"}},functions={};
export const httpsCallable=()=>async req=>{
 if(req.action==="locations")return {data:{locations:[{id:"lompoc",name:"Lompoc"}],canEdit:false}};
 if(req.action==="get"&&req.locationId==="lompoc")return {data:{locationId:"lompoc",revision:1,reviewedAt:1700000000000,details:{address:"Synthetic location only"},canEdit:false}};
 throw Error("Fixture denies writes and unknown requests");
};`;
const browser=await chromium.launch({headless:true});
let count=0;
try{
 for(const w of [320,360,768,1366,1920]){
  for(const theme of ["light","dark"]){
   const context=await browser.newContext({viewport:{width:w,height:900},serviceWorkers:"block"});
   const unexpected=[];
   await context.route("**/*",async route=>{
    const u=new URL(route.request().url());
    if(u.href==="https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js")return route.fulfill({body:authStub,contentType:"text/javascript",headers:{"Access-Control-Allow-Origin":"*"}});
    if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
    const p=u.pathname;
    if(p==="/assets/js/firebase-init.js")return route.fulfill({body:firebaseStub,contentType:"text/javascript"});
    if(p==="/assets/js/notice-attention.js")return route.fulfill({body:noticeStub,contentType:"text/javascript"});
    if(p==="/coaches/safety/safety.js")return route.fulfill({body:stubLookup,contentType:"text/javascript"});
    const allow=[...pages.map(x=>"/coaches/safety/"+x),"/coaches/safety/safety.css","/coaches/safety/safety-inline.js","/coaches/_ui/coach-shell.js","/coaches/_ui/coach-shell.css","/assets/js/facility-safety.js","/assets/css/facility-safety.css"];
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
    if(f==="index.html"){
     assert.equal(await page.locator("main .safety-link").count(),4);
     assert.equal(await page.locator("iframe").count(),0);
     await page.locator('[data-tool="lookup"] summary').click();
     const lookup=page.frameLocator('[data-tool="lookup"] iframe');
     await lookup.locator("#athleteSearch").fill("SYNTHETIC");
     await lookup.locator("#lookupBtn").click();
     assert.equal(await lookup.locator("#status").innerText(),"Synthetic example loaded.");
     assert.equal(await page.locator("iframe").count(),1);
     await lookup.getByRole("link",{name:"Emergency Protocols ›"}).click();
     const protocols=page.frameLocator('[data-tool="protocols"] iframe');
     await protocols.locator("main details").first().waitFor();
     assert.equal(await protocols.locator("main details").count(),8);
     assert.equal(await page.locator('[data-tool="lookup"] iframe').count(),0);
     await page.locator('[data-tool="protocols"] summary').click();
     await page.waitForFunction(()=>document.querySelectorAll(".safety-inline-frame").length===0);
     await page.locator('[data-tool="medical"] summary').click();
     await page.frameLocator('[data-tool="medical"] iframe').getByText("This page is not a live list",{exact:false}).waitFor();
     await page.locator('[data-tool="facility"] summary').click();
     const facility=page.frameLocator('[data-tool="facility"] iframe');
     await facility.locator("#facilityLocation").selectOption("lompoc");
     await facility.locator("#facility-address").filter({hasText:"Synthetic location only"}).waitFor();
     assert.equal(await page.locator("iframe").count(),1);
     assert.equal(await facility.locator("#facility-aed").innerText(),"Not verified");
     await page.locator('[data-tool="facility"] summary').click();
     await page.waitForFunction(()=>document.querySelectorAll(".safety-inline-frame").length===0);
    }
    if(f==="lookup.html"){
     await page.locator("#athleteSearch").fill("SYNTHETIC");
     await page.locator("#lookupBtn").click();
     assert.ok(await page.locator("#profileBox").isVisible());
     assert.equal(await page.locator("#status").innerText(),"Synthetic example loaded.");
    }
    if(f==="facility.html"){
     await page.locator("#facilityLocation").selectOption("lompoc");
     await page.locator("#facility-address").filter({hasText:"Synthetic location only"}).waitFor();
     assert.equal(await page.locator("#facility-aed").innerText(),"Not verified");
     assert.equal(await page.locator("#facilityForm").count(),0);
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
