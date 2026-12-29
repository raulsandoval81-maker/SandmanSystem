import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {fileURLToPath} from "node:url";
const project="sandman-combat-staging",origin="https://sandman-combat-staging.web.app";
const callable="https://us-central1-sandman-combat-staging.cloudfunctions.net";
export function allowed(req,ids){
  const u=new URL(req.url),m=req.method;
  if(u.origin===origin||u.origin==="https://www.gstatic.com")return ["GET","HEAD"].includes(m);
  if(u.origin==="https://identitytoolkit.googleapis.com")return m==="POST"&&["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
  if(u.origin==="https://securetoken.googleapis.com")return m==="POST"&&u.pathname==="/v1/token";
  if(u.origin==="https://firestore.googleapis.com"){
    if(u.pathname==="/google.firestore.v1.Firestore/Listen/channel")return ["GET","POST"].includes(m)&&u.searchParams.get("database")===`projects/${project}/databases/(default)`;
    return ["GET","HEAD"].includes(m)&&u.pathname.startsWith(`/v1/projects/${project}/databases/(default)/`);
  }
  if(u.origin!==callable||u.pathname!=="/getCoachSafetyProfile")return false;
  if(m==="OPTIONS")return true;
  const b=req.body,d=b?.data;
  return m==="POST"&&b&&Object.keys(b).join()==="data"&&d&&Object.keys(d).join()==="athleteId"&&Object.values(ids).includes(d.athleteId);
}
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
  await page.route("**/*",route=>{
   const r=route.request();let body=null;try{body=r.postDataJSON()}catch{}
   const permitted=allowed({url:r.url(),method:r.method(),body},ids);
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
  for(const key of ["local","visitor"]){
   await page.locator("#athleteSearch").fill(ids[key]);
   await page.locator("#lookupBtn").click();
   const panel=page.locator("#profileBox");
   await panel.getByText("Synthetic Emergency "+key,{exact:true}).waitFor({state:"visible",timeout:25000});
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
