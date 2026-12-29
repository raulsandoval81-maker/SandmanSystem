import assert from "node:assert/strict";
import {pathToFileURL,fileURLToPath} from "node:url";
const project="sandman-combat-staging", origin="https://sandman-combat-staging.web.app";
const keys=["stripeAwards","certificates","testing","promotions","ceremonies"];
const ids=["stripeCount","certificateCount","testingCount","promotionCount","ceremonyCount"];
export function allowed({url,method}) {
  const u=new URL(url);
  if(u.origin===origin) {
    return ["GET","HEAD"].includes(method) &&
      (u.pathname==="/testRecognitionQueue" || u.pathname==="/staging-environment.json" ||
       u.pathname.startsWith("/assets/") || u.pathname.startsWith("/coaches/"));
  }
  if(u.origin==="https://www.gstatic.com")return ["GET","HEAD"].includes(method);
  if(u.origin==="https://identitytoolkit.googleapis.com")return method==="POST"&&["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
  if(u.origin==="https://securetoken.googleapis.com")return method==="POST"&&u.pathname==="/v1/token";
  if(u.origin==="https://firestore.googleapis.com") {
    if(u.pathname==="/google.firestore.v1.Firestore/Listen/channel")
      return ["GET","POST"].includes(method)&&u.searchParams.get("database")===`projects/${project}/databases/(default)`;
    return ["GET","HEAD"].includes(method)&&u.pathname.startsWith(`/v1/projects/${project}/databases/(default)/`);
  }
  return false;
}
async function session(browser,identity,password) {
  assert.match(identity.uid,/^staging-[\w-]+$/);
  assert.match(identity.email,/^[^@\s]+@example\.(com|org|net|invalid)$/);
  const context=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:"block"});
  const page=await context.newPage();
  await page.route("**/*",route=>allowed({url:route.request().url(),method:route.request().method()})?route.continue():route.abort());
  await page.goto(origin+"/staging-environment.json");
  const mark=JSON.parse(await page.locator("body").innerText());
  assert.equal(mark.projectId,project);assert.equal(mark.syntheticDataOnly,true);
  const claims=await page.evaluate(async({email,password,project})=>{
    const {auth}=await import("/assets/js/firebase-init.js");
    const {signInWithEmailAndPassword}=await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    if(auth.app.options.projectId!==project)return null;
    const {user}=await signInWithEmailAndPassword(auth,email,password);
    const {claims}=await user.getIdTokenResult();
    return {uid:user.uid,synthetic:claims.synthetic,aud:claims.aud,environment:claims.environment};
  },{email:identity.email,password,project});
  assert.deepEqual(claims,{uid:identity.uid,synthetic:true,aud:project,environment:"staging"});
  return {page,context};
}
async function main(){
  const cfg=JSON.parse(process.env.P0_STAGING_FIXTURES||"{}").roles;
  const password=process.env.P0_STAGING_PASSWORD;
  assert.equal(cfg.coach.uid,"staging-coach-wrestling");assert.ok(password?.length>=12);
  const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
  const browser=await chromium.launch({headless:true});
  try {
    if(process.argv.includes("--preflight")){
      const {page,context}=await session(browser,cfg.coach,password);
      const scope=await page.evaluate(async()=>{
        const {requireCoach}=await import("/assets/js/coach-guard.js");
        const actor=await requireCoach();
        return {uid:actor.uid,role:actor.role,status:actor.status};
      });
      assert.deepEqual(scope,{uid:cfg.coach.uid,role:"coach",status:"active"});
      await context.close();
      const denied=await session(browser,cfg.athlete,password);
      await denied.context.close();
      console.log("PASS staging synthetic authentication before writes");
      return;
    }
    const {page,context}=await session(browser,cfg.coach,password);
    const response=page.waitForResponse(r=>r.url()===origin+"/testRecognitionQueue"&&r.request().method()==="GET",{timeout:40000});
    await page.goto(origin+"/coaches/recognition/index.html");
    const res=await response;assert.equal(res.status(),200);
    const body=await res.json();assert.equal(body.ok,true);
    for(const key of keys){assert.ok(Array.isArray(body.queue?.[key]));assert.equal(body.system?.[key],body.queue[key].length);}
    await page.locator("#queueStatus").filter({hasText:"Recognition queues loaded."}).waitFor({timeout:30000});
    for(let i=0;i<keys.length;i++)assert.equal(await page.locator("#"+ids[i]).innerText(),String(body.queue[keys[i]].length));
    assert.equal(await page.locator("#queue a").count(),5);
    assert.equal(await page.locator('#queue a[href="/coaches/ceremonies/certificates/queue.html"]').count(),1);
    await page.setViewportSize({width:360,height:780});
    assert.ok(await page.locator("#queueStatus").isVisible());
    const ownerResponse=page.waitForResponse(r=>r.url()===origin+"/testRecognitionQueue"&&r.request().method()==="GET",{timeout:40000});
    await page.goto(origin+"/coaches/ceremonies/certificates/queue.html");
    const ownerRes=await ownerResponse;assert.equal(ownerRes.status(),200);
    const ownerBody=await ownerRes.json();
    assert.equal(ownerBody.system.certificates,ownerBody.queue.certificates.length);
    await page.locator("#countReady").filter({hasText:new RegExp("^"+ownerBody.system.certificates+"$")}).waitFor({timeout:40000});
    await page.locator("#queueStatus").filter({hasText:/certificate(s)? ready|Recognition queue is clear/}).waitFor({timeout:40000});
    assert.equal(await page.locator("#recognitionQueue a").count(),ownerBody.queue.certificates.length);
    await page.goto(origin+"/coaches/progression/queue.html");
    await page.locator('#recentList a[href="/coaches/testing-history/"]').waitFor({timeout:40000});
    assert.equal(await page.locator('#recentList a[href="/coaches/testing-history/"]').count(),1);
    await context.close();
    const denied=await session(browser,cfg.athlete,password);
    const code=await denied.page.evaluate(async()=>{
      const {auth}=await import("/assets/js/firebase-init.js");
      const token=await auth.currentUser.getIdToken();
      const r=await fetch("/testRecognitionQueue",{headers:{Authorization:`Bearer ${token}`},cache:"no-store"});
      return r.status;
    });
    assert.equal(code,403);
    await denied.context.close();
    console.log("PASS signed-in synthetic Coach five-queue counts/history and athlete denial; no writes");
  }finally{await browser.close();}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])await main();
