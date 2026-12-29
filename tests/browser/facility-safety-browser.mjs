import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR,"node_modules/playwright/index.mjs")).href);
const origin="http://facility-fixture.test";
const stub=`export const auth={currentUser:{uid:"synthetic-management"}},functions={};
let document={locationId:"santa-ynez-valley",revision:0,reviewedAt:null,details:{},canEdit:true};
export const httpsCallable=()=>async req=>{
 if(req.action==="locations")return {data:{locations:[{id:"santa-ynez-valley",name:"Santa Ynez"},{id:"lompoc",name:"Lompoc"}],canEdit:true}};
 if(req.action==="get"&&req.locationId==="santa-ynez-valley")return {data:document};
 if(req.action==="get"&&req.locationId==="lompoc")return {data:{locationId:"lompoc",revision:0,reviewedAt:null,details:{},canEdit:true}};
 if(req.action==="save"&&req.confirmed&&req.locationId==="santa-ynez-valley"&&req.revision===document.revision){
  document={locationId:req.locationId,details:req.details,revision:document.revision+1,reviewedAt:1700000000000,canEdit:true};return {data:{revision:document.revision}};
 }
 throw Error("Fixture denies invalid requests");
};`;
const browser=await chromium.launch({headless:true});
try{
 for(const width of [360,1366]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block"});
  const unexpected=[];
  await context.route("**/*",async route=>{
   const u=new URL(route.request().url());
   if(u.href==="https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js")return route.fulfill({body:"export const onAuthStateChanged=(auth,fn)=>{fn(auth.currentUser);return ()=>{};};",contentType:"text/javascript",headers:{"Access-Control-Allow-Origin":"*"}});
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname==="/assets/js/firebase-init.js")return route.fulfill({body:stub,contentType:"text/javascript"});
   if(["/management/shared/management-shell.js","/management/logistics/logistics.js"].includes(u.pathname))return route.fulfill({body:"",contentType:"text/javascript"});
   const accepted=["/management/logistics/index.html","/management/logistics/logistics.css","/assets/css/management-ui.css","/management/hub/management.css","/management/shared/page-guide.css","/assets/js/facility-safety.js","/assets/css/facility-safety.css"];
   if(!accepted.includes(u.pathname))return route.fulfill({status:404,body:"Offline fixture only"});
   return route.fulfill({body:await fs.readFile("public"+u.pathname),contentType:u.pathname.endsWith(".html")?"text/html":u.pathname.endsWith(".css")?"text/css":"text/javascript"});
  });
  const page=await context.newPage();
  await page.goto(origin+"/management/logistics/index.html");
  await page.locator("#facilityLocation").selectOption("santa-ynez-valley");
  await page.locator("#facility-address").fill("Synthetic verified address");
  assert.equal(await page.locator("#facilitySave").isDisabled(),true);
  await page.locator("#facilityConfirmed").check();
  await page.locator("#facilitySave").click();
  await page.locator("#facilityReview").filter({hasText:"Management last reviewed"}).waitFor();
  assert.equal(await page.locator("#facility-address").inputValue(),"Synthetic verified address");
  await page.locator("#facilityLocation").selectOption("lompoc");
  await page.locator("#facilityReview").filter({hasText:"No Management review recorded"}).waitFor();
  assert.equal(await page.locator("#facility-address").inputValue(),"");
  assert.equal(await page.locator("#facilitySave").isDisabled(),true);
  const d=await page.locator(".facility-editor").evaluate(el=>({w:el.clientWidth,scroll:el.scrollWidth}));
  assert.ok(d.scroll<=d.w+1,JSON.stringify(d));assert.deepEqual(unexpected,[]);
  await context.close();
 }
 console.log("Two offline Management form browser checks passed (360 and 1366px).");
}finally{await browser.close();}
