import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
const {chromium}=await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR,"node_modules/playwright/index.mjs")));
const origin="https://athlete-ops-fixture.test";
const read=p=>fs.readFileSync(p,"utf8");
const sha=s=>createHash("sha256").update(s).digest("hex");
const nutrition='    <a class="card" href="/coaches/athletes/nutrition-plan/"><h2>Teen Nutrition Plan Requests</h2><p>Propose a goal for teen and parent review.</p></a>\n';
const hub=read("public/coaches/athletes/index.html");
assert.equal(hub.split(nutrition).length,2);
const five=hub.replace(nutrition,"");
const formerSix=five.replace('    <a class="card" href="/coaches/progression/">', "    <a class=\"card\" href=\"/coaches/skill-check/\"><h2>Skill Check</h2><p>Review and verify current athlete skill evidence.</p></a>\n"+'    <a class="card" href="/coaches/progression/">');
assert.equal(sha(formerSix),"9fd9968d62577d6db984c18fa1401b5798fc13b3325a284b965f36b9b8fc069c");
const progression=read("public/coaches/progression/index.html");
const keys=["stripeAwards","certificates","testing","promotions","ceremonies"];
const response={ok:true,system:{stripeAwards:1,certificates:1,testing:1,promotions:0,ceremonies:0},
 queue:Object.fromEntries(keys.map((key,i)=>[key,i<3?[{athleteUid:"fixture-"+i,athleteName:"Synthetic Athlete",stage:"STRIPE_PROGRESS",decision:{tier:1,stripe:4}}]:[]]))};
const assets=new Map([
 ["/coaches/athletes/",[five,"text/html"]],
 ["/coaches/progression/",[progression,"text/html"]],
 ["/coaches/recognition/",[read("public/coaches/recognition/index.html"),"text/html"]],
 ["/coaches/recognition/recognition.js",[read("public/coaches/recognition/recognition.js"),"text/javascript"]],
 ["/coaches/recognition/recognition.css",[read(process.env.RECOGNITION_CSS),"text/css"]],
 ["/assets/css/site.css",[read(process.env.SITE_CSS),"text/css"]],
 ["/coaches/_ui/coach-shell.css",[read(process.env.SHELL_CSS),"text/css"]],
 ["/coaches/_ui/coach-shell.js",[read("public/coaches/_ui/coach-shell.js"),"text/javascript"]],
 ["/assets/js/portal-frame.js",["export function mountFrame(){}","text/javascript"]],
 ["/assets/js/notice-attention.js",["export function drawerRefresh(){return ()=>{}} export function refreshCommunications(){} export function watchAttention(){}","text/javascript"]],
 ["/assets/js/coach-guard.js",['export async function requireCoach(){return {user:{getIdToken:async()=>"synthetic-token"}};}','text/javascript']],
 ["/testRecognitionQueue",[JSON.stringify(response),"application/json"]]
]);
const b=await chromium.launch({headless:true});
try {
 for(const [width,height] of [[390,844],[768,1024],[844,390],[1366,950]])for(const theme of ["light","dark"]){
   const page=await b.newPage({viewport:{width,height}});
   await page.addInitScript(theme=>localStorage.setItem("coachHubTheme",theme),theme);
   await page.route("**/*",async route=>{
     const u=new URL(route.request().url());const asset=u.origin===origin&&assets.get(u.pathname);
     if(!asset)return route.abort();
     if(u.pathname==="/testRecognitionQueue"){
       assert.equal(route.request().method(),"GET");
       assert.equal(route.request().headers().authorization,"Bearer synthetic-token");
     }
     await route.fulfill({status:200,body:asset[0],contentType:asset[1]});
   });
   for(const [url,selector,expected,ncol] of [
     ["/coaches/athletes/","main .grid",5,width<=620?1:width<=1050?2:3],
     ["/coaches/progression/","main .progression-grid",4,width<=650?1:2]
   ]){
     await page.goto(origin+url);
     const cards=page.locator(selector+" > a");
     assert.equal(await cards.count(),expected);
     const cols=await page.locator(selector).evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(" ").length);
     assert.equal(cols,ncol);
     assert.ok(await cards.evaluateAll(es=>es.every(e=>e.getBoundingClientRect().width>120&&e.getBoundingClientRect().height>42)));
     assert.equal(await page.locator("main").evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
     assert.equal(await page.locator("nav[aria-label='Competition tools']").count(),0);
     if(process.env.SCREENSHOT_DIR){
       fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});
       await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,url.includes("progression")?"progression-"+width+"-"+theme+".png":"athlete-"+width+"-"+theme+".png"),fullPage:true});
     }
     console.log("PASS",url,width,height,theme);
   }
   // Verified mock response, no real service or athlete data.
   await page.goto(origin+"/coaches/recognition/");
   await page.getByText("Recognition queues loaded.",{exact:false}).waitFor();
   const counts=[];
   for(const id of ["stripeCount","certificateCount","testingCount","promotionCount","ceremonyCount"])counts.push(await page.locator("#"+id).innerText());
   assert.deepEqual(counts,["1","1","1","0","0"]);
   assert.equal(await page.locator("#queue section").count(),5);
   assert.equal(await page.locator("#queue section a").count(),5);
   console.log("PASS Recognition verified mock counts",width,theme);
   await page.close();
 }
 console.log("PASS 24 isolated Athlete, Progression and Recognition checks");
}finally{await b.close();}
