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
   const context=await browser.newContext({viewport:{width:w,height:w<=360?640:900},serviceWorkers:"block"});
   const unexpected=[];
   await context.route("**/*",async route=>{
    const u=new URL(route.request().url());
    if(u.href==="https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js")return route.fulfill({body:authStub,contentType:"text/javascript",headers:{"Access-Control-Allow-Origin":"*"}});
    if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
    const p=u.pathname==="/coaches/safety/"?"/coaches/safety/index.html":u.pathname;
    if(p==="/assets/js/firebase-init.js")return route.fulfill({body:firebaseStub,contentType:"text/javascript"});
    if(p==="/assets/js/notice-attention.js")return route.fulfill({body:noticeStub,contentType:"text/javascript"});
    if(p==="/coaches/safety/safety.js")return route.fulfill({body:stubLookup,contentType:"text/javascript"});
    const allow=[...pages.map(x=>"/coaches/safety/"+x),"/coaches/safety/safety.css","/coaches/_ui/coach-shell.js","/coaches/_ui/coach-shell.css","/assets/js/facility-safety.js","/assets/css/facility-safety.css"];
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
    const headingGeometry=await page.locator("main.safety-page .safety-heading").evaluate(el=>{
     const h=el.querySelector("h1").getBoundingClientRect(), b=el.querySelector(".safety-back").getBoundingClientRect(), p=el.querySelector("p").getBoundingClientRect();
     return {titleRight:h.right,backLeft:b.left,backHeight:b.height,backWidth:b.width,titleTop:h.top,titleBottom:h.bottom,backTop:b.top,backBottom:b.bottom,paragraphTop:p.top};
    });
    assert.ok(headingGeometry.backLeft>=headingGeometry.titleRight-1,JSON.stringify(headingGeometry));
    assert.ok(headingGeometry.backHeight>=44&&headingGeometry.backWidth>=44,JSON.stringify(headingGeometry));
    assert.ok(headingGeometry.backTop<headingGeometry.titleBottom&&headingGeometry.backBottom>headingGeometry.titleTop,JSON.stringify(headingGeometry));
    assert.ok(headingGeometry.paragraphTop>=Math.max(headingGeometry.titleBottom,headingGeometry.backBottom)-1,JSON.stringify(headingGeometry));
    assert.equal(await page.locator(".safety-heading > .safety-back").getAttribute("href"),f==="index.html"?"/coaches/hub/":"/coaches/safety/");
    if(f==="index.html"){
     assert.equal(await page.locator("main a.safety-link").count(),4);
     assert.equal(await page.locator("iframe").count(),0);
     const tools=[["lookup","lookup.html","Athlete Safety Profile"],["protocols","protocols.html","Safety First"],["medical","medical.html","Medical Review"],["facility","facility.html","Facility Emergency Info"]];
     for(const [key,dest,title] of tools){
      await Promise.all([page.waitForURL(origin+"/coaches/safety/"+dest),page.locator('a.safety-link[data-tool="'+key+'"]').click()]);
      await page.locator("main.safety-page h1").filter({hasText:title}).waitFor();
      await page.locator(".coach-shell").waitFor();
      assert.equal(await page.locator("iframe").count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme);
      const size=await page.locator("main.safety-page").evaluate(el=>({scroll:el.scrollWidth,w:el.clientWidth}));
      assert.ok(size.scroll<=size.w+1,`${w} ${theme} ${dest}: ${JSON.stringify(size)}`);
      await Promise.all([page.waitForURL(origin+"/coaches/safety/"),page.getByRole("link",{name:"Back to Emergency Operations"}).click()]);
      await page.locator("main a.safety-link").first().waitFor();
      assert.equal(await page.locator("iframe").count(),0);
     }
     // Verify the existing protocol/profile cross-links are ordinary page navigation.
     await Promise.all([page.waitForURL(origin+"/coaches/safety/protocols.html"),page.locator('a.safety-link[data-tool="protocols"]').click()]);
     await Promise.all([page.waitForURL(origin+"/coaches/safety/lookup.html"),page.getByRole("link",{name:"Athlete Safety Profile ›"}).click()]);
     await Promise.all([page.waitForURL(origin+"/coaches/safety/protocols.html"),page.getByRole("link",{name:"Emergency Protocols ›"}).click()]);
     await Promise.all([page.waitForURL(origin+"/coaches/safety/"),page.getByRole("link",{name:"Back to Emergency Operations"}).click()]);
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
