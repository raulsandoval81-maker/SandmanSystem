import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync("public/athletes/arsenal/arsenal.linker.js", "utf8");
const router = source.replace(/^import\s+[\s\S]*?;\s*/gm, "");
const html = readFileSync("public/athletes/arsenal/index.html", "utf8");
const journey = await import("data:text/javascript;base64," +
  readFileSync("public/assets/js/athlete-journey-routes.js").toString("base64"));

const owner = type => ({ athleteId: "owned-case", athlete: { profileType: type } });
const error = code => Object.assign(new Error(code), { code });
async function run(outcomes, { legacy = false } = {}) {
  const delays = [], redirects = [], persisted = [], cleared = [], lookups = [];
  const nodes = {
    "arsenal-route-status": { textContent: "" },
    "arsenal-route-retry": { hidden: true, addEventListener(type, handler) { this.click = handler; } },
    "arsenal-route-access": { hidden: true },
  };
  let reloads = 0;
  await runInNewContext(router, {
    URLSearchParams,
    location: { search: "?id=untrusted&discipline=boxing", replace(path) { redirects.push(path); }, reload() { reloads++; } },
    localStorage: { getItem() { return null; } },
    document: { getElementById: id => legacy ? null : nodes[id], querySelector: () => nodes["arsenal-route-status"] },
    console: { error() {} },
    setTimeout(fn, delay) { delays.push(delay); fn(); },
    resolveSignedInSelfAthlete(...args) {
      lookups.push(args.length);
      const next = outcomes.shift();
      if (next instanceof Error) throw next;
      assert.ok(next, "extra lookup");
      return next;
    },
    ...journey,
    persistVerifiedAthleteId(id) { persisted.push(id); },
    clearUnverifiedAthleteId() { cleared.push(true); },
  });
  return { delays, redirects, persisted, cleared, lookups, nodes, reloads: () => reloads };
}

test("successful first lookup stays immediate and routes the verified athlete, not the URL ID", async () => {
  const r = await run([owner("teen")]);
  assert.deepEqual(r.delays, []);
  assert.deepEqual(r.lookups, [0]);
  assert.deepEqual(r.redirects, ["/athletes/arsenal/arsenal.html?id=owned-case&discipline=boxing"]);
});
test("one unavailable response retries the same ownership check and still routes Youth to Mini", async () => {
  const r = await run([error("unavailable"), owner("youth")]);
  assert.deepEqual(r.delays, [300]);
  assert.deepEqual(r.lookups, [0, 0]);
  assert.deepEqual(r.persisted, ["owned-case"]);
  assert.deepEqual(r.cleared, []);
  assert.deepEqual(r.redirects, ["/athletes/arsenal/mini-arsenal.html?id=owned-case&discipline=boxing"]);
});
test("two unavailable responses stop and offer a manual retry and safe return link", async () => {
  const r = await run([error("unavailable"), error("firestore/unavailable")]);
  assert.deepEqual(r.lookups, [0, 0]);
  assert.deepEqual(r.redirects, []);
  assert.deepEqual(r.persisted, []);
  assert.deepEqual(r.cleared, [true]);
  assert.match(r.nodes["arsenal-route-status"].textContent, /temporarily unavailable/);
  assert.equal(r.nodes["arsenal-route-retry"].hidden, false);
  assert.equal(r.nodes["arsenal-route-access"].hidden, false);
  r.nodes["arsenal-route-retry"].click();
  assert.equal(r.reloads(), 1);
});
test("permission denial never retries or routes", async () => {
  const r = await run([error("permission-denied")]);
  assert.deepEqual(r.lookups, [0]);
  assert.deepEqual(r.redirects, []);
  assert.deepEqual(r.persisted, []);
  assert.equal(r.nodes["arsenal-route-retry"].hidden, true);
});
test("a retry that does not verify an athlete still sends the viewer to Athlete Access", async () => {
  const r = await run([error("unavailable"), { athleteId: "", athlete: null }]);
  assert.deepEqual(r.lookups, [0, 0]);
  assert.deepEqual(r.persisted, []);
  assert.deepEqual(r.redirects, ["/athletes/auth/"]);
});
test("cached older markup still routes safely with the new module", async () => {
  const r = await run([error("unavailable"), owner("teen")], { legacy: true });
  assert.deepEqual(r.lookups, [0, 0]);
  assert.deepEqual(r.redirects, ["/athletes/arsenal/arsenal.html?id=owned-case&discipline=boxing"]);
});
test("router browser shell has live status and a versioned script URL", () => {
  assert.match(html, /id="arsenal-route-status" role="status"/);
  assert.match(html, /id="arsenal-route-access" href="\/athletes\/auth\/"/);
  assert.match(html, /arsenal\.linker\.js\?v=transient-retry-1/);
});
