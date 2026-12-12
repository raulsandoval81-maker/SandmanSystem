import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { Firestore } from "@google-cloud/firestore";

const project = "sandman-combat-staging";
const origin = "https://" + project + ".web.app";
const route = "/athletes/daily-habits/";
const database = "projects/" + project + "/databases/(default)";
const version = "sites/" + project + "/versions/85ea8c382620f4e1";
const rules = "projects/" + project + "/rulesets/5972a9cc-aeb9-44fd-960c-9f19f2939ce8";
const apiKey = "AIzaSyAdUNx3-YYon4GEqGAOaLYK2N-3bfEefZI";
const run = process.env.GITHUB_RUN_ID;
let phase = "staging boundary";

function check(ok, diagnostic="unexpected-result") {
  if (!ok) throw Object.assign(new Error("Check did not match the expected result"),{diagnostic});
}
async function read(url, token) {
  const res = await fetch(url, { redirect:"error", signal:AbortSignal.timeout(20000),
    headers:token ? {Authorization:"Bearer "+token} : {"Cache-Control":"no-cache"} });
  if (!res.ok) throw new Error("Boundary request failed: HTTP " + res.status);
  return res.json();
}
async function checkRelease(token) {
  const marker = await read(origin + "/staging-environment.json?" + run);
  assert.deepEqual(marker,{environment:"staging",projectId:project,syntheticDataOnly:true});
  const [release,rule] = await Promise.all([
    read("https://firebasehosting.googleapis.com/v1beta1/sites/" + project + "/releases?pageSize=1",token),
    read("https://firebaserules.googleapis.com/v1/projects/" + project + "/releases/cloud.firestore",token)
  ]);
  check(release.releases[0].version.name === version && rule.rulesetName === rules);
}
function allowed(request) {
  const u = new URL(request.url()), verb = request.method();
  if (u.origin === origin || u.origin === "https://www.gstatic.com")
    return ["GET","HEAD"].includes(verb);
  if (u.origin === "https://identitytoolkit.googleapis.com")
    return verb==="POST" && u.searchParams.get("key")===apiKey
      && ["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
  if (u.origin === "https://securetoken.googleapis.com")
    return verb==="POST" && u.searchParams.get("key")===apiKey && u.pathname==="/v1/token";
  if (u.origin === "https://firestore.googleapis.com") {
    if (["GET","HEAD"].includes(verb) && u.pathname.startsWith("/v1/"+database+"/")) return true;
    return /^\/google\.firestore\.v1\.Firestore\/(Listen|Write)\/channel$/.test(u.pathname)
      && ["GET","POST"].includes(verb) && u.searchParams.get("database")===database;
  }
  return false;
}
function browserLoginInput({email,password,uid,coach}, project, run) {
  return {email,password,uid,coach,project,run};
}
async function signIn(page, account) {
  try { await page.goto(origin+"/staging-environment.json",{waitUntil:"domcontentloaded"}); }
  catch { check(false,"staging-login-page"); }
  const input=browserLoginInput(account,project,run);
  const result=await page.evaluate(async ({ email,password,uid,project,run,coach }) => {
    let checkpoint="firebase-bootstrap";
    try {
    const { auth } = await import("/assets/js/firebase-init.js");
    if (auth.app.options.projectId !== project) throw new Error("Unexpected Firebase project");
    const { signInWithEmailAndPassword } = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    checkpoint="firebase-sign-in";
    const { user } = await signInWithEmailAndPassword(auth,email,password);
    checkpoint="verify-synthetic-claims";
    const { claims } = await user.getIdTokenResult();
    if (user.uid!==uid || claims.aud!==project || claims.synthetic!==true
        || claims.environment!=="staging" || claims.dailyHabitsRun!==run)
      throw new Error("Unexpected synthetic identity");
    if (coach) return {ok:true,hub:null};
    checkpoint="resolve-athlete";
    const { resolveSignedInSelfAthlete } = await import("/assets/js/athlete-dashboard-data.js");
    const { athleteId,athlete } = await resolveSignedInSelfAthlete();
    if (athleteId!==uid || athlete?.synthetic!==true || athlete.dailyHabitsRun!==run)
      throw new Error("Unexpected athlete profile");
    checkpoint="resolve-drawer-route";
    const { athleteHubPage } = await import("/assets/js/athlete-journey-routes.js");
    return {ok:true,hub:athleteHubPage(athlete,athleteId)};
    } catch (error) {
      const code = /^(?:auth\/[a-z-]+|permission-denied|unavailable)$/.test(error?.code||"") ? error.code : "unexpected-result";
      return {ok:false,diagnostic:checkpoint+":"+code};
    }
  }, input).catch(()=>({ok:false,diagnostic:"browser-login-evaluation"}));
  check(result.ok,result.diagnostic);
  return result.hub;
}
async function drawer(page, hub, uid) {
  check(["/athletes/hub/mini-hub.html","/athletes/hub/full-hub.html"].includes(hub));
  await page.goto(origin+hub+"?id="+encodeURIComponent(uid),{waitUntil:"domcontentloaded"});
  await page.waitForURL(u=>u.origin===origin && u.pathname===hub && u.searchParams.get("id")===uid);
  const button=page.locator('button[aria-controls="athleteDrawer"]:enabled');
  await button.waitFor({state:"visible"});
  await button.press("Enter");
  const link=page.locator('#athleteDrawer[aria-hidden="false"] a[data-athlete-label="Daily Habits"]');
  await link.waitFor();
  check(await link.count()===1,"drawer-link-count");
  const href=new URL(await link.getAttribute("href"),origin);
  check(href.origin===origin && [route,route+"index.html"].includes(href.pathname) && href.searchParams.get("id")===uid,"drawer-link-target");
  await Promise.all([page.waitForURL(u=>u.origin===origin && [route,route+"index.html"].includes(u.pathname)),link.click()]);
  await page.locator("#daily-habits-app").waitFor();
}
async function addWater(page,amount) {
  await page.getByRole("button",{name:"+ Water",exact:true}).click();
  await page.getByLabel("Amount (fl oz)",{exact:true}).fill(String(amount));
  await page.getByRole("button",{name:"Save entry",exact:true}).click();
  await page.getByText("Entry saved.",{exact:true}).waitFor();
  await page.locator("#entries").getByText(amount+" fl oz",{exact:false}).waitFor();
}
async function canRead(page,{owner,id,project,actor}) {
  return page.evaluate(async ({owner,id,project,actor}) => {
    const {auth,db} = await import("/assets/js/firebase-init.js");
    if (auth.app.options.projectId!==project || auth.currentUser?.uid!==actor)
      throw new Error("Wrong synthetic test account");
    const {doc,getDocFromServer} = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js");
    try {
      const result=await getDocFromServer(doc(db,"athleteDailyHabits",owner,"profiles",owner,"entries",id));
      return result.exists() ? "allowed" : "missing";
    } catch (error) { return error.code; }
  }, {owner,id,project,actor});
}
async function main(){
  check(process.env.GITHUB_EVENT_NAME==="workflow_dispatch" && process.env.GITHUB_RUN_ATTEMPT==="1"
    && process.env.GITHUB_WORKFLOW_REF==="raulsandoval81-maker/SandmanSystem/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
    && /^\d{6,20}$/.test(run||""));
  const token=process.env.DAILY_HABITS_STAGING_TOKEN;
  check(typeof token==="string" && token.length>20);
  await checkRelease(token);
  const {chromium}=await import(process.env.DAILY_HABITS_PLAYWRIGHT);
  const app=initializeApp({projectId:project,credential:{getAccessToken:async()=>({access_token:token,expires_in:800})}});
  const auth=getAuth(app), db=new Firestore({projectId:project});
  const accounts=[], contexts=[];
  let browser;
  async function account(prefix,key,coach=false,coachUid="") {
    const uid=prefix+"_STAGING_HABITS_"+run+"_"+key;
    const email=("habits."+run+"."+key+"@example.invalid");
    const password=randomBytes(26).toString("base64url")+"a7!";
    const ref=db.doc((coach?"staff":"athletes")+"/"+uid);
    const entries=coach?null:db.collection("athleteDailyHabits/"+uid+"/profiles/"+uid+"/entries");
    check(!(await ref.get()).exists && (!entries || (await entries.limit(1).get()).empty));
    try {await auth.getUser(uid);throw new Error("Test login already exists");}
    catch(error){if(error.code!=="auth/user-not-found")throw error;}
    const fixture={uid,email,password,ref,entries,coach,authMade:false,recordMade:false};
    accounts.push(fixture);
    await auth.createUser({uid,email,password,emailVerified:true});
    fixture.authMade=true;
    await auth.setCustomUserClaims(uid,{synthetic:true,environment:"staging",dailyHabitsRun:run,...(coach?{role:"coach"}:{})});
    const date=(new Date().getUTCFullYear()-(prefix==="F8"?11:16))+"-01-01";
    await ref.create({uid,synthetic:true,syntheticDataOnly:true,dailyHabitsRun:run,...(coach?
      {role:"coach",status:"active"}:
      {authUid:uid,coachUid,active:true,profileType:prefix==="F8"?"youth":"teen",
       programTrack:prefix==="F8"?"ZERO2HERO":"PATH2LEGEND",tier:0,progressionTier:0,
       profile:{dob:date},primaryDiscipline:"wrestling",disciplineIds:["wrestling"],
       stripeCount:0,disciplines:{wrestling:{stripeCount:0,tier:0,progressionTier:0}}})});
    fixture.recordMade=true;
    return fixture;
  }
  async function open(f,width) {
    const context=await browser.newContext({viewport:{width,height:840},serviceWorkers:"block"});
    contexts.push(context);
    await context.route("**/*",r=>allowed(r.request())?r.continue():r.abort());
    const page=await context.newPage();
    page.setDefaultTimeout(22000);
    return [page,await signIn(page,f)];
  }
  try {
    phase="create isolated synthetic accounts";
    const coach=await account("COACH","coach",true);
    const youth=await account("F8","youth",false,coach.uid);
    const teen=await account("F4","teen",false,coach.uid);
    browser=await chromium.launch({headless:true});
    phase="youth sign-in and profile";
    const [yp,yHub]=await open(youth,360);
    check(yHub==="/athletes/hub/mini-hub.html","youth-hub-route");
    phase="youth drawer navigation";
    await drawer(yp,yHub,youth.uid);
    phase="youth first entry";
    await addWater(yp,11);
    phase="teen sign-in and profile";
    const [tp,tHub]=await open(teen,390);
    check(tHub==="/athletes/hub/full-hub.html","teen-hub-route");
    phase="teen drawer navigation";
    await drawer(tp,tHub,teen.uid);
    phase="teen first entry";
    await addWater(tp,21);
    for (const [page,ownAmount,otherAmount] of [[yp,11,21],[tp,21,11]]) {
      phase="reload and verify private timeline";
      await page.reload({waitUntil:"domcontentloaded"});
      await page.locator("#entries").getByText(ownAmount+" fl oz",{exact:false}).waitFor();
      check(await page.locator("#entries").getByText(otherAmount+" fl oz",{exact:false}).count()===0);
    }
    phase="verify owner access and cross-athlete/coach denial";
    const yDocs=await youth.entries.get(), tDocs=await teen.entries.get();
    check(yDocs.size===1 && tDocs.size===1 && yDocs.docs[0].get("amount")===11 && tDocs.docs[0].get("amount")===21);
    const y={owner:youth.uid,id:yDocs.docs[0].id,project};
    const t={owner:teen.uid,id:tDocs.docs[0].id,project};
    check(await canRead(yp,{...y,actor:youth.uid})==="allowed");
    check(await canRead(tp,{...t,actor:teen.uid})==="allowed");
    check(await canRead(yp,{...t,actor:youth.uid})==="permission-denied");
    check(await canRead(tp,{...y,actor:teen.uid})==="permission-denied");
    const [cp]=await open(coach,1000);
    check(await canRead(cp,{...y,actor:coach.uid})==="permission-denied");
    check(await canRead(cp,{...t,actor:coach.uid})==="permission-denied");
    await cp.goto(origin+route,{waitUntil:"domcontentloaded"});
    await cp.locator("#auth-error").waitFor({state:"visible"});
    check(!(await cp.locator("#daily-habits-app").isVisible()));
    phase="remove synthetic entry through athlete UI";
    yp.once("dialog",dialog=>dialog.accept());
    await yp.getByRole("button",{name:"Remove water entry",exact:true}).click();
    await yp.getByText("Entry removed.",{exact:true}).waitFor();
    check((await youth.entries.get()).empty);
    await checkRelease(token);
  } finally {
    const errors=[];
    for(const c of contexts) try{await c.close();}catch{errors.push("close context");}
    if(browser)try{await browser.close();}catch{errors.push("close browser");}
    for(const a of accounts.reverse()){
      if(a.recordMade)try{
        const state=await a.ref.get();
        check(state.exists && state.get("synthetic")===true && state.get("dailyHabitsRun")===run);
        if(a.entries){
          for(const entry of (await a.entries.limit(10).get()).docs) await entry.ref.delete();
          check((await a.entries.limit(1).get()).empty);
        }
        await a.ref.delete();
        check(!(await a.ref.get()).exists);
      }catch{errors.push("verify fixture data cleanup for "+a.uid);}
      if(a.authMade)try{
        const user=await auth.getUser(a.uid);
        check(user.email===a.email);
        await auth.deleteUser(a.uid);
        try{await auth.getUser(a.uid);throw new Error("Login still exists");}
        catch(error){if(error.code!=="auth/user-not-found")throw error;}
      }catch{errors.push("verify fixture login cleanup for "+a.uid);}
    }
    await db.terminate();
    await deleteApp(app);
    if(errors.length){console.error("Cleanup requires review:",errors.join("; "));throw new Error("Synthetic cleanup failed");}
  }
  console.log("PASS_DAILY_HABITS_SIGNED_IN_STAGING",JSON.stringify({version,rules,drawers:2,ownerSaveReloadRemove:true,
    crossAthleteDenied:true,coachDenied:true,fixturesRemoved:true}));
}
main().catch(e=>{
  console.error("Daily Habits staging check stopped at "+phase+" ("+(e.diagnostic||e.code||e.name||"error")+")");
  process.exitCode=1;
});
