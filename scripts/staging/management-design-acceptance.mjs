import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const project = "sandman-combat-staging";
const origin = `https://${project}.web.app`;
const mode = process.argv[2];
const pages = [
  ["pricing", "/management/pricing/", "pricing", ["pricingMode", "enrollmentEntryPanel"]],
  ["prospect", "/connect/admissions/calculator/", "pricing", ["saveDraftButton", "submitReviewButton"]],
  ["proposal", "/connect/proposals/", "proposal", ["appointmentContext", "openProspectBuilderBtn"]],
  ["edge", "/management/manual-edge-case-proposal/", "edge-case", ["caseSearchForm", "loadForm", "recoveryPanel"]],
];
const receipt = { mode, status: "STOP_NO_RETRY", phase: "boundary", checks: [] };
let browser;
try {
  assert(["preview", "live"].includes(mode));
  assert.equal(process.env.GITHUB_REPOSITORY, "raulsandoval81-maker/SandmanSystem");
  assert.equal(process.env.GITHUB_WORKFLOW_REF, "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main");
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
  assert.equal(process.env.CONFIRM_PROJECT, project);
  const fixture = JSON.parse(process.env.P0_STAGING_FIXTURES).roles.management;
  assert(/^staging-/.test(fixture.uid) && /@example\.(com|org|net|invalid)$/.test(fixture.email));
  const password = process.env.P0_STAGING_PASSWORD;
  assert(password?.length >= 12);
  const { chromium } = await import(process.env.P0_PLAYWRIGHT);
  browser = await chromium.launch({ env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const overlay = new Map(pages.map(([, path]) => [path, [path + "index.html", "text/html"]]));
  for (const [path, data] of [...overlay]) overlay.set(data[0], data);
  for (const [suffix, type] of [["css", "text/css"], ["js", "text/javascript"]]) {
    const path = "/management/shared/management-engine-workspace." + suffix;
    overlay.set(path, [path, type]);
  }
  await ctx.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (url.origin === origin && ["GET", "HEAD"].includes(method)) {
      const asset = mode === "preview" && overlay.get(url.pathname);
      return asset ? route.fulfill({ contentType: asset[1], body: readFileSync("candidate/public" + asset[0]) }) : route.continue();
    }
    if (url.origin === "https://www.gstatic.com" && method === "GET") return route.continue();
    if (url.origin === "https://identitytoolkit.googleapis.com" && method === "POST" &&
        ["/v1/accounts:signInWithPassword", "/v1/accounts:lookup"].includes(url.pathname)) return route.continue();
    if (url.origin === "https://securetoken.googleapis.com" && method === "POST" &&
        url.pathname === "/v1/token") return route.continue();
    if (url.origin === "https://firestore.googleapis.com" && ["GET", "POST"].includes(method)
        && url.pathname === "/google.firestore.v1.Firestore/Listen/channel"
        && url.searchParams.get("database") === `projects/${project}/databases/(default)`) return route.continue();
    return route.abort();
  });
  const page = await ctx.newPage();
  receipt.phase = "synthetic Management authentication";
  const marker = await page.goto(origin + "/staging-environment.json");
  assert(marker?.ok());
  const config = await marker.json();
  assert.equal(config.projectId, project);
  assert.equal(config.syntheticDataOnly, true);
  assert(await page.evaluate(async ({ project, fixture, password }) => {
    const { auth } = await import("/assets/js/firebase-init.js");
    if (auth.app.options.projectId !== project) return false;
    const { signInWithEmailAndPassword } = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    const { user } = await signInWithEmailAndPassword(auth, fixture.email, password);
    const { claims } = await user.getIdTokenResult();
    return user.uid === fixture.uid && claims.synthetic === true && claims.aud === project;
  }, { project, fixture, password }));
  // Request only the signed-out guard; never load financial records or submit a case.
  receipt.phase = "read-only Edge Case callable transport";
  const edge = await fetch(`https://us-central1-${project}.cloudfunctions.net/manualEdgeCaseProposal`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: { mode: "load" } }),
  });
  receipt.edgeHttpStatus = edge.status;
  assert.equal(edge.status, 401);
  assert.equal((await edge.json()).error?.status, "UNAUTHENTICATED");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path, engine, controls] of pages) {
      receipt.phase = `${name} at ${width}px`;
      const response = await page.goto(origin + path);
      assert(response?.ok());
      const workspace = page.locator(`[data-management-engine="${engine}"]`);
      const nav = workspace.getByRole("navigation", { name: "Management engines" });
      await nav.waitFor({ state: "visible", timeout: 15000 });
      assert.equal(new URL(page.url()).pathname, path);
      for (const id of controls) assert.equal(await workspace.locator("#" + id).count(), 1);
      assert.equal(await nav.locator('a[aria-current="page"]').count(), 1);
      assert.equal(await nav.getByRole("link", { name: "Pipeline History" }).getAttribute("href"), "/management/pipeline-history/");
      const toggle = nav.getByRole("button", { name: "Toggle Management appearance" });
      for (const theme of ["day", "night"]) {
        receipt.phase = `${name} at ${width}px in ${theme}`;
        if (await toggle.getAttribute("aria-pressed") !== String(theme === "night")) await toggle.click();
        assert.equal(await page.locator("html").getAttribute("data-management-theme"), theme);
        const banner = workspace.locator(".management-engine-banner");
        assert(await banner.isVisible());
        assert(await nav.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1));
        // Capture the reviewed header only. No family records enter artifacts.
        await banner.screenshot({ path: `management-${mode}-${name}-${width}-${theme}.png` });
        receipt.checks.push({ name, width, theme });
      }
    }
  }
  receipt.status = "PASS";
} catch (error) {
  receipt.errorType = ["AssertionError", "TimeoutError", "TypeError"].includes(error?.name) ? error.name : "ExecutionError";
  process.exitCode = 1;
} finally {
  try {
    await browser?.close();
  } finally {
    writeFileSync(`management-design-${mode}.json`, JSON.stringify(receipt, null, 2) + "\n");
    console.log(JSON.stringify(receipt));
  }
}
