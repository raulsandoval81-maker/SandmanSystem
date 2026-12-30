import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_DIR+"/node_modules/playwright/index.mjs"));
const origin="https://synthetic.invalid";
const base="/coaches/safety/";
const browser=await chromium.launch({headless:true});
const tools=["lookup","protocols","medical","facility"];
const fixture=role=>`
const allowed=${role==="coach"};
export const auth={currentUser:${role==="out"?"null":'{uid:"fixture"}'},onAuthStateChanged:f=>f(auth.currentUser)};
export const ensureSignedIn=async()=>auth.currentUser,functions={},db={},limit=()=>{},onSnapshot=()=>{};
export const doc=()=>({}),getDoc=async()=>({data:()=>({status:"active",role:allowed?"coach":"guest",locationIds:["north"]})});
export const collection=(_,name)=>name,query=(name,q)=>({name,q}),where=(...q)=>q;
export const getDocs=async({name,q})=>{
 if(!allowed||name!=="athletes") throw Error("denied");
 const ok=q.join() === "locationId,==,north";
 return {docs:ok?[{id:"SYN",data:()=>({locationId:"north"})}]:[]};
};
export const httpsCallable=(_,name)=>async req=>{
 if(!allowed) throw Error("denied");
 if(name==="getCoachSafetyProfile"&&req.athleteId==="SYN")return {data:{athleteId:"SYN",medical:"PRIVATE_FIXTURE",medicalSource:"enrollment",enrollmentStatus:"matched"}};
 if(name==="facilitySafety"&&req.action==="locations")return {data:{locations:[{id:"north",name:"North"}],canEdit:false}};
 if(name==="facilitySafety"&&req.action==="get"&&req.locationId==="north")return {data:{locationId:"north",revision:1,details:{address:"PRIVATE_FIXTURE"}}};
 throw Error("unexpected request");
};`;
let cases=0;
try {
 for(const role of ["coach","guest","out"]) for(const width of role==="coach"?[360,768,1366]:[360]) for(const theme of ["light","dark"]){
  const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:"block"});
  const unexpected=[];
  await context.route("**/*",async route=>{
   const u=new URL(route.request().url()),p=u.pathname;
   const js=body=>route.fulfill({contentType:"text/javascript",body});
   if(u.href==="https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js")
    return route.fulfill({contentType:"text/javascript",headers:{"Access-Control-Allow-Origin":origin},body:"export const onAuthStateChanged=(a,f)=>a.onAuthStateChanged(f)"});
   if(u.origin!==origin||route.request().method()!=="GET"){unexpected.push("network");return route.abort();}
   if(p==="/assets/js/firebase-init.js")return js(fixture(role));
   if(p==="/favicon.ico")return route.fulfill({status:204});
   const body=await fs.readFile(process.env.PREVIEW+p).catch(()=>null);
   if(!body){unexpected.push(p);return route.abort();}
   return route.fulfill({body,contentType:p.endsWith(".js")?"text/javascript":p.endsWith(".css")?"text/css":"text/html"});
  });
  await context.addInitScript(t=>localStorage.setItem("coachHubTheme",t),theme);
  const page=await context.newPage();
  page.setDefaultTimeout(7000);
  const home=()=>page.goto(origin+base+"index.html");
  await home();
  const card=k=>page.locator('[data-tool="'+k+'"]');
  const toggle=k=>card(k).locator("summary").click();
  const open=async k=>{
   await toggle(k);
   const frame=card(k).frameLocator("iframe");
   await frame.locator("main.safety-page").waitFor({state:"visible",timeout:10000});
   assert.equal(await page.locator("iframe").count(),1);
   assert.equal(await page.locator("details[open]").count(),1);
   await frame.locator(`html[data-theme="${theme}"]`).waitFor({state:"attached",timeout:10000});
   assert.equal(await frame.locator("html").getAttribute("data-theme"),theme);
   assert.ok(await card(k).evaluate(el=>el.querySelector("iframe").getBoundingClientRect().top>=el.querySelector("summary").getBoundingClientRect().bottom));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   return frame;
  };
  for(const k of tools){
   const frame=await open(k);
   if(k==="lookup"){
    await frame.locator('[data-safety-ready="true"]').waitFor();
    await frame.locator("#athleteSearch").fill("SYN");
    await frame.locator("#lookupBtn").click();
    const box=frame.locator("#profileBox");
    if(role==="coach"){
     await box.filter({hasText:/PRIVATE_FIXTURE/}).waitFor({state:"visible",timeout:10000});
     assert.match(await box.innerText(),/PRIVATE_FIXTURE/);
     await frame.locator("#athleteSearch").fill("OTHER_LOCATION");
     await frame.locator("#lookupBtn").click();
     await frame.locator("#status").filter({hasText:/No athlete found/}).waitFor({state:"visible",timeout:10000});
     assert.match(await frame.locator("#status").innerText(),/No athlete found/);
    }else {
     const status=frame.locator("#status");
     await status.filter({hasText:/unavailable|sign-in required/i}).waitFor({state:"visible",timeout:10000});
     assert.match(await status.innerText(),/unavailable|sign-in required/i);
     assert.doesNotMatch(await frame.locator("body").innerText(),/PRIVATE_FIXTURE/);
    }
    assert.equal(await box.textContent(),"");
   }
   if(k==="facility"){
    if(role==="coach"){
     await frame.locator("#facilityLocation").selectOption("north");
     await frame.locator("#facility-address").filter({hasText:/^PRIVATE_FIXTURE$/}).waitFor({state:"visible",timeout:10000});
     assert.equal(await frame.locator("#facility-address").innerText(),"PRIVATE_FIXTURE");
     assert.equal(await frame.locator('#facilityLocation option[value="south"]').count(),0);
    }else {
     const status=frame.locator("#facilityStatus");
     // The embedded page can be visible while its asynchronous access check is pending.
     // Wait for the exact denial state, not merely for the iframe or loading label.
     await status.filter({hasText:/unavailable|sign in/i}).waitFor({state:"visible",timeout:10000});
     assert.match(await status.innerText(),/unavailable|sign in/i);
     assert.doesNotMatch(await frame.locator("body").innerText(),/PRIVATE_FIXTURE/);
    }
   }
   assert.equal(await frame.locator("body").evaluate(async()=>!JSON.stringify([localStorage,sessionStorage]).includes("PRIVATE_FIXTURE") && !(await caches.keys()).length && !(await indexedDB.databases()).length),true);
   await toggle(k);
   await page.waitForFunction(()=>!document.querySelector("iframe"));
   await open(k);
   assert.doesNotMatch(await card(k).frameLocator("iframe").locator("body").innerText(),/PRIVATE_FIXTURE/);
   await card(k).locator("a.safety-secondary").click();
   await page.waitForURL(origin+base+k+".html");
   await page.locator("main.safety-page").waitFor();
   await home();
   cases++;
  }
  for(const k of tools)await open(k);
  await page.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
  assert.equal(await page.locator("iframe").count(),0);
  assert.deepEqual(unexpected,[]);
  await context.close();
 }
 console.log(cases,"staging markup tool checks passed with isolated synthetic auth and transport");
}finally{await browser.close();}
