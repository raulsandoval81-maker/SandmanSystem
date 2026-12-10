import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const project = "sandman-combat-staging";
const origin = `https://${project}.web.app`;
const route = "/athletes/combat-iq/";
const database = `projects/${project}/databases/(default)`;
const hash = (data) => createHash("sha256").update(data).digest("hex");
const main = "raulsandoval81-maker/SandmanSystem";
const action = "combat-iq-acceptance";
const adultAction = "combat-iq-adult-acceptance";
const adultRun = process.env.IQ_ACTION === adultAction;
function need(ok) { if (!ok) throw new Error("acceptance assertion failed"); }
function guard(env) {
  const wantsAdult = env.IQ_ACTION === adultAction;
  const expected = {
    GITHUB_REPOSITORY: main, GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/main",
    GITHUB_RUN_ATTEMPT: "1", GITHUB_WORKFLOW_REF: `${main}/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main`,
    IQ_ACTION: wantsAdult ? adultAction : action, IQ_CONFIRM_PROJECT: project,
    IQ_APPROVAL: wantsAdult ? "COMBAT_IQ_1159_ADULT_SYNTHETIC_TEST" : "COMBAT_IQ_1159_STAGE_ACCEPTANCE",
  };
  for (const [name, value] of Object.entries(expected)) need(env[name] === value);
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
function fixture(env) {
  const f = JSON.parse(env.P0_STAGING_FIXTURES || "{}"), role = f.roles?.athlete;
  need(/^staging-[a-zA-Z0-9_-]+$/.test(f.ownAthlete || "") && /^staging-[a-zA-Z0-9_-]+$/.test(role?.uid || "")
    && /^[^@\s]+@example\.(com|net|org|invalid)$/.test(role?.email || "") && Boolean(env.P0_STAGING_PASSWORD));
  return { email: role.email, uid: role.uid, own: f.ownAthlete, password: env.P0_STAGING_PASSWORD };
}
async function adultFixture(registerCleanup) {
  const requestId = process.env.GITHUB_RUN_ID;
  need(/^\d{6,20}$/.test(requestId || ""));
  const adc = JSON.parse(await readFile(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"));
  const publisher = "sandman-staging-deployer@sandman-combat-staging.iam.gserviceaccount.com";
  need(adc.type === "external_account"
    && adc.audience === "//iam.googleapis.com/projects/991554514268/locations/global/workloadIdentityPools/sandman-github-staging/providers/sandman-hybrid-staging"
    && adc.service_account_impersonation_url === "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" + publisher + ":generateAccessToken");
  const owner = "F4_STAGING_IQ_" + requestId;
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
    active: true, profileType: "adult", programTrack: "PATH2LEGEND", dateOfBirth: "1998-01-01",
    primaryDiscipline: "wrestling", disciplineIds: ["wrestling"], stripeCount: 3,
    disciplines: { wrestling: { stripeCount: 3 } } });
  return { email, uid: owner, own: owner, password };
}

async function hosting(path) {
  const response = await fetch(origin + path + "?iq_acceptance=" + process.env.GITHUB_RUN_ID, { redirect: "error", signal: AbortSignal.timeout(15000) });
  need(response.ok && new URL(response.url).origin === origin);
  return Buffer.from(await response.arrayBuffer());
}
let browser;
async function run() {
  let step = "protected run", cleanup;
  try {
    guard(process.env);
    step = "exact staged release and auth project";
    const manifest = JSON.parse(await readFile(new URL("./manifest.json", import.meta.url)));
    const marker = JSON.parse(await hosting("/staging-environment.json"));
    need(marker.projectId === project && marker.environment === "staging" && marker.syntheticDataOnly === true);
    const runtime = (await hosting("/assets/js/runtime-environment.js")).toString().trim();
    const start = 'export const runtimeEnvironment = "staging";\nexport const runtimeFirebaseConfig = Object.freeze(';
    need(runtime.startsWith(start) && runtime.endsWith(");"));
    const cfg = JSON.parse(runtime.slice(start.length,-2));
    need(cfg.projectId === project && cfg.authDomain === project + ".firebaseapp.com" &&
      cfg.appId.startsWith("1:991554514268:") && typeof cfg.apiKey === "string" && !runtime.includes("sandmandashboard"));
    const paths = { ...manifest.assets, ...manifest.dependencies, "/assets/js/athlete-nav.js": manifest.stagedDrawerWithIqSha256 };
    await Promise.all(Object.entries(paths).map(async ([path, expected]) => need(hash(await hosting(path)) === expected)));
    console.log("PASS: approved staging-only Hosting bytes and runtime");
    step = "protected staging synthetic fixture";
    const account = adultRun ? await adultFixture((fn) => { cleanup = fn; }) : fixture(process.env);
    const { chromium } = await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    await context.route("**/*", (r) => allowed(r.request(), cfg.apiKey) ? r.continue() : r.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    step = "signed-out challenge deep link";
    await page.goto(origin + route + "?mode=corner-challenge", { waitUntil: "domcontentloaded" });
    await page.getByText(/Sign in with your Athlete account to play/).waitFor();
    need(!await page.locator("#game").isVisible());
    console.log("PASS: signed-out deep link cannot start the game");

    step = "synthetic Athlete sign-in and owned document";
    await page.goto(origin + "/staging-environment.json", { waitUntil: "domcontentloaded" });
    need(new URL(page.url()).origin === origin);
    const expectation = await page.evaluate(async ({ email, password, uid, own, project }) => {
      const { auth } = await import("/assets/js/firebase-init.js");
      if (auth.app.options.projectId !== project) return null;
      const { signInWithEmailAndPassword } = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
      const { user } = await signInWithEmailAndPassword(auth, email, password);
      const { claims } = await user.getIdTokenResult();
      if (user.uid !== uid || claims.aud !== project || claims.synthetic !== true) return null;
      const { resolveSignedInSelfAthlete } = await import("/assets/js/athlete-dashboard-data.js");
      const { athleteId, athlete } = await resolveSignedInSelfAthlete();
      if (athleteId !== own || !athlete) return null;
      const { wrestlingIqStripe, combatIqAthleteAge } = await import("/assets/js/combat-iq/access-policy.js");
      const age = combatIqAthleteAge(athlete);
      const { athleteHubPage } = await import("/assets/js/athlete-journey-routes.js");
      return { stripe: wrestlingIqStripe(athlete), eligible: age !== null && age >= 20 && age <= 99,
        hub: athleteHubPage(athlete, athleteId) };
    }, { ...account, project });
    need(expectation !== null);
    if (adultRun) need(expectation.eligible && expectation.stripe === 3);
    console.log("PASS: signed in with a protected synthetic Athlete; verified ownership");

    const isIq = (u) => u.origin === origin && u.pathname.replace(/\/index\.html$/, "/").replace(/\/$/, "") === route.slice(0, -1);
    let drawerPassed = false;
    try {
      step = "fixture has an assigned Athlete Hub";
      need(["/athletes/hub/mini-hub.html", "/athletes/hub/full-hub.html"].includes(expectation.hub));
      step = "canonical Athlete Hub load";
      const leaf = new URL(expectation.hub, origin);
      leaf.searchParams.set("id", account.own);
      await page.goto(leaf.href, { waitUntil: "domcontentloaded" });
      await page.waitForURL((u) => u.origin === origin && u.pathname === expectation.hub && u.searchParams.get("id") === account.own);
      console.log("PASS: canonical Athlete Hub loaded");
      step = "owned Athlete Drawer menu becomes enabled";
      const drawerButton = page.locator('button[aria-controls="athleteDrawer"]:enabled');
      await drawerButton.waitFor({ state: "visible" });
      step = "activate the visible, enabled Drawer menu";
      const stagingBannerOverMenu = await drawerButton.evaluate((button) => {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return Boolean(hit?.closest('[role="status"]')?.textContent?.startsWith("STAGING — synthetic data only"));
      });
      if (stagingBannerOverMenu) {
        console.log("NOTE: staging-only banner covers the menu on mobile; using keyboard activation");
        await drawerButton.press("Enter");
      } else {
        await drawerButton.click();
      }
      step = "opened Drawer contains exactly one owned COMBAT_IQ link";
      const link = page.locator('#athleteDrawer[aria-hidden="false"] a[data-athlete-label="COMBAT_IQ"]');
      await link.waitFor({ state: "visible" });
      need(await link.count() === 1);
      const href = new URL(await link.getAttribute("href"), origin);
      need(isIq(href) && href.searchParams.get("id") === account.own);
      console.log("PASS: the signed-in Drawer presents the correct COMBAT_IQ link");
      step = "click navigates to COMBAT_IQ";
      await Promise.all([page.waitForURL(isIq), link.click()]);
      drawerPassed = true;
    } catch {
      console.log("COMBAT_IQ_DRAWER_PATH_NOT_VERIFIED: " + step);
      // The signed-in quiz gets an independent result even if the Hub path fails.
      await page.goto(origin + route, { waitUntil: "domcontentloaded" });
    }
    step = "signed-in COMBAT_IQ loads its level picker";
    await page.locator("#iqLevel").waitFor();
    const levels = await page.locator("#iqLevel option").evaluateAll((opts) => opts.map((o) => ({ value: o.value, disabled: o.disabled })));
    need(levels.length === 5 && levels.every((o, i) => o.value === String(i) && o.disabled === (i > expectation.stripe)));
    console.log("PASS: signed-in COMBAT_IQ reads the Athlete’s earned stripe");

    step = "eligible questions and the timed deep link";
    const learn = page.locator('[data-mode="learn"]'), timed = page.locator('[data-mode="corner-challenge"]');
    need(await learn.isEnabled() === expectation.eligible);
    need(await timed.isEnabled() === (expectation.eligible && expectation.stripe >= 3));
    if (expectation.eligible) {
      await learn.click();
      await page.locator("#answerOptions button").first().click();
      await page.locator("#feedback").waitFor();
      need(!await page.locator("#timerGroup").isVisible());
      console.log("PASS: adult Learn presents a question and explanation without a timer");
    } else {
      await page.getByText(/no published question pack for your age at this level/i).waitFor();
      need(!await page.locator("#game").isVisible());
      console.log("PASS: the ineligible Athlete sees an empty state instead of adult questions");
    }
    await page.goto(origin + route + "?mode=corner-challenge", { waitUntil: "domcontentloaded" });
    if (expectation.eligible && expectation.stripe >= 3) {
      await page.locator("#timerGroup").waitFor();
      await page.locator("#answerOptions button").first().click();
      await page.locator("#xpTotal").waitFor();
      console.log("PASS_COMBAT_IQ_SIGNED_IN_ADULT_TIMED");
    } else {
      await page.locator("#iqModeNotice").waitFor();
      need(!await page.locator("#game").isVisible());
      console.log("PASS_COMBAT_IQ_SIGNED_IN_LIMITED_FIXTURE: no eligible adult Stripe 3 coverage");
    }
    step = "Drawer navigation remains unverified";
    need(drawerPassed);
  } catch {
    // Don't emit request data, secrets, athlete IDs, or raw browser errors.
    console.error("COMBAT_IQ staging acceptance stopped at: " + step);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (cleanup) {
      try { await cleanup(); }
      catch { console.error("STOP: temporary staging account cleanup could not be verified"); process.exitCode = 1; }
    }
  }
}

if (process.argv.includes("--verify")) {
  const base = {
    GITHUB_REPOSITORY: main, GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/main",
    GITHUB_RUN_ATTEMPT: "1", GITHUB_WORKFLOW_REF: `${main}/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main`,
    IQ_ACTION: action, IQ_CONFIRM_PROJECT: project, IQ_APPROVAL: "COMBAT_IQ_1159_STAGE_ACCEPTANCE",
  };
  guard(base);
  guard({ ...base, IQ_ACTION: adultAction, IQ_APPROVAL: "COMBAT_IQ_1159_ADULT_SYNTHETIC_TEST" });
  for (const field of Object.keys(base)) {
    let rejected = false;
    try { guard({ ...base, [field]: "wrong" }); } catch { rejected = true; }
    need(rejected);
  }
  const fake = (url, method) => ({ url: () => url, method: () => method });
  need(allowed(fake(origin + route,"GET"),"fixture-key"));
  need(!allowed(fake("https://sandmancombat.com" + route,"GET"),"fixture-key"));
  need(!allowed(fake("https://firestore.googleapis.com/v1/" + database + "/documents/athletes/test","PATCH"),"fixture-key"));
  need(!allowed(fake("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=other","POST"),"fixture-key"));
  console.log("PASS: staging, auth project and no-write guard tests");
} else {
  await run();
}
