import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR,"node_modules/playwright/index.mjs")).href);
const root=path.resolve("public"), origin="http://practice-layout-fixture.test";
const noticeStub="export const drawerRefresh=()=>()=>Promise.resolve();export const watchAttention=()=>{};export const refreshOnReturn=()=>{};export const refreshCommunications=()=>{};";
const practiceStub=`document.getElementById('practiceDate').textContent='Sample date';document.getElementById('practiceCoach').textContent='Example Coach';`;
const browser=await chromium.launch({headless:true});
let count=0;
try{
 for(const width of [320,360,768,1366,1920]){
  for(const theme of ["light","dark"]){
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block"});
   const unexpected=[];
   await context.route("**/*",async route=>{
    const u=new URL(route.request().url());if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
    const p=u.pathname;
    if(p==="/assets/js/notice-attention.js")return route.fulfill({body:noticeStub,contentType:"text/javascript"});
    if(p==="/coaches/practice/practice.js")return route.fulfill({body:practiceStub,contentType:"text/javascript"});
    const files=["/coaches/practice/index.html","/coaches/_ui/operations-hub.css","/coaches/_ui/coach-shell.js","/coaches/_ui/coach-shell.css"];
    if(!files.includes(p))return route.fulfill({status:404,body:"fixture only"});
    return route.fulfill({body:await fs.readFile(path.join(root,p.slice(1))),contentType:p.endsWith(".css")?"text/css":p.endsWith(".js")?"text/javascript":"text/html"});
   });
   await context.addInitScript(({theme})=>localStorage.setItem("coachHubTheme",theme),{theme});
   const page=await context.newPage();
   await page.goto(origin+"/coaches/practice/index.html",{waitUntil:"load"});await page.locator(".coach-shell").waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme);
   assert.equal(await page.locator(".choice-grid .practice-choice").count(),4);
   assert.deepEqual(await page.locator(".choice-number").allTextContents(),["1","2","3","4"]);
   assert.equal(await page.locator(".choice-grid a").getAttribute("href"),"/coaches/daily-xp/?category=weekend-clinic");
   const layout=await page.locator(".choice-grid").evaluate(el=>({columns:getComputedStyle(el).gridTemplateColumns.split(" ").length,scroll:el.scrollWidth,w:el.clientWidth}));
   assert.equal(layout.columns,width<=650?1:2);
   assert.ok(layout.scroll<=layout.w+1,JSON.stringify(layout));
   assert.ok(!(await page.locator("#activePracticeFlow").isVisible()));
   if(process.env.SCREENSHOT_DIR&&((width===360&&theme==="dark")||(width===1366&&theme==="light"))){
    await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});
    await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`practice-${width}-${theme}.png`),fullPage:true});
   }
   assert.deepEqual(unexpected,[]);count++;await context.close();
  }
 }
 console.log(`${count} offline viewport/theme checks passed. Synthetic presentation only; no session or XP actions executed.`);
}finally{await browser.close()}
