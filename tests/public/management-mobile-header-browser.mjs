import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR,"node_modules/playwright/index.mjs")).href);
const root=path.resolve("public"),origin="http://management-header-fixture.test";
const pages=[
 "connect/admissions-requests/index.html","connect/admissions/calculator/index.html","connect/admissions/index.html","connect/appointments/index.html","connect/leads/index.html","connect/proposals/activity/index.html","connect/proposals/index.html","intake-management/index.html","intake-management/review.html","management/attendance/index.html","management/billing/index.html","management/competition/index.html","management/enrollment-flow/index.html","management/hub/index.html","management/inbox/index.html","management/inventory/index.html","management/logistics/index.html","management/manual-edge-case-proposal/index.html","management/members/index.html","management/membership-tools/index.html","management/pipeline-history/activity/index.html","management/pipeline-history/index.html","management/pricing/index.html","management/reports/index.html","management/schedule/index.html","management/xp-adjustments/index.html"
];
const representative=["management/hub/index.html","management/pipeline-history/index.html","management/inbox/index.html","management/billing/index.html","connect/leads/index.html","intake-management/index.html"];
const cases=[...pages.map(page=>({page,width:375,height:812})),...representative.flatMap(page=>[[320,640],[390,844],[667,375],[844,390],[1366,900]].map(([width,height])=>({page,width,height})))];
const adapter=`<script type="module">
import {ensureManagementShellFrame} from "/management/shared/management-shell-frame.js";
import {mountFrame} from "/assets/js/portal-frame.js";
const shell=ensureManagementShellFrame(),header=shell.querySelector(".management-main > .management-header"),toggle=shell.querySelector("#menuToggleBtn"),drawer=shell.querySelector("#managementSidebar");
const who=header.querySelector(".identity"); if(who)who.textContent="Synthetic management account with long location name and role";
toggle.addEventListener("click",()=>{const open=toggle.getAttribute("aria-expanded")!=="true";toggle.setAttribute("aria-expanded",String(open));drawer.classList.toggle("is-open",open);});
mountFrame({role:"Management",header,toggle,drawer,host:shell.querySelector(".management-main")});
document.documentElement.dataset.fixtureReady="true";
</script>`;
const browser=await chromium.launch({headless:true});
let checked=0;
try{
 for(const c of cases){
  const context=await browser.newContext({viewport:{width:c.width,height:c.height},serviceWorkers:"block",isMobile:c.width<821,hasTouch:c.width<1001});
  const errors=[];
  await context.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){if(["fetch","xhr"].includes(req.resourceType()))errors.push("external-data");return route.abort();}
   if(req.method()!=="GET"){errors.push("write");return route.abort();}
   let file=u.pathname.slice(1); if(file.endsWith("/"))file+="index.html";
   const at=path.resolve(root,file);
   if(!at.startsWith(root+path.sep))return route.abort();
   if(req.resourceType()==="document"){
    if(file!==c.page)return route.abort();
    let s=await fs.readFile(at,"utf8");
    s=s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<\/body>/i,adapter+"</body>");
    return route.fulfill({body:s,contentType:"text/html"});
   }
   if(file==="/management/shared/management-shell-frame.js"||file==="management/shared/management-shell-frame.js"||file==="assets/js/portal-frame.js")return route.fulfill({body:await fs.readFile(at),contentType:"text/javascript"});
   if(req.resourceType()==="stylesheet"){
    try{return route.fulfill({body:await fs.readFile(at),contentType:"text/css"})}catch{return route.fulfill({status:404,body:"fixture stylesheet absent"})}
   }
   if(["fetch","xhr"].includes(req.resourceType()))errors.push("data");
   return route.abort();
  });
  const page=await context.newPage();
  await page.goto(origin+"/"+c.page,{waitUntil:"load"});
  await page.waitForFunction(()=>document.documentElement.dataset.fixtureReady==="true"&&[...document.styleSheets].some(x=>x.href?.endsWith("/assets/css/portal-frame.css")));
  const mobile=c.width<=820||(c.width<=1000&&c.height<=500);
  const header=page.locator(".management-main > .management-header");
  const geom=await header.evaluate(el=>{const x=el.getBoundingClientRect(),a=el.querySelector(".header-actions"),i=el.querySelector(".management-header__identity");return {position:getComputedStyle(el).position,width:x.width,height:x.height,left:x.left,right:x.right,scroll:el.scrollWidth,client:el.clientWidth,actions:a?.getBoundingClientRect().width||0,identity:i?.getBoundingClientRect().width||0,viewport:innerWidth}});
  assert.equal(geom.position,mobile?"relative":"sticky",JSON.stringify({case:c,geom}));
  if(mobile){
   assert.ok(geom.height<=100,JSON.stringify({case:c,geom}));
   assert.ok(geom.scroll<=geom.client+2,JSON.stringify({case:c,geom}));
   assert.ok(geom.actions<=geom.width*.45,JSON.stringify({case:c,geom}));
   assert.ok(geom.identity>=65,JSON.stringify({case:c,geom}));
   assert.ok(geom.right<=geom.viewport+2,JSON.stringify({case:c,geom}));
  }
  const guide=header.locator(".management-guide-slot--header > details");
  if(await guide.count()){
   const summary=guide.locator("summary");
   assert.ok(await summary.isVisible(),c.page);
   await summary.click();
   assert.equal(await guide.getAttribute("open"),"");
   const body=guide.locator(".management-page-guide__body");
   assert.ok(await body.isVisible(),c.page);
   if(mobile){
    const g=await body.evaluate(el=>({height:el.getBoundingClientRect().height,max:innerHeight,right:el.getBoundingClientRect().right,left:el.getBoundingClientRect().left,viewport:innerWidth}));
    assert.ok(g.height<=g.max*.51+3&&g.right<=g.viewport+2&&g.left>=-2,JSON.stringify({case:c,g}));
   }
   assert.ok((await header.boundingBox()).height<=geom.height+2,c.page);
   await summary.press("Escape");
   assert.equal(await guide.getAttribute("open"),null,c.page);
  }
  if(c.width<=820){
   const toggle=header.locator("#menuToggleBtn");
   assert.ok(await toggle.isVisible(),c.page);
   const box=await toggle.boundingBox();assert.ok(box.width>=42&&box.height>=42,c.page);
   await toggle.click();assert.equal(await toggle.getAttribute("aria-expanded"),"true");
   await toggle.click();assert.equal(await toggle.getAttribute("aria-expanded"),"false");
  }
  if(c.page==="management/pipeline-history/index.html"){
   const search=page.locator("#historySearch");await search.scrollIntoViewIfNeeded();
   assert.ok(await search.isVisible());await search.fill("Synthetic search");
   if(mobile)assert.ok((await header.boundingBox()).y<=1);
  }
  assert.deepEqual(errors,[]);
  checked++;await context.close();
 }
 console.log(checked+" Management shared-header offline real-markup viewport checks passed. No authentication, backend or production data requests.");
}finally{await browser.close()}
