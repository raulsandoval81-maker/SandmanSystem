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
const six=hub.replace(nutrition,"");
const progression=read("public/coaches/progression/index.html");
const keys=["stripeAwards","certificates","testing","promotions","ceremonies"];
const response={ok:true,system:{stripeAwards:1,certificates:1,testing:1,promotions:0,ceremonies:0},
 queue:Object.fromEntries(keys.map((key,i)=>[key,i<3?[{athleteUid:"fixture-"+i,athleteName:"Synthetic Athlete",stage:"STRIPE_PROGRESS",decision:{tier:1,stripe:4}}]:[]]))};
const assets=new Map([
 ["/coaches/athletes/",[six,"text/html"]],
 ["/coaches/athletes/quick-skill-check.html",[read("public/coaches/athletes/quick-skill-check.html"),"text/html"]],
 ["/coaches/athletes/athlete.html",[read("public/coaches/athletes/athlete.html"),"text/html"]],
 ["/coaches/athletes/athlete-operations.js",[read("public/coaches/athletes/athlete-operations.js"),"text/javascript"]],
 ["/coaches/athletes/athlete-tracking.css",[read("public/coaches/athletes/athlete-tracking.css"),"text/css"]],
 ["/coaches/athletes/athlete-tracking.js",['document.querySelector("[data-athlete-track-protected]").hidden=false; document.querySelector("#athleteTrackStatus").hidden=true;document.querySelector("#athleteName").textContent="Synthetic Athlete";',"text/javascript"]],
 ["/coaches/skill-check/",["<h1>Existing Skill Check destination</h1>","text/html"]],
 ["/assets/js/discipline-policy.js",[read("public/assets/js/discipline-policy.js"),"text/javascript"]],
 ["/assets/js/firebase-init.js",['export const auth={currentUser:{uid:"synthetic-coach"},onAuthStateChanged(fn){window.__authChange=fn;fn(this.currentUser)}};export const functions={};export async function ensureSignedIn(){if(window.__denyCoach)throw Error("denied");return auth.currentUser};export const httpsCallable=()=>async()=>{window.__assessmentCalls=(window.__assessmentCalls||0)+1;if(window.__failAssessment)throw Error("denied");return {data:{pins:window.__emptyAssessment?[]:[{status:"ASSESSMENT_NEEDED"},{status:"IN_ASSESSMENT"},{status:"DONE"}]}}};',"text/javascript"]],
 ["/assets/js/scoped-coach-athletes.js",['export async function getScopedCoachAthletes(opts){window.__rosterCalls=(window.__rosterCalls||0)+1;if(window.__failRoster)throw Error("denied");if(!opts){const entries=[["F4_1000",{publicName:"Ready Fixture",testing:{state:"COOLDOWN",cooldownUntil:{seconds:1}}}],["F4_1001",{publicName:"Cooldown Fixture",testing:{state:"COOLDOWN",cooldownUntil:{seconds:4102444800}}}],["F4_1002",{publicName:"Preparation Fixture",testing:{state:"FREEZE"}}]];return {forEach(fn){for(const [id,data] of entries)fn({id,data:()=>data})}};}if(!opts.confirmedOnly)throw Error("denied");const rows=[["F4_0011",{name:"Synthetic A",disciplineIds:["wrestling","boxing"],disciplines:{boxing:{active:false}}}],["F4_0022",{name:"Synthetic B",disciplineIds:["boxing","muay-thai"]}],["F4_0033",{name:"Archived",rosterStatus:"archived",disciplineIds:["wrestling"]}],["F4_0044",{name:"Unsupported",disciplineIds:["mma"]}]];return {docs:rows.map(([id,data])=>({id,data:()=>data}))}}',"text/javascript"]],
 ["/coaches/testing/",[read("public/coaches/testing/index.html"),"text/html"]],
 ["/coaches/testing/testing-workflow.css",[read("public/coaches/testing/testing-workflow.css"),"text/css"]],
 ["/coaches/testing/testing-operations.js",['const $=id=>document.getElementById(id);if(window.__failTesting){$("testingStatus").textContent="Testing pipeline unavailable.";}else{for(const [id,n] of [["countTestingTotal","2"],["countTestingWatch","1"],["countTestingReadiness","0"],["countTestingScheduled","1"],["countTestingActive","0"]])$(id).textContent=n;$("testingStatus").textContent="2 athletes currently need testing attention.";$("testingWatchStatus").textContent="1 of 10 watchlist spots used.";$("addTestingWatchBtn").disabled=false;$("scheduledQueue").textContent="Synthetic scheduled athlete";}',"text/javascript"]],
 ["/coaches/progression/",[progression,"text/html"]],
 ["/coaches/progression/queue.html",[read("public/coaches/progression/queue.html"),"text/html"]],
 ["/coaches/progression/queue.js",[read("public/coaches/progression/queue.js"),"text/javascript"]],
 ["/coaches/recognition/",[read("public/coaches/recognition/index.html"),"text/html"]],
 ["/coaches/recognition/recognition.js",[read("public/coaches/recognition/recognition.js"),"text/javascript"]],
 ["/coaches/recognition/recognition.css",[read(process.env.RECOGNITION_CSS),"text/css"]],
 ["/assets/css/site.css",[read(process.env.SITE_CSS),"text/css"]],
 ["/coaches/_ui/coach-shell.css",[read(process.env.SHELL_CSS),"text/css"]],
 ["/coaches/_ui/coach-shell.js",[read("public/coaches/_ui/coach-shell.js"),"text/javascript"]],
 ["/assets/js/portal-frame.js",["export function mountFrame(){}","text/javascript"]],
 ["/assets/js/notice-attention.js",["export function drawerRefresh(){return ()=>{}} export function refreshCommunications(){} export function watchAttention(){}","text/javascript"]],
 ["/assets/js/coach-guard.js",['export async function requireCoach(){if(window.__denyCoach)throw Error("denied");return {uid:"synthetic-coach",user:{getIdToken:async()=>"synthetic-token"}};} export function coachLoginUrl(){return "/coaches/auth/login.html";}','text/javascript']],
 ["/testRecognitionQueue",[JSON.stringify(response),"application/json"]]
]);
const b=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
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
     ["/coaches/athletes/","main .grid",6,width<=620?1:width<=1050?2:3],
     ["/coaches/progression/","main .progression-grid",4,width<=650?1:width<=900?2:3]
   ]){
     await page.goto(origin+url);
     if(url==="/coaches/athletes/") {
       await page.getByText("2 requests pending",{exact:true}).waitFor();
       assert.equal(await page.locator("#assessmentCount").getAttribute("data-pending"),"true");
     }
     if(url==="/coaches/progression/"){
       assert.equal(await page.locator(".progression-card--primary").evaluate(e=>getComputedStyle(e).gridColumn),"1 / -1");
       assert.equal(await page.locator(".progression-secondary-label").innerText(),"Recognition tools");
     }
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
   await page.goto(origin+"/coaches/testing/");
   await page.getByText("Synthetic scheduled athlete",{exact:true}).waitFor();
   await page.locator("#testingStatus").waitFor({state:"hidden"});
   assert.equal(await page.locator("#testingWatchStatus").isVisible(),false);
   for(const [id,n] of [["countTestingWatch","1"],["countTestingReadiness","0"],["countTestingScheduled","1"],["countTestingActive","0"]])assert.equal(await page.locator("#"+id).innerText(),n);
   assert.equal(await page.locator("#addTestingWatchBtn").isEnabled(),true);
   assert.equal(await page.getByRole("link",{name:/Open Promotion Queue/}).getAttribute("href"),"/coaches/progression/queue.html");
   assert.equal(await page.locator("main").evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
   await page.evaluate(()=>document.getElementById("testingWatchStatus").textContent="Choose an athlete from the roster first.");
   await page.getByText("Choose an athlete from the roster first.",{exact:true}).waitFor();
   console.log("PASS Testing presentation",width,theme);
   await page.goto(origin+"/coaches/progression/queue.html");
   await page.getByText("Ready Fixture",{exact:true}).waitFor();
   assert.equal(await page.locator("#promotionList .card h3").innerText(),"Ready Fixture");
   assert.equal(await page.locator("#cooldownList .card h3").innerText(),"Cooldown Fixture");
   assert.equal(await page.locator("#freezeList .card h3").innerText(),"Preparation Fixture");
   assert.equal(await page.locator("#recentList").isVisible(),false);
   assert.equal(await page.getByRole("link",{name:"Open Testing Activity History"}).isVisible(),true);
   assert.equal(await page.locator("#promotionList a").getAttribute("href"),"/coaches/testing/coach-athlete-panel.html?id=F4_1000");
   assert.equal(await page.locator("main").evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
   assert.equal(await page.locator(".promotion-page").evaluate(e=>getComputedStyle(e).getPropertyValue("--promotion-accent").trim()),theme==="light"?"#795c0a":"#f0cf67");
   console.log("PASS Promotion Queue",width,theme);
   await page.goto(origin+"/coaches/athletes/quick-skill-check.html");
   await page.locator("#quickSkillForm").waitFor({state:"visible"});
   assert.equal(await page.locator("#quickAthlete option").count(),3);
   await page.locator("#quickAthlete").selectOption("F4_0011");
   assert.equal(await page.locator("#quickDiscipline").inputValue(),"wrestling");
   assert.equal(await page.locator("#quickDiscipline option").count(),2);
   await page.locator("#quickAthlete").selectOption("F4_0022");
   assert.equal(await page.locator("#quickOpen").isDisabled(),true);
   await page.locator("#quickDiscipline").selectOption("muay-thai");
   await page.locator("#quickOpen").click();
   await page.waitForURL("**/coaches/skill-check/?id=F4_0022&discipline=muay-thai");
   await page.goto(origin+"/coaches/athletes/athlete.html?id=F4_0011");
   await page.locator("[data-athlete-track-protected]").waitFor({state:"visible"});
   const themeVars=await page.locator("main").evaluate(e=>({
     theme:document.documentElement.dataset.theme,
     text:getComputedStyle(e).getPropertyValue("--text").trim(),
     panel:getComputedStyle(e).getPropertyValue("--panel").trim(),
     overflow:e.scrollWidth>e.clientWidth+1
   }));
   assert.equal(themeVars.theme,theme);
   assert.equal(themeVars.text,theme==="light"?"#171717":"#f7f7f5");
   assert.equal(themeVars.panel,theme==="light"?"#fffdf7":"#1a252e");
   assert.equal(themeVars.overflow,false);
   assert.ok(await page.locator("#skillCheckLink").evaluate(e=>e.getBoundingClientRect().top<document.querySelector("#attentionList").getBoundingClientRect().top));
   console.log("PASS Quick Skill Check and Tracking",width,theme);
   // Verified mock response, no real service or athlete data.
   await page.goto(origin+"/coaches/recognition/");
   await page.getByText("Recognition queues loaded.",{exact:false}).waitFor();
   const counts=[];
   for(const id of ["stripeCount","certificateCount","testingCount","promotionCount","ceremonyCount"])counts.push(await page.locator("#"+id).innerText());
   assert.deepEqual(counts,["1","1","1","0","0"]);
   assert.equal(await page.locator("#queue section").count(),5);
   assert.equal(await page.locator("#queue section a").count(),5);
   assert.equal(await page.locator(".recognition-grid > a").count(),4);
   assert.equal(await page.locator(".recognition-related > a").count(),3);
   assert.equal(await page.locator("#queue section").first().isVisible(),false);
   assert.equal(await page.locator(".recognition-grid").evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(" ").length),width<=650?1:2);
   assert.equal(await page.locator("main").evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
   assert.equal(await page.locator(".recognition-page").evaluate(e=>getComputedStyle(e).getPropertyValue("--recognition-accent").trim()),theme==="light"?"#795c0a":"#f0cf67");
   assert.equal(await page.getByRole("link",{name:/Certificate Queue/}).first().getAttribute("href"),"/coaches/ceremonies/certificates/queue.html");
   assert.equal(await page.getByRole("link",{name:/Ceremony History/}).getAttribute("href"),"/coaches/ceremonies/history.html");
   if(process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,"recognition-"+width+"-"+theme+".png"),fullPage:true});
   await page.locator(".recognition-details summary").click();
   assert.equal(await page.locator("#queue section a").first().isVisible(),true);
   assert.equal(await page.locator("#queue h3").first().innerText(),"Stripe Progress");
   assert.equal(await page.locator("#queue section a").nth(3).innerText(),"Open Promotion Queue");
   console.log("PASS Recognition verified mock counts, responsive cards and expandable details",width,theme);
   await page.close();
 }
 // Denied, failed, and confirmed zero states are distinct.
 for(const [flag,expected] of [["__denyCoach","Requests unavailable"],["__failAssessment","Requests unavailable"],["__emptyAssessment","No requests pending"]]){
   const page=await b.newPage({viewport:{width:390,height:844}});
   await page.addInitScript(flag=>window[flag]=true,flag);
   await page.route("**/*",async route=>{
     const u=new URL(route.request().url()), asset=u.origin===origin&&assets.get(u.pathname);
     return asset?route.fulfill({status:200,body:asset[0],contentType:asset[1]}):route.abort();
   });
   await page.goto(origin+"/coaches/athletes/");
   await page.getByText(expected,{exact:true}).waitFor();
   if(flag==="__denyCoach") assert.equal(await page.evaluate(()=>window.__assessmentCalls||0),0);
   if(flag==="__denyCoach"){
     await page.goto(origin+"/coaches/athletes/quick-skill-check.html");
     await page.getByText("Sign in as Coach",{exact:true}).waitFor();
     assert.equal(await page.locator("#quickSkillForm").isVisible(),false);
     assert.equal(await page.evaluate(()=>window.__rosterCalls||0),0);
   }
   await page.close();
 }
 const failPage=await b.newPage({viewport:{width:390,height:844}});
 await failPage.addInitScript(()=>window.__failTesting=true);
 await failPage.route("**/*",async route=>{
   const u=new URL(route.request().url()), asset=u.origin===origin&&assets.get(u.pathname);
   return asset?route.fulfill({status:200,body:asset[0],contentType:asset[1]}):route.abort();
 });
 await failPage.goto(origin+"/coaches/testing/");
 await failPage.getByText("Testing pipeline unavailable.",{exact:true}).waitFor();
 assert.equal(await failPage.locator("#countTestingReadiness").innerText(),"—");
 assert.equal(await failPage.locator("#addTestingWatchBtn").isDisabled(),true);
 await failPage.close();
 for(const mode of ["denied","failure","mismatch","zero"]){
   const page=await b.newPage({viewport:{width:390,height:844}});
   if(mode==="denied") await page.addInitScript(()=>window.__denyCoach=true);
   let calls=0;
   await page.route("**/*",async route=>{
     const u=new URL(route.request().url()), asset=u.origin===origin&&assets.get(u.pathname);
     if(!asset)return route.abort();
     if(u.pathname==="/testRecognitionQueue"){
       calls++;
       assert.equal(route.request().method(),"GET");
       assert.equal(route.request().headers().authorization,"Bearer synthetic-token");
       if(mode==="failure") return route.fulfill({status:503,body:"unavailable"});
       const data=JSON.parse(JSON.stringify(response));
       if(mode==="mismatch") data.system.certificates=9;
       if(mode==="zero"){data.system.certificates=0;data.queue.certificates=[];}
       return route.fulfill({status:200,body:JSON.stringify(data),contentType:"application/json"});
     }
     return route.fulfill({status:200,body:asset[0],contentType:asset[1]});
   });
   await page.goto(origin+"/coaches/recognition/");
   await page.locator("#queue[aria-busy=false]").waitFor({state:"attached"});
   assert.equal(await page.locator("#certificateCount").innerText(),mode==="zero"?"0":"—");
   assert.equal(calls,mode==="denied"?0:1);
   assert.equal(await page.locator("#queueStatus").isVisible(),true);
   if(mode==="denied"||mode==="failure") assert.match(await page.locator("#queueStatus").innerText(),/could not be loaded/);
   if(mode==="mismatch") assert.match(await page.locator("#queueStatus").innerText(),/could not be verified/);
   await page.close();
   console.log("PASS Recognition",mode);
 }
 console.log("PASS Athlete entry, Tracking, Progression, Testing presentation, Recognition, and denied/empty states");
}finally{await b.close();}
