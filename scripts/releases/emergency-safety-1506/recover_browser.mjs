import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {fileURLToPath} from "node:url";
const project="sandman-combat-staging",origin="https://sandman-combat-staging.web.app";
const callable="https://us-central1-sandman-combat-staging.cloudfunctions.net";
import {allowed} from "./stage_browser.mjs";
async function main(){
 const ids=JSON.parse(process.env.SAFETY_FIXTURE_IDS||"{}");
 assert.deepEqual(Object.keys(ids).sort(),["local","visitor"]);
 assert.ok(Object.values(ids).every(x=>/^F8_9[1-9][0-9]{5,18}0[12]$/.test(x)));
 const cfg=JSON.parse(process.env.P0_STAGING_FIXTURES||"{}").roles.coach,password=process.env.P0_STAGING_PASSWORD;
 assert.equal(cfg.uid,"staging-coach-wrestling");
 assert.ok(/@example\.(com|org|net|invalid)$/.test(cfg.email)&&password?.length>=12);
 const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1366,height:900}});
  let requests=0;
  const traces={callable:[],firestore:[],blocked:{},pageErrors:0};
  const kind=url=>{
    const u=new URL(url);
    if(u.origin===callable&&u.pathname==="/getCoachSafetyProfile")return "callable";
    if(u.origin==="https://firestore.googleapis.com")return "firestore";
    if(u.origin===origin)return "staging-hosting";
    if(u.origin==="https://www.gstatic.com")return "firebase-sdk";
    if(u.origin==="https://identitytoolkit.googleapis.com"||u.origin==="https://securetoken.googleapis.com")return "firebase-auth";
    return "other";
  };
  page.on("response",r=>{const k=kind(r.url());if(k==="callable"||k==="firestore")traces[k].push(r.status());});
  page.on("pageerror",()=>{traces.pageErrors++});
  const status=async()=>{
    const msg=await page.locator("#status").textContent().catch(()=>"");
    const known=["Ready.","Preparing safety lookup...","Looking up safety profile...","Coach sign-in required.",
      "No athlete found.","Safety profile loaded.","Safety information unavailable. Confirm with the family or Management.",
      "Multiple athletes match. Enter the exact Sandman ID."];
    return known.includes(msg)?msg:"Unknown/missing screen status";
  };
  await page.route("**/*",route=>{
   const r=route.request();let body=null;try{body=r.postDataJSON()}catch{}
   const permitted=allowed({url:r.url(),method:r.method(),body},ids);
   if(!permitted){const k=kind(r.url());traces.blocked[k]=(traces.blocked[k]||0)+1;}
   if(permitted&&r.method()==="POST"&&new URL(r.url()).pathname==="/getCoachSafetyProfile")requests++;
   return permitted?route.continue():route.abort();
  });
  await page.goto(origin+"/staging-environment.json");
  const marker=JSON.parse(await page.locator("body").innerText());assert.equal(marker.projectId,project);assert.equal(marker.syntheticDataOnly,true);
  const session=await page.evaluate(async({email,password,project})=>{
   const {auth}=await import("/assets/js/firebase-init.js");
   const {signInWithEmailAndPassword}=await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
   if(auth.app.options.projectId!==project)return null;
   const {user}=await signInWithEmailAndPassword(auth,email,password);const {claims}=await user.getIdTokenResult();
   return {uid:user.uid,synthetic:claims.synthetic,aud:claims.aud,environment:claims.environment};
  },{email:cfg.email,password,project});
  assert.deepEqual(session,{uid:cfg.uid,synthetic:true,aud:project,environment:"staging"});
  await page.goto(origin+"/coaches/safety/lookup.html");
  try{
   await page.locator('#lookupBtn[data-safety-ready="true"]').waitFor({state:"visible",timeout:25000});
  }catch(e){console.error("Safety readiness diagnostics",JSON.stringify({status:await status(),requests,...traces}));throw e;}
  for(const key of ["local","visitor"]){
   await page.locator("#athleteSearch").fill(ids[key]);
   await page.locator("#lookupBtn").click();
   const panel=page.locator("#profileBox");
   try{await panel.getByText("Synthetic Emergency "+key,{exact:true}).waitFor({state:"visible",timeout:25000});}
   catch(e){console.error("Safety lookup diagnostics",JSON.stringify({fixture:key,status:await status(),requests,...traces}));throw e;}
   await panel.getByText("Synthetic medical note "+key,{exact:true}).waitFor({state:"visible",timeout:25000});
   assert.match(await panel.innerText(),/Approved enrollment/);
   assert.ok(!(await panel.innerText()).includes("Do not disclose"));
  }
  await page.setViewportSize({width:360,height:780});
  const box=await page.locator("#profileBox").boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=361);
  assert.equal(requests,2);
  console.log("PASS signed-in synthetic safety profile on desktop and phone; no application writes.");
 }finally{await browser.close();}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])await main();
