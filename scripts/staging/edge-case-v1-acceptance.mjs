import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";

const project = "sandman-combat-staging";
const origin = `https://${project}.web.app`;
const callable = `https://us-central1-${project}.cloudfunctions.net/executeHistoricalCashDisposition`;
const phase = process.argv[2];
assert(["transport", "live"].includes(phase));
assert.equal(process.env.GITHUB_WORKFLOW_REF,
  "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main");
assert.equal(process.env.CONFIRM_PROJECT, project);
assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
const fixture = JSON.parse(process.env.P0_STAGING_FIXTURES).roles.management;
assert(/^staging-/.test(fixture.uid) && /@example\.(com|org|net|invalid)$/.test(fixture.email));
assert(process.env.P0_STAGING_PASSWORD?.length >= 12);
const { chromium } = await import(process.env.P0_PLAYWRIGHT);
const browser = await chromium.launch({ env: { PATH: process.env.PATH, HOME: process.env.HOME } });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (url.origin === origin && method === "GET") return route.continue();
    if (url.origin === "https://www.gstatic.com" && method === "GET") return route.continue();
    if (url.origin === "https://identitytoolkit.googleapis.com" && method === "POST"
        && ["/v1/accounts:signInWithPassword", "/v1/accounts:lookup"].includes(url.pathname)) return route.continue();
    if (req.url() === callable && ["POST", "OPTIONS"].includes(method)) return route.continue();
    return route.abort();
  });
  const marker = await page.goto(origin + "/staging-environment.json");
  const config = await marker.json();
  assert.equal(config.projectId, project);
  assert.equal(config.syntheticDataOnly, true);

  const results = await page.evaluate(async ({ project, callable, fixture, password }) => {
    const { auth } = await import("/assets/js/firebase-init.js");
    if (auth.app.options.projectId !== project) throw new Error("Unexpected Firebase project");
    const { signInWithEmailAndPassword } = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    const { user } = await signInWithEmailAndPassword(auth, fixture.email, password);
    const token = await user.getIdTokenResult();
    if (user.uid !== fixture.uid || token.claims.synthetic !== true || token.claims.aud !== project) {
      throw new Error("Unexpected staging actor");
    }

    async function invoke(authorization) {
      const response = await fetch(callable, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json", ...authorization },
        body: JSON.stringify({ data: { confirmed: false } }),
      });
      const { error } = await response.json();
      return [response.status, error?.status];
    }
    return {
      signedOut: await invoke({}),
      signedIn: await invoke({ Authorization: "Bearer " + token.token }),
    };
  }, { project, callable, fixture, password: process.env.P0_STAGING_PASSWORD });
  assert.deepEqual(results.signedOut, [401, "UNAUTHENTICATED"]);
  assert.deepEqual(results.signedIn, [400, "INVALID_ARGUMENT"]);

  if (phase === "live") {
    const response = await page.goto(origin + "/management/billing/billing.js");
    assert(response.ok());
    assert.match(await response.text(), /httpsCallable\(functions, "executeHistoricalCashDisposition"\)/);
  }
  writeFileSync(`edge-case-v1-${phase}-acceptance.json`, JSON.stringify({
    status: "PASS", project, phase, applicationSha: "ac445c87c982aba8f6ba56a5c1e02ec963e3db6f", ...results,
  }) + "\n");
} finally {
  await browser.close();
}
