import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const project = "sandman-combat-staging";
const origin = `https://${project}.web.app`;
const route = "/athletes/combat-iq/";
const database = `projects/${project}/databases/(default)`;
const hash = (data) => createHash("sha256").update(data).digest("hex");
const main = "raulsandoval81-maker/SandmanSystem";
const action = "combat-iq-discipline-release";
const approval = "COMBAT_IQ_DISCIPLINE_STAGING_AND_PRODUCTION";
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
    active: true, profileType: test.type, programTrack: test.track,
    profile: { dob: String(new Date().getUTCFullYear() - test.age) + "-01-01" },
    primaryDiscipline: test.sport, disciplineIds: test.alternate ? [test.sport, test.alternate] : [test.sport], stripeCount: 0,
    disciplines: { [test.sport]: { stripeCount: 0 }, ...(test.alternate ? { [test.alternate]: { stripeCount: 0 } } : {}) } });
  return { email, uid: owner, own: owner, password };
}

async function hosting(path) {
  const response = await fetch(origin + path + "?iq_acceptance=" + process.env.GITHUB_RUN_ID, { redirect: "error", signal: AbortSignal.timeout(15000) });
  need(response.ok && new URL(response.url).origin === origin);
  return Buffer.from(await response.arrayBuffer());
}

const cases = [
  { key:"teen-wrestling-legacy-profile", prefix:"F4", type:"teen", track:"PATH2LEGEND", sport:"wrestling", age:14, pack:"usaw-kids-folkstyle-2027", alternate:"boxing" },
  { key:"teen-boxing-legacy-profile", prefix:"F4", type:"teen", track:"PATH2LEGEND", sport:"boxing", age:14, pack:"usa-boxing-core-2026" },
  { key:"boxing-excluded", prefix:"F4", type:"teen", track:"PATH2LEGEND", sport:"boxing", age:13, denied:true },
];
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
async function play(page, bank, mode, count, missFirst = false) {
  await page.locator('[data-mode="'+mode+'"]:enabled').click();
  const question = page.locator("#questionText");
  if (mode === "qualifying") {
    const intro = page.locator("#qualifyingIntro");
    await intro.getByText(/Score 85% or higher to qualify/).waitFor();
    need(!await question.isVisible());
    await intro.getByRole("button",{name:"Start round",exact:true}).click();
  } else {
    need(!await page.locator("#qualifyingIntro").isVisible());
  }
  await question.waitFor({state:"visible"});
  const seen = new Set();
  for (let i=0; i<count; i++) {
    const prompt = await question.innerText();
    const row = bank.questions.find((q) => q.prompt === prompt);
    need(row && !seen.has(row.id)); seen.add(row.id);
    const option = row.answerOptions.find((q) => q.xp === (missFirst && i===0 ? 0 : 5));
    need(option);
    await page.locator("#answerOptions").getByRole("button",{name:option.label,exact:true}).click();
    if (mode==="learn" && i===0) {
      await page.locator("#feedback a").waitFor();
      need(!await page.locator("#timerGroup").isVisible());
    }
    if (i+1<count) {
      if (mode==="learn") await page.locator("#nextQuestion").click();
      await page.waitForFunction((old) => document.querySelector("#questionText")?.textContent !== old,prompt);
    }
  }
  const summary = page.locator("#roundSummary");
  await summary.waitFor({state:"visible"});
  const result = await summary.innerText();
  need(result.includes(count+" answered"));
  await summary.locator("[data-modes]").click();
  return { result, seen };
}
async function walkthrough(browser, key, pack, test) {
  let cleanup, context, step="synthetic account";
  try {
    const account = await temporaryFixture(test, (fn) => { cleanup=fn; });
    context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
    await context.route("**/*", (r) => allowed(r.request(),key) ? r.continue() : r.abort());
    const page=await context.newPage(); page.setDefaultTimeout(12000);
    step="signed-out entry";
    await page.goto(origin+route+"?mode=qualifying",{waitUntil:"domcontentloaded"});
    await page.getByText(/Sign in with your Athlete account to play/).waitFor();
    need(!await page.locator("#game").isVisible());
    step="signed-in owned Athlete Drawer";
    const hub=await signIn(page,account);
    await openDrawerQuiz(page,hub,account.own);
    if (test.denied) {
      step="youth boxing stays outside the launch";
      await page.getByText(/No reviewed rules pack is eligible/).waitFor();
      need(!await page.locator("#modePicker").isVisible());
      console.log("PASS: Youth Boxing excluded at age 13"); return;
    }
    step="signed-in pack readiness";
    await page.locator("#iqPack").waitFor({state:"visible"});
    step="signed-in Athlete palette";
    const palette=await page.locator("body").evaluate((body)=>({
      foundry4:body.classList.contains("f4-athlete"),
      ink:getComputedStyle(body).getPropertyValue("--athlete-ink").trim(),
      family:getComputedStyle(body).getPropertyValue("--f4-charcoal").trim()
    }));
    need(palette.foundry4===(test.prefix==="F4") && Boolean(palette.family)===(test.prefix==="F4"));

    step="eligible pack and exact intro";
    const ids=await page.locator("#iqPack option").evaluateAll((opts)=>opts.map((o)=>o.value));
    need(JSON.stringify(ids)===JSON.stringify([test.pack]));
    step="distinct unavailable tier labels";
    const labels=await page.locator("#iqLadder strong").allTextContents();
    need(JSON.stringify(labels)===JSON.stringify(["IQ 1 · Head-to-Head","IQ 2 · Survival","IQ 3 · Test Your Might","IQ 4 · Ranked"]));
    if (test.alternate) {
      step="profile discipline selection filters the ruleset on reload";
      const ownKey="sandman_active_discipline_"+account.own;
      await page.evaluate(({key, sport})=>localStorage.setItem(key,sport),{key:ownKey,sport:test.alternate});
      await page.reload({waitUntil:"domcontentloaded"});
      await page.locator("#iqPack").waitFor({state:"visible"});
      const alternateIds=await page.locator("#iqPack option").evaluateAll((opts)=>opts.map((o)=>o.value));
      need(JSON.stringify(alternateIds)===JSON.stringify(["usa-boxing-core-2026"]));
      need((await page.locator("#iqPackDetails").innerText()).startsWith("Boxing ·"));
      await page.evaluate(key=>localStorage.removeItem(key),ownKey);
      await page.reload({waitUntil:"domcontentloaded"});
      await page.locator("#iqPack").waitFor({state:"visible"});
      need(await page.locator("#iqPack").inputValue()===test.pack);
      console.log("PASS: enrolled profile sport switches the Combat_IQ ruleset without exposing cross-sport choices");
    }
    need((await page.locator(".combat-iq-coach-quote").innerText()).includes("be the best at using them."));
    need((await page.locator(".combat-iq-hero").innerText()).includes("Learn the rules at your own pace, then see what you know in Classic."));
    need(!await page.getByText("V1 pilot",{exact:true}).isVisible());
    need(!(await page.locator("#modePicker").innerText()).includes("85%"));
    const rawBank=JSON.parse(await hosting(pack.url));
    const questions=rawBank.questions.filter((question) =>
      test.age>=question.ageEligibility.minimum && test.age<=question.ageEligibility.maximum);
    need(questions.length === (test.learnOnly ? 5 : 10));
    if (test.key==="youth-wrestling") {
      need(questions.some((question)=>question.id==="usaw-kf-006") &&
        !questions.some((question)=>question.id==="usaw-kf-007"));
    }
    const bank={...rawBank,questions};
    step="full Learn round";
    await play(page,bank,"learn",bank.questions.length);
    if (test.learnOnly) {
      need(!await page.locator('[data-mode="classic"]').isEnabled());
      step="older Wrestling Skill Tree palette";
      await olderTree(page,"wrestling",account.own);
      console.log("PASS: "+test.key+" signed-in Learn and darker Skill Tree"); return;
    }
    for (const level of ["beginner","intermediate","advanced"]) {
      step="Classic at "+level;
      await page.locator("#iqDifficulty").selectOption(level);
      const classic=await play(page,bank,"classic",5,level==="advanced");
      if (level==="advanced") {
        step="below-threshold qualifying round";
        const fail=await play(page,bank,"qualifying",5,true);
        need(fail.result.includes("Not yet qualified") && [...fail.seen].every(id=>!classic.seen.has(id)));
        step="passing qualifying round and review carryover";
        const pass=await play(page,bank,"qualifying",5);
        need(/Qualified · 100%/.test(pass.result));
        step="persisted review queue after reload";
        await page.reload({waitUntil:"domcontentloaded"});
        await page.locator("#iqPack").waitFor({state:"visible"});
        const saved=await page.evaluate((id)=>{
          const p=JSON.parse(localStorage.getItem("sandman-combat-iq-progress:"+id));
          return {tier:p.tier,packs:Object.values(p.packs).map(v=>v.reviewQueue.length)};
        },account.own);
        need(saved.tier===1 && saved.packs.length===1 && saved.packs[0]>0);
      }
    }
    if (test.sport==="boxing") {
      step="older Boxing Skill Tree palette";
      await olderTree(page,"boxing",account.own);
    }
    console.log("PASS: "+test.key+" signed-in rounds and correct Athlete palette");
  } catch {
    console.error("FAIL "+test.key+" at "+step);
    process.exitCode=1;
  } finally {
    try { if (context) await context.close(); }
    finally { if (cleanup) await cleanup(); }
  }
}
async function olderTree(page, sport, own) {
  need(["wrestling","boxing"].includes(sport));
  const url=new URL("/athletes/arsenal/combat/p2l/"+sport+"/study/skilltree.html",origin);
  url.searchParams.set("id",own);
  await page.goto(url.href,{waitUntil:"domcontentloaded"});
  const header=await page.locator(".skilltree-header").evaluate(el=>getComputedStyle(el).backgroundColor);
  need(header==="rgb(24, 24, 24)" && await page.locator("body.f4-athlete").count()===1);
}
async function run() {
  guard(process.env);
  const manifest=JSON.parse(await readFile(new URL("./manifest.json",import.meta.url)));
  const marker=JSON.parse(await hosting("/staging-environment.json"));
  need(marker.projectId===project && marker.environment==="staging" && marker.syntheticDataOnly===true);
  const runtime=(await hosting("/assets/js/runtime-environment.js")).toString().trim();
  const start='export const runtimeEnvironment = "staging";\nexport const runtimeFirebaseConfig = Object.freeze(';
  need(runtime.startsWith(start)&&runtime.endsWith(");"));
  const cfg=JSON.parse(runtime.slice(start.length,-2));
  need(cfg.projectId===project&&cfg.authDomain===project+".firebaseapp.com"&&
    cfg.appId.startsWith("1:991554514268:")&&typeof cfg.apiKey==="string"&&!runtime.includes("sandmandashboard"));
  const checks={...manifest.assets,...manifest.dependencies,...manifest.targetTreeAssets,"/assets/js/athlete-nav.js":manifest.targetDrawer};
  const path = "/assets/js/combat-iq/access-policy.js";
  const digest = process.env.IQ_ACCESS_POLICY_SHA256;
  need(/^[a-f0-9]{64}$/.test(digest || ""));
  checks[path] = digest;
  for (const [path, digest] of [[route+"index.html", process.env.IQ_DISCIPLINE_HTML_SHA256],
                                [route+"combat-iq.js", process.env.IQ_DISCIPLINE_JS_SHA256]]) {
    need(/^[a-f0-9]{64}$/.test(digest || ""));
    checks[path] = digest;
  }
  await Promise.all(Object.entries(checks).map(async ([p,h])=>need(hash(await hosting(p))===h)));
  const catalog=JSON.parse(await hosting("/data/combat-iq/v2/catalog.json"));
  const { chromium }=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
  const browser=await chromium.launch({headless:true});
  try {
    for (const test of cases) {
      const pack=catalog.packs.find((p)=>p.id===test.pack && p.sport===test.sport);
      need(pack || test.denied);
      await walkthrough(browser,cfg.apiKey,pack,test);
    }
    if (!process.exitCode) console.log("PASS_COMBAT_IQ_DISCIPLINE_SIGNED_IN");
  } finally { await browser.close(); }
}
if (process.argv.includes("--verify")) {
  const env={GITHUB_REPOSITORY:main,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",
    GITHUB_RUN_ATTEMPT:"1",GITHUB_WORKFLOW_REF:main+"/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
    IQ_ACTION:action,IQ_CONFIRM_PROJECT:project,IQ_APPROVAL:approval};
  guard(env);
  for (const field of Object.keys(env)) { let rejected=false; try{guard({...env,[field]:"wrong"});}catch{rejected=true;} need(rejected); }
  const fake=(u,m)=>({url:()=>u,method:()=>m});
  need(allowed(fake(origin+route,"GET"),"test-key"));
  need(!allowed(fake("https://sandmancombat.com"+route,"GET"),"test-key"));
  need(!allowed(fake("https://firestore.googleapis.com/v1/"+database+"/documents/athletes/test","PATCH"),"test-key"));
  need(new Set(cases.map((c)=>c.key)).size===3);
  console.log("PASS: staging acceptance safeguards");
} else {
  try { await run(); } catch { console.error("STOP: staging boundary, exact assets, browser setup, or fixture cleanup failed"); process.exitCode=1; }
}
