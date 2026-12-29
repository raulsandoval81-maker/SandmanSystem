import assert from "node:assert/strict";
import {pathToFileURL,fileURLToPath} from "node:url";
const project="sandman-combat-staging",origin="https://sandman-combat-staging.web.app";
const endpoint="https://us-central1-sandman-combat-staging.cloudfunctions.net/facilitySafety";
const locationId="santa-ynez-valley";
export function fixture(run){
 assert.match(run,/^[1-9][0-9]{5,18}$/);
 return {address:"SYNTHETIC STAGING ONLY "+run,firstAid:"Synthetic first aid "+run,aed:"",exits:"",hospital:"",contacts:""};
}
function exactKeys(v,keys){return v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.slice().sort().join();}
export function allowed(req,mode,run){
 const u=new URL(req.url),m=req.method;
 if(u.origin===origin||u.origin==="https://www.gstatic.com")return ["GET","HEAD"].includes(m);
 if(u.origin==="https://identitytoolkit.googleapis.com")return m==="POST"&&["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
 if(u.origin==="https://securetoken.googleapis.com")return m==="POST"&&u.pathname==="/v1/token";
 if(u.origin==="https://firestore.googleapis.com"){
  if(u.pathname==="/google.firestore.v1.Firestore/Listen/channel")return ["GET","POST"].includes(m)&&u.searchParams.get("database")===`projects/${project}/databases/(default)`;
  return ["GET","HEAD"].includes(m)&&u.pathname.startsWith(`/v1/projects/${project}/databases/(default)/`);
 }
 if(u.origin+u.pathname!==endpoint)return false;
 if(m==="OPTIONS")return true;
 if(m!=="POST"||!exactKeys(req.body,["data"]))return false;
 const d=req.body.data;
 if(exactKeys(d,["action"])&&d.action==="locations")return true;
 if(exactKeys(d,["action","locationId"])&&d.action==="get"&&d.locationId===locationId)return true;
 const detail=fixture(run);
 return mode==="management"&&exactKeys(d,["action","locationId","revision","confirmed","details"])&&d.action==="save"&&d.locationId===locationId&&d.revision===0&&d.confirmed===true&&exactKeys(d.details,Object.keys(detail))&&Object.keys(detail).every(k=>detail[k]===d.details[k]);
}
export function browserFixtures(manifest,password){
 assert.ok(typeof password==="string"&&password.length>=12,"Protected synthetic fixture password unavailable");
 const cfg=manifest?.roles;
 for(const role of ["management","coach","athlete"]){
  assert.match(cfg?.[role]?.uid||"",/^staging-[A-Za-z0-9_-]{1,120}$/,"Invalid protected "+role+" UID");
  assert.match(cfg[role].email||"",/^[-+.\w]+@example\.(com|org|net|invalid)$/,"Invalid protected "+role+" email");
 }
 assert.equal(cfg.coach.uid,"staging-coach-wrestling");
 assert.equal(new Set([cfg.management.uid,cfg.coach.uid,cfg.athlete.uid,"staging-outsider-coach"]).size,4);
 assert.equal(new Set([cfg.management.email.toLowerCase(),cfg.coach.email.toLowerCase(),cfg.athlete.email.toLowerCase(),"coach.outsider@example.invalid"]).size,4);
 return cfg;
}
async function main(){
 const run=process.env.FACILITY_TEST_RUN,details=fixture(run),password=process.env.P0_STAGING_PASSWORD;
 const cfg=browserFixtures(JSON.parse(process.env.P0_STAGING_FIXTURES||"{}"),password);
 const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
 const browser=await chromium.launch({headless:true});
 try{
  for(const mode of ["management","coach"]){
   const identity=cfg[mode];assert.match(identity.email,/^[^@\s]+@example\.(com|org|net|invalid)$/);
   const context=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:"block"});
   const page=await context.newPage();let saves=0;
   await page.route("**/*",route=>{
    const req=route.request();let body=null;try{body=req.postDataJSON()}catch{}
    const permitted=allowed({url:req.url(),method:req.method(),body},mode,run);
    if(permitted&&body?.data?.action==="save"){
     saves++;if(saves!==1)return route.abort();
    }
    return permitted?route.continue():route.abort();
   });
   await page.goto(origin+"/staging-environment.json");
   const marker=JSON.parse(await page.locator("body").innerText());
   assert.equal(marker.projectId,project);assert.equal(marker.syntheticDataOnly,true);
   const session=await page.evaluate(async({email,password,project})=>{
    const {auth}=await import("/assets/js/firebase-init.js");
    const {signInWithEmailAndPassword}=await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    if(auth.app.options.projectId!==project)return null;
    const {user}=await signInWithEmailAndPassword(auth,email,password);
    const {claims}=await user.getIdTokenResult();
    return {uid:user.uid,synthetic:claims.synthetic,aud:claims.aud,environment:claims.environment};
   },{email:identity.email,password,project});
   assert.deepEqual(session,{uid:identity.uid,synthetic:true,aud:project,environment:"staging"});
   await page.goto(origin+(mode==="management"?"/management/logistics/index.html":"/coaches/safety/facility.html"));
   await page.locator("#facilityLocation").selectOption(locationId,{timeout:30000});
   if(mode==="management"){
    await page.locator("#facilityReview").filter({hasText:"No Management review recorded"}).waitFor({timeout:25000});
    for(const [key,value] of Object.entries(details))await page.locator("#facility-"+key).fill(value);
    assert.ok(await page.locator("#facilitySave").isDisabled());
    await page.locator("#facilityConfirmed").check();
    await page.locator("#facilitySave").click();
    await page.locator("#facilityReview").filter({hasText:"Management last reviewed"}).waitFor({timeout:30000});
    assert.equal(await page.locator("#facility-address").inputValue(),details.address);
    assert.equal(saves,1);
   }else{
    await page.locator("#facility-address").filter({hasText:details.address}).waitFor({timeout:25000});
    assert.equal(await page.locator("#facility-aed").innerText(),"Not verified");
    assert.equal(await page.locator("#facilityForm").count(),0);
    assert.equal(saves,0);
   }
   await page.setViewportSize({width:360,height:780});
   const d=await page.locator(mode==="management"?".facility-editor":".facility-selector").evaluate(el=>({w:el.clientWidth,scroll:el.scrollWidth}));
   assert.ok(d.scroll<=d.w+1,"Facility tool overflows on phone");
   await context.close();
  }
  console.log("PASS signed-in synthetic Management save and Coach read on desktop and phone");
 }finally{await browser.close();}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])await main();
