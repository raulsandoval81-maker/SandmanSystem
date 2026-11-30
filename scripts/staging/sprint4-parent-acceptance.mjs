import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";

const project = "sandman-combat-staging";
const origin = "https://" + project + ".web.app";
const uid = "staging-sprint4-acceptance-parent-v1";
const athleteId = "staging-sprint4-acceptance-athlete-v1";
const result = { project, status: "STOP_NO_RETRY", phase: "boundary", viewports: [] };
let browser;
try {
  assert.equal(process.env.GITHUB_REPOSITORY, "raulsandoval81-maker/SandmanSystem");
  assert.equal(process.env.GITHUB_WORKFLOW_REF, "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main");
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
  assert.equal(process.env.CONFIRM_PROJECT, project);
  if (process.env.GUARDIAN_RELEASE_ACTION === "sprint4-guardian-staging-release") {
    assert.equal(process.env.GUARDIAN_RELEASE_APPROVAL, "APPROVE_SPRINT4_GUARDIAN_SIX_CALLABLES_AND_RULES");
  } else {
    assert.equal(process.env.PARENT_HOSTING_ACTION, "sprint4-parent-hosting-only");
    assert.equal(process.env.PARENT_HOSTING_APPROVAL, "APPROVE_SPRINT4_PARENT_THREE_HOSTING_ASSETS");
  }
  const password = process.env.P0_STAGING_PASSWORD;
  assert(password?.length >= 12);
  const { chromium } = await import(process.env.P0_PLAYWRIGHT);
  browser = await chromium.launch({ env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && request.method() === "GET") return route.continue();
    if (url.protocol !== "https:") return route.abort();
    if (["www.gstatic.com", "identitytoolkit.googleapis.com", "securetoken.googleapis.com"].includes(url.hostname)) return route.continue();
    if (url.hostname === "firestore.googleapis.com"
        && url.pathname.includes("/Firestore/Listen/")) return route.continue();
    if (url.origin === `https://us-central1-${project}.cloudfunctions.net`
        && ["/getMyAthlete", "/spartanSessionCall"].includes(url.pathname)) {
      if (url.pathname !== "/spartanSessionCall" || request.method() === "OPTIONS"
          || (request.postDataJSON()?.data?.action === "load"
            && request.postDataJSON()?.data?.athleteId === athleteId)) return route.continue();
    }
    return route.abort();
  });
  const page = await context.newPage();
  result.phase = "linked synthetic Parent sign-in";
  const marker = await page.goto(origin + "/staging-environment.json");
  assert(marker?.ok());
  assert.equal(new URL(page.url()).origin, origin);
  const config = await marker.json();
  assert.equal(config.projectId, project);
  assert.equal(config.syntheticDataOnly, true);
  const signedIn = await page.evaluate(async ({ uid, password, project }) => {
    const { auth } = await import("/assets/js/firebase-init.js");
    if (auth.app.options.projectId !== project) return false;
    const { signInWithEmailAndPassword } = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    const { user } = await signInWithEmailAndPassword(auth, uid + "@example.invalid", password);
    const { claims } = await user.getIdTokenResult();
    return user.uid === uid && claims.synthetic === true && claims.aud === project;
  }, { uid, password, project });
  assert.equal(signedIn, true);
  for (const width of [1280, 390]) {
    result.phase = `Parent card at ${width}px`;
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto(origin + "/parent/my-athlete/?id=" + athleteId);
    assert(response?.ok());
    assert.equal(new URL(page.url()).origin, origin);
    const card = page.locator("#parent-spartan");
    await card.waitFor({ state: "visible", timeout: 25000 });
    await page.evaluate(() => document.body.classList.remove("lang-es"));
    for (const label of ["STRENGTH", "SPARTAN I", "1 / 40", "2.5%", "Coach verified", "Next: Session"]) {
      assert(await card.getByText(label, { exact: true }).isVisible());
    }
    assert.equal(await card.locator("[data-spartan-next-number]").innerText(), "2");
    const layout = await card.evaluate(element => {
      const bar = element.querySelector("progress");
      const rect = element.getBoundingClientRect();
      const gold = getComputedStyle(bar).getPropertyValue("--gold").trim();
      const probe = document.createElement("span");
      probe.style.color = gold;
      element.append(probe);
      const goldColor = getComputedStyle(probe).color;
      probe.remove();
      return { fits: rect.left >= 0 && rect.right <= innerWidth,
        value: bar.value, max: bar.max, gold: Boolean(gold) && getComputedStyle(bar).accentColor === goldColor };
    });
    assert.deepEqual(layout, { fits: true, value: 1, max: 40, gold: true });
    await card.screenshot({ path: `sprint4-parent-${width}.png` });
    await page.evaluate(() => document.body.classList.add("lang-es"));
    assert(await card.getByText("FUERZA", { exact: true }).isVisible());
    assert(await card.getByText("Verificado por el entrenador", { exact: true }).isVisible());
    assert.match(await card.locator('[data-spartan-percent="es"]').innerText(), /^2,5\s*%$/);
    result.viewports.push({ width, ...layout, english: "PASS", spanish: "PASS" });
  }
  result.status = "PASS";
} catch (error) {
  result.errorType = ["AssertionError", "TimeoutError", "TypeError"].includes(error?.name) ? error.name : "ExecutionError";
  process.exitCode = 1;
} finally {
  try {
    await browser?.close();
  } finally {
    writeFileSync("sprint4-parent-acceptance.json", JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify(result));
  }
}
