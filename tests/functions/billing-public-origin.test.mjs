import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { resolveBillingPublicBaseUrl } =
  require("../../functions/lib/proposals/billingPublicBaseUrl.js");
const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("staging client review and checkout use only the staging origin", () => {
  const stage = { GCLOUD_PROJECT: "sandman-combat-staging" };
  assert.equal(resolveBillingPublicBaseUrl(stage), "https://sandman-combat-staging.web.app");
  assert.equal(resolveBillingPublicBaseUrl({
    FIREBASE_CONFIG: JSON.stringify({ projectId: "sandman-combat-staging" }),
  }), "https://sandman-combat-staging.web.app");
  assert.equal(resolveBillingPublicBaseUrl({
    ...stage,
    SANDMAN_PUBLIC_BASE_URL: "https://sandman-combat-staging.web.app/",
  }), "https://sandman-combat-staging.web.app");
  for (const liveUrl of ["https://sandmancombat.com", "https://www.sandmancombat.com"]) {
    assert.throws(() => resolveBillingPublicBaseUrl({
      ...stage, SANDMAN_PUBLIC_BASE_URL: liveUrl,
    }), /does not match/);
  }
});

test("production client review and checkout use only the approved production origin", () => {
  const production = { GOOGLE_CLOUD_PROJECT: "sandmandashboard" };
  assert.equal(resolveBillingPublicBaseUrl(production), "https://sandmancombat.com");
  assert.equal(resolveBillingPublicBaseUrl({
    ...production, SANDMAN_PUBLIC_BASE_URL: "https://www.sandmancombat.com/",
  }), "https://www.sandmancombat.com");
  assert.throws(() => resolveBillingPublicBaseUrl({
    ...production, SANDMAN_PUBLIC_BASE_URL: "https://sandman-combat-staging.web.app",
  }), /does not match/);
});

test("missing, conflicting or unknown Firebase identities cannot issue billing links", () => {
  assert.throws(() => resolveBillingPublicBaseUrl({}), /verified Firebase project/);
  assert.throws(() => resolveBillingPublicBaseUrl({
    GCLOUD_PROJECT: "sandman-combat-staging", GOOGLE_CLOUD_PROJECT: "sandmandashboard",
  }), /verified Firebase project/);
  assert.throws(() => resolveBillingPublicBaseUrl({
    GCLOUD_PROJECT: "some-other-project",
  }), /not approved/);
  assert.throws(() => resolveBillingPublicBaseUrl({
    FIREBASE_CONFIG: "{bad-json",
  }), /Invalid Firebase/);
});

test("family review and both checkout modes share the guarded URL resolver", () => {
  const review = read("functions/src/proposals/issueProposalClientReview.ts");
  const checkout = read("functions/src/proposals/createProposalCheckout.ts");
  assert.match(review, /sendEmail \? resolveBillingPublicBaseUrl\(\) : ""/);
  assert.match(review, /\$\{reviewBaseUrl\}\$\{reviewPath\}/);
  assert.doesNotMatch(review, /`https:\/\/sandmancombat\.com\$\{reviewPath\}`/);
  assert.equal((checkout.match(/const publicBaseUrl = resolveBillingPublicBaseUrl\(\);/g) || []).length, 2);
  assert.doesNotMatch(checkout, /\|\| "https:\/\/www\.sandmancombat\.com"/);
});

test("both autopay setup paths resolve project origin before Stripe session work", () => {
  const setup = read("functions/src/billing/proposalAutopaySetup.ts");
  const shared = setup.slice(setup.indexOf("export async function createProposalAutopaySetupSession"), setup.indexOf("export async function createProposalAutopaySetupSession") + 6000);
  assert.match(shared, /nextBillingUnix\(proposal, flow\);\s*const publicBaseUrl = resolveBillingPublicBaseUrl\(\);\s*const pendingSessionId/);
  assert.match(setup, /nextBillingUnix\(proposal, "cash_prepaid"\);\s*const publicBaseUrl = resolveBillingPublicBaseUrl\(\);\s*const pendingSessionId/);
  assert.equal((setup.match(/const publicBaseUrl = resolveBillingPublicBaseUrl\(\);/g) || []).length, 2);
  assert.equal((setup.match(/\$\{publicBaseUrl\}\/billing\/success\//g) || []).length, 2);
  assert.equal((setup.match(/\$\{publicBaseUrl\}\/billing\/cancel\//g) || []).length, 2);
  assert.doesNotMatch(setup, /SANDMAN_PUBLIC_BASE_URL|https:\/\/www\.sandmancombat\.com/);
});

test("both resume branches reject unsafe saved Stripe return URLs before returning a session", async () => {
  const setup = read("functions/src/billing/proposalAutopaySetup.ts");
  const ts = createRequire(new URL("../../functions/package.json", import.meta.url))("typescript");
  const vm = await import("node:vm");
  const start = setup.indexOf("export function assertAutopaySetupReturnUrls(");
  const end = setup.indexOf("export async function createProposalAutopaySetupSession", start);
  assert.ok(start >= 0 && end > start);
  const exports = {};
  class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  vm.runInNewContext(ts.transpileModule(setup.slice(start, end), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, { exports, HttpsError });
  const stage = resolveBillingPublicBaseUrl({ GCLOUD_PROJECT: "sandman-combat-staging" });
  const production = resolveBillingPublicBaseUrl({ GCLOUD_PROJECT: "sandmandashboard" });
  const valid = origin => ({
    id: "cs_synthetic", status: "open", url: "https://checkout.stripe.com/synthetic",
    success_url: origin + "/billing/success/?autopay=1&session_id={CHECKOUT_SESSION_ID}",
    cancel_url: origin + "/billing/cancel/?autopay=1",
  });
  const branches = [...setup.matchAll(/if \(existing\.status === "open"\) \{[\s\S]*?resumed: true[\s\S]*?\};\s*\}/g)];
  assert.equal(branches.length, 2);
  for (const [branch] of branches) {
    assert.match(branch, /assertAutopaySetupReturnUrls\(existing, publicBaseUrl\)/);
    // Execute each real resume branch, rather than only testing its helper.
    const run = vm.runInNewContext("(function(existing, publicBaseUrl) { const proposalId = 'synthetic'; " + branch + " })", {
      assertAutopaySetupReturnUrls: exports.assertAutopaySetupReturnUrls, HttpsError,
    });
    assert.equal(run(valid(stage), stage).resumed, true);
    assert.equal(run(valid(production), production).resumed, true);
    for (const session of [
      valid(production),
      valid("https://www.sandmancombat.com"),
      { ...valid(stage), cancel_url: valid(production).cancel_url },
      { ...valid(stage), success_url: valid(production).success_url },
      { ...valid(stage), success_url: null },
      { ...valid(stage), cancel_url: "not a URL" },
      { ...valid(stage), cancel_url: stage + ".evil.example/billing/cancel/?autopay=1" },
      { ...valid(stage), url: null },
    ]) assert.throws(() => run(session, stage), /invalid return URLs|no checkout URL/);
    assert.throws(() => run(valid(stage), production), /invalid return URLs/);
  }
  // The prepaid path must not swallow a validation or retrieval error and
  // proceed to create a duplicate setup session.
  assert.doesNotMatch(setup, /Existing setup session could not be reused/);
});
