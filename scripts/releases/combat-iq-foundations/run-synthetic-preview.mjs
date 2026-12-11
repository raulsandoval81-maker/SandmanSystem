import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {join} from "node:path";
import {cases as specs, verifyFoundations} from "./verify-signed-in.mjs";

const project = "sandman-combat-staging";
const origin = `https://${project}.web.app`;
const route = "/athletes/combat-iq/";
const database = `projects/${project}/databases/(default)`;
const hash = (data) => createHash("sha256").update(data).digest("hex");
const main = "raulsandoval81-maker/SandmanSystem";
const action = "combat-iq-foundations-acceptance";
const approval = "COMBAT_IQ_FOUNDATIONS_SYNTHETIC_ONLY";
function need(ok) { if (!ok) throw new Error("acceptance assertion failed"); }
function guard(env) {
  const expected = {
    GITHUB_REPOSITORY: main, GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/main",
    GITHUB_RUN_ATTEMPT: "1", GITHUB_WORKFLOW_REF: main + "/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
    IQ_ACTION: action, IQ_CONFIRM_PROJECT: project, IQ_APPROVAL: approval,
  };
  for (const [k,v] of Object.entries(expected)) need(env[k] === v);
}
function allowed(r, key) {
  const u = new URL(r.url()), method = r.method();
  if (u.origin === origin || u.origin === "https://www.gstatic.com") return ["GET","HEAD"].includes(method);
  if (u.origin === "https://identitytoolkit.googleapis.com") return method === "POST" &&
    u.searchParams.get("key") === key && ["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
  if (u.origin === "https://securetoken.googleapis.com") return method === "POST" &&
    u.searchParams.get("key") === key && u.pathname === "/v1/token";
  if (u.origin === "https://firestore.googleapis.com") {
    if (u.pathname === "/google.firestore.v1.Firestore/Listen/channel") {
      return ["GET","POST"].includes(method) && u.searchParams.get("database") === database;
    }
    return ["GET","HEAD"].includes(method) && u.pathname.startsWith(`/v1/${database}/`);
  }
  return false;
}
async function temporaryFixture(test, registerCleanup) {
  const requestId = process.env.GITHUB_RUN_ID;
  need(/^\d{6,20}$/.test(requestId || ""));
  const adc = JSON.parse(await readFile(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"));
  const publisher = "sandman-staging-deployer@sandman-combat-staging.iam.gserviceaccount.com";
  need(adc.type === "external_account"
    && adc.audience === "//iam.googleapis.com/projects/991554514268/locations/global/workloadIdentityPools/sandman-github-staging/providers/sandman-hybrid-staging"
    && adc.service_account_impersonation_url === "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" + publisher + ":generateAccessToken");
  const owner = test.prefix + "_STAGING_IQ_" + requestId + "_" + test.key;
  const email = owner.toLowerCase() + "@example.invalid";
  const password = randomBytes(27).toString("base64url") + "!9";
  const { initializeApp, deleteApp } = await import("firebase-admin/app");
  const { getAuth } = await import("firebase-admin/auth");
  const { Firestore } = await import("@google-cloud/firestore");
  need(typeof process.env.IQ_STAGING_ADMIN_TOKEN === "string" && Boolean(process.env.IQ_STAGING_ADMIN_TOKEN.trim()));
  const app = initializeApp({ projectId: project, credential: {
    getAccessToken: async () => ({ access_token: process.env.IQ_STAGING_ADMIN_TOKEN, expires_in: 800 }),
  } });
  const auth = getAuth(app), db = new Firestore({ projectId: project });
  const athlete = db.doc("athletes/" + owner);
  async function findUser() {
    try { return await auth.getUser(owner); }
    catch (error) { if (error.code === "auth/user-not-found") return null; throw error; }
  }
  need(!(await athlete.get()).exists && !(await findUser()));
  registerCleanup(async () => {
    try {
      const user = await findUser(), record = await athlete.get();
      if (user) {
        need(user.email === email && (user.customClaims?.combatIqRun === requestId || Object.keys(user.customClaims || {}).length === 0));
        await auth.deleteUser(owner);
      }
      if (record.exists) {
        need(record.get("synthetic") === true && record.get("combatIqRun") === requestId);
        await athlete.delete();
      }
      need(!(await athlete.get()).exists && !(await findUser()));
      console.log("PASS: the temporary staging Athlete login and document were removed");
    } finally { await db.terminate(); await deleteApp(app); }
  });
  await auth.createUser({ uid: owner, email, password, emailVerified: true });
  await auth.setCustomUserClaims(owner, { synthetic: true, environment: "staging", combatIqRun: requestId });
  await athlete.create({ uid: owner, authUid: owner, synthetic: true, syntheticDataOnly: true, combatIqRun: requestId,
    active: true, profileType: test.type, programTrack: test.track, tier: test.rank??0, progressionTier: test.rank??0,
    profile: { dob: String(new Date().getUTCFullYear() - test.age) + "-01-01" },
    primaryDiscipline: test.sport, disciplineIds: test.alternate ? [test.sport, test.alternate] : [test.sport], stripeCount: 0,
    disciplines: { [test.sport]: { stripeCount: 0, tier: test.rank??0, progressionTier:test.rank??0 }, ...(test.alternate ? { [test.alternate]: { stripeCount: 0 } } : {}) } });
  return { email, uid: owner, own: owner, password };
}

async function hosting(path) {
  const response = await fetch(origin + path + "?iq_acceptance=" + process.env.GITHUB_RUN_ID, { redirect: "error", signal: AbortSignal.timeout(15000) });
  need(response.ok && new URL(response.url).origin === origin);
  return Buffer.from(await response.arrayBuffer());
}

const cases = [...[specs[1],specs[2],specs[3]].map(s=>({...s,rank:1})),...specs].map((spec, i) => ({...spec, key:"foundations-"+i, prefix:spec.age<14?"F8":"F4",
  type:spec.age<14?"youth":spec.age<18?"teen":"adult",
  track:spec.age<14?"ZERO2HERO":"PATH2LEGEND"}));
async function signIn(page, account) {
  await page.goto(origin + "/staging-environment.json", { waitUntil:"domcontentloaded" });
  need(new URL(page.url()).origin === origin);
  return page.evaluate(async ({ email, password, uid, own, project }) => {
    const { auth } = await import("/assets/js/firebase-init.js");
    if (auth.app.options.projectId !== project) return null;
    const { signInWithEmailAndPassword } = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    const { claims } = await user.getIdTokenResult();
    if (user.uid !== uid || claims.aud !== project || claims.synthetic !== true || claims.environment !== "staging") return null;
    const { resolveSignedInSelfAthlete } = await import("/assets/js/athlete-dashboard-data.js");
    const { athleteId, athlete } = await resolveSignedInSelfAthlete();
    if (athleteId !== own || athlete?.synthetic !== true) return null;
    const { athleteHubPage } = await import("/assets/js/athlete-journey-routes.js");
    return athleteHubPage(athlete, athleteId);
  }, { ...account, project });
}
async function openDrawerQuiz(page, hub, own) {
  need(["/athletes/hub/mini-hub.html", "/athletes/hub/full-hub.html"].includes(hub));
  const leaf = new URL(hub, origin);
  leaf.searchParams.set("id", own);
  await page.goto(leaf.href, { waitUntil:"domcontentloaded" });
  await page.waitForURL((u) => u.origin === origin && u.pathname === hub && u.searchParams.get("id") === own);
  const button = page.locator('button[aria-controls="athleteDrawer"]:enabled');
  await button.waitFor({ state:"visible" });
  const banner = await button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return Boolean(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('[role="status"]')
      ?.textContent?.startsWith("STAGING — synthetic data only"));
  });
  if (banner) await button.press("Enter"); else await button.click();
  const link = page.locator('#athleteDrawer[aria-hidden="false"] a[data-athlete-label="Combat_IQ"]');
  await link.waitFor({ state:"visible" });
  need(await link.count() === 1);
  const href = new URL(await link.getAttribute("href"), origin);
  const isIq = (u) => u.origin === origin && [route,route+"index.html"].includes(u.pathname);
  need(isIq(href) && href.searchParams.get("id") === own);
  await Promise.all([page.waitForURL(isIq), link.click()]);
}

const overlayPaths = [
  "/athletes/combat-iq/index.html", "/athletes/combat-iq/combat-iq.js",
  "/assets/js/combat-iq/access-policy.js", "/assets/js/combat-iq/engine.js",
  "/assets/js/combat-iq/foundations-next.js", "/assets/js/combat-iq/progress.js",
  "/assets/js/combat-iq/question-bank.js", "/data/combat-iq/v2/catalog.json",
  ...new Set(specs.map(({pack})=>"/data/combat-iq/v2/"+pack+".json")),
  "/data/combat-iq/v2/usaw-freestyle-iq1-2027.json", "/data/combat-iq/v2/usaw-greco-roman-iq1-2027.json"
];
async function localOverlay(dir, revision) {
  need(/^[a-f0-9]{40}$/.test(revision || "") && typeof dir==="string" && dir.startsWith("/"));
  const manifest=JSON.parse(await readFile(join(dir,"fixture-manifest.json"),"utf8"));
  need(manifest.target===project && manifest.releaseAssets===true && manifest.fixtureOnly===true && manifest.revision===revision);
  need(Object.keys(manifest.files).length===overlayPaths.length);
  const results=new Map();
  for (const path of overlayPaths) {
    const data=await readFile(join(dir,path.slice(1)));
    need(hash(data)===manifest.files[path]);
    results.set(path,data);
  }
  return results;
}
function overlayRoute(request) {
  const u=new URL(request.url());
  if (u.origin!==origin || request.method()!=="GET") return null;
  return u.pathname===route ? route+"index.html" : u.pathname;
}
async function run() {
  guard(process.env);
  const assets=await localOverlay(process.env.IQ_FIXTURE_DIR, process.env.IQ_CANDIDATE_SHA);
  const marker=JSON.parse(await hosting("/staging-environment.json"));
  need(marker.projectId===project && marker.environment==="staging" && marker.syntheticDataOnly===true);
  const runtime=(await hosting("/assets/js/runtime-environment.js")).toString().trim();
  const intro='export const runtimeEnvironment = "staging";\nexport const runtimeFirebaseConfig = Object.freeze(';
  need(runtime.startsWith(intro) && runtime.endsWith(");"));
  const cfg=JSON.parse(runtime.slice(intro.length,-2));
  need(cfg.projectId===project && cfg.authDomain===project+".firebaseapp.com" &&
       cfg.appId.startsWith("1:991554514268:") && typeof cfg.apiKey==="string" && !runtime.includes("sandmandashboard"));
  const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
  const browser=await chromium.launch({headless:true});
  try {
    for (const test of cases) {
      let context, cleanup, checkpoint="fixture";
      try {
        const account=await temporaryFixture(test,fn=>{cleanup=fn;});
        context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
        await context.route("**/*", r=>{
          const request=r.request();
          if (!allowed(request,cfg.apiKey)) return r.abort();
          const path=overlayRoute(request), bytes=assets.get(path);
          if (!bytes) return r.continue();
          const contentType=path.endsWith(".json")?"application/json":path.endsWith(".js")?"application/javascript":"text/html";
          return r.fulfill({status:200,contentType,body:bytes,headers:{"Cache-Control":"no-store"}});
        });
        const page=await context.newPage();
        page.setDefaultTimeout(12000);
        checkpoint="signed-out gate";
        await page.goto(origin+route,{waitUntil:"domcontentloaded"});
        await page.getByText(/Sign in with your Athlete account to play/).waitFor();
        checkpoint="synthetic sign-in";
        const hub=await signIn(page,account);
        checkpoint="athlete drawer";
        await openDrawerQuiz(page,hub,account.own);
        const bank=JSON.parse(assets.get("/data/combat-iq/v2/"+test.pack+".json"));
        need(bank.fixtureOnly!==true);
        checkpoint="Beginners and qualification";
        if (!test.rank) await verifyFoundations(page,bank,test);
        else {
          checkpoint="rank gate and button label";
          const btn=page.locator('[data-mode="rules-challenge"]:enabled');
          await btn.waitFor({state:"visible"});
          need((await btn.innerText()).includes(test.iqOne));
          await btn.click();
          const prompt=page.locator("#questionText");
          const banks=test.sport==="wrestling"?[bank,...["freestyle","greco-roman"].map(style=>JSON.parse(assets.get("/data/combat-iq/v2/usaw-"+style+"-iq1-2027.json")))]:[bank];
          const seen=new Set(), labels=new Set(), count=test.sport==="wrestling"?6:5;
          for (let i=0;i<count;i++) {
            checkpoint="rank round question "+(i+1)+" lookup";
            await prompt.waitFor({state:"visible"});
            const current=await prompt.innerText();
            const q=banks.flatMap(b=>b.questions).find(q=>q.prompt===current);
            need(q && !seen.has(q.id)); seen.add(q.id);
            labels.add((await page.locator("#questionMeta").innerText()).split(" · ")[0].trim().toLowerCase());
            checkpoint="rank round question "+(i+1)+" answer";
            await page.locator("#answerOptions").getByRole("button",{name:q.answerOptions.find(o=>o.xp===5).label,exact:true}).click();
            if (i+1<count) await page.waitForFunction(old=>document.querySelector("#questionText")?.innerText!==old,current);
          }
          checkpoint="wrestling style labels";
          if(test.sport==="wrestling") need(["folkstyle","freestyle","greco-roman"].every(key=>labels.has(key)));
          checkpoint="rank round final score";
          const summary=page.locator("#roundSummary");
          await summary.waitFor({state:"visible"});
          need((await summary.innerText()).includes(count+" answered"));
          console.log("PASS rank-gated "+test.iqOne+" "+test.sport);
        }
        console.log("PASS synthetic signed-in "+test.sport+" age "+test.age+": "+test.pack);
      } catch (error) {
        console.error("FAIL acceptance case="+test.key+" sport="+test.sport+" age="+test.age+" rank="+(test.rank??0)+" checkpoint="+checkpoint+" type="+(error?.name==="TimeoutError"?"timeout":"assertion-or-runtime"));
        throw error;
      } finally {
        try { if(context) await context.close(); } finally { if(cleanup) await cleanup(); }
      }
    }
    console.log("PASS_COMBAT_IQ_FOUNDATIONS_RELEASE_ASSETS");
  } finally { await browser.close(); }
}
if (process.argv.includes("--verify")) {
  const env={GITHUB_REPOSITORY:main,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",
    GITHUB_RUN_ATTEMPT:"1",GITHUB_WORKFLOW_REF:main+"/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
    IQ_ACTION:action,IQ_CONFIRM_PROJECT:project,IQ_APPROVAL:approval};
  guard(env);
  for (const field of Object.keys(env)) { let rejected=false; try{guard({...env,[field]:"wrong"});}catch{rejected=true;} need(rejected); }
  const fake=(u,m)=>({url:()=>u,method:()=>m});
  need(overlayPaths.length===14 && new Set(overlayPaths).size===14);
  need(overlayRoute(fake(origin+route,"GET"))===route+"index.html");
  need(!overlayRoute(fake("https://sandmancombat.com"+route,"GET")));
  need(!overlayRoute(fake(origin+route,"POST")));
  need(!allowed(fake("https://firestore.googleapis.com/v1/"+database+"/documents/athletes/test","PATCH"),"test"));
  console.log("PASS: synthetic-only runner safeguards");
} else {
  try { await run(); } catch { console.error("STOP: Protected synthetic acceptance failed; inspect the failed check before retrying."); process.exitCode=1; }
}
