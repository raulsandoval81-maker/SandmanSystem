import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {pathToFileURL,fileURLToPath} from "node:url";
import {writeFileSync} from "node:fs";
const project="sandman-combat-staging",origin="https://sandman-combat-staging.web.app";
const call="https://us-central1-"+project+".cloudfunctions.net/readYouthCurriculumPreview";
const app="913418a340ac9936ce0ca338d4bb38b69e2907f4";
const version="sites/sandman-combat-staging/versions/b6484f85f7567e35";
const owner="F8_STAGING_YOUTH1587_OWNER",other="F8_STAGING_YOUTH1587_UNRELATED";
export function allowed(raw,method) {
  const u=new URL(raw);
  if(u.origin===origin)return ["GET","HEAD"].includes(method);
  if(u.origin==="https://www.gstatic.com")return ["GET","HEAD"].includes(method);
  if(u.origin==="https://identitytoolkit.googleapis.com")return method==="POST"&&["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
  if(u.origin==="https://securetoken.googleapis.com")return method==="POST"&&u.pathname==="/v1/token";
  if(u.origin==="https://firestore.googleapis.com"){
    if(u.pathname==="/google.firestore.v1.Firestore/Listen/channel")
      return ["GET","POST"].includes(method)&&u.searchParams.get("database")===`projects/${project}/databases/(default)`;
    return ["GET","HEAD"].includes(method)&&u.pathname.startsWith(`/v1/projects/${project}/databases/(default)/`);
  }
  return u.href===call&&["POST","OPTIONS"].includes(method);
}
export function policySelftest(){
  const db=encodeURIComponent(`projects/${project}/databases/(default)`);
  const listen="https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel?database="+db;
  assert.equal(allowed(call,"POST"),true);
  assert.equal(allowed(call.replace(project,"sandmandashboard"),"POST"),false);
  assert.equal(allowed(call.replace("readYouthCurriculumPreview","xpHttp"),"POST"),false);
  assert.equal(allowed(listen,"POST"),true);
  assert.equal(allowed(listen.replace("/Listen/","/Write/"),"POST"),false);
  assert.equal(allowed(listen.replace(project,"sandmandashboard"),"POST"),false);
  assert.equal(allowed(origin+"/curriculum/youth-preview/","GET"),true);
  assert.equal(allowed(origin+"/curriculum/youth-preview/","POST"),false);
}
async function main(){
  policySelftest();
  if(process.argv.includes("--selftest"))return;
  assert.equal(process.env.YOUTH_STAGE_ASSETS_VERIFIED,"true","Live staged asset proof required");
  const require=createRequire(import.meta.url);
  const p=require(process.env.YOUTH_COMPILED_POLICY);
  const cfg=JSON.parse(process.env.P0_STAGING_FIXTURES||"{}").roles;
  const password=process.env.P0_STAGING_PASSWORD;
  assert.ok(password?.length>=12);
  const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
  const browser=await chromium.launch({headless:true,args:["--disable-dev-shm-usage"]});
  function url(view,discipline,extra={}){
    return origin+"/curriculum/youth-preview/?"+new URLSearchParams({view,discipline,...extra});
  }
  async function session(role){
    const c=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:"block"});
    await c.route("**/*",route=>allowed(route.request().url(),route.request().method())?route.continue():route.abort());
    const page=await c.newPage();
    await page.goto(origin+"/staging-environment.json");
    const marker=JSON.parse(await page.locator("body").innerText());
    assert.equal(marker.projectId,project);assert.equal(marker.syntheticDataOnly,true);
    if(role){
      const id=cfg[role];assert.match(id.uid,/^staging-[\w-]+$/);assert.match(id.email,/@example\.(?:com|org|net|invalid)$/);
      const out=await page.evaluate(async({email,password,project})=>{
        const {auth}=await import("/assets/js/firebase-init.js");
        const {signInWithEmailAndPassword}=await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
        if(auth.app.options.projectId!==project)return null;
        const {user}=await signInWithEmailAndPassword(auth,email,password);
        const {claims}=await user.getIdTokenResult();
        return {uid:user.uid,synthetic:claims.synthetic,aud:claims.aud,environment:claims.environment};
      },{email:id.email,password,project});
      assert.deepEqual(out,{uid:id.uid,synthetic:true,aud:project,environment:"staging"});
      if(role==="coach")await page.evaluate(()=>{sessionStorage.setItem("sandman_curriculum_location_v1","santa-ynez-valley");localStorage.setItem("coachHubTheme","night");});
      if(role==="athlete")await page.evaluate(()=>localStorage.setItem("sandman-athlete-theme","night"));
    }
    return {c,page};
  }
  async function responsive(page){
    for(const width of [1366,360]){
      await page.setViewportSize({width,height:800});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      assert.ok(await page.locator("main h1").isVisible());
    }
    await page.setViewportSize({width:1366,height:900});
  }
  async function visible(page,view,discipline,tier,extra={}){
    const expected=p.previewResponse(discipline,tier);
    await page.goto(url(view,discipline,extra));
    await page.locator("#status").filter({hasText:"Choose a rank to explore its lessons."}).waitFor({timeout:40000});
    const actual=await page.locator("#content li a").evaluateAll(els=>els.map(a=>({id:new URL(a.href).searchParams.get("card"),title:a.textContent})));
    assert.deepEqual(actual,expected.cards.map(({id,title})=>({id,title})));
    const d=page.locator("#content details").first();await d.locator("summary").click();
    await responsive(page);
    if(view!=="admin")assert.equal(await page.evaluate(()=>document.documentElement.style.colorScheme),"dark");
    const card=expected.cards[0],first=d.locator("li a").first();await first.click();
    await page.locator("#status").filter({hasText:card.rank}).waitFor({timeout:40000});
    assert.equal(await page.locator("h1").innerText(),card.title);
    const detail=p.previewResponse(discipline,tier,card.id).cards[0];
    assert.match(await page.locator("#content").innerText(),/Learning objective/);
    assert.equal(await page.locator("#content p").first().innerText(),detail.objective);
    const prior=await page.locator("#content li a").evaluateAll(els=>els.map(a=>new URL(a.href).searchParams.get("card")));
    assert.deepEqual(prior,detail.prerequisites.map(x=>x.id));
    await responsive(page);
    return expected;
  }
  async function denied(page,address){
    await page.goto(address);
    await page.locator("#status").filter({hasText:"Preview unavailable."}).waitFor({timeout:40000});
    assert.equal(await page.locator("#content").innerText(),"");assert.equal(await page.locator("#content a").count(),0);
  }
  try{
    console.log("Checking Admin");
    const admin=await session("admin");
    for(const discipline of ["wrestling","boxing","muay-thai"]){
      assert.equal((await visible(admin.page,"admin",discipline,"staff")).cards.length,121);
    }
    await admin.c.close();
    console.log("Checking Coach");
    const coach=await session("coach");
    for(const discipline of ["wrestling","muay-thai"]){
      assert.equal((await visible(coach.page,"coach",discipline,"staff")).cards.length,121);
    }
    await denied(coach.page,url("coach","boxing"));await denied(coach.page,url("admin","wrestling"));
    await coach.c.close();
    console.log("Checking Athlete");
    const athlete=await session("athlete");
    const audience={rank:0,extension:false};
    const shown=await visible(athlete.page,"athlete","wrestling",audience,{athleteId:owner});
    assert.equal(shown.cards.length,14);
    const locked=p.previewResponse("wrestling","staff").cards.find(c=>!shown.cards.some(x=>x.id===c.id));
    assert.ok(locked);
    await denied(athlete.page,url("athlete","wrestling",{athleteId:owner,card:locked.id}));
    await denied(athlete.page,url("athlete","wrestling",{athleteId:other}));
    await denied(athlete.page,url("admin","wrestling"));await athlete.c.close();
    const anonymous=await session(null);
    await denied(anonymous.page,url("athlete","wrestling",{athleteId:owner}));await anonymous.c.close();
    writeFileSync(process.env.YOUTH_BROWSER_RECEIPT,JSON.stringify({status:"PASS_YOUTH_1587_STAGE_BROWSER",project,referenceVersion:version,application:app,publicAssetsVerified:true,admin:true,coach:true,athlete:true,lockedDenied:true,unrelatedDenied:true,anonymousDenied:true,desktopMobile:true,writes:0})+"\n");
    console.log("PASS signed-in staging browser roles, ranks, exact links, details, denied access, desktop/mobile");
  }finally{await browser.close();}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])await main();
