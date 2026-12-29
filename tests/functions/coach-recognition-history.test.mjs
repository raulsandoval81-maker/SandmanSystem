import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const script = read("public/coaches/recognition/recognition.js");
const ids = ["stripeCount", "certificateCount", "testingCount", "promotionCount", "ceremonyCount"];
const keys = ["stripeAwards", "certificates", "testing", "promotions", "ceremonies"];

class Element {
  constructor(tag = "") { this.tag = tag; this.children = []; this.textContent = ""; this.attrs = {}; }
  appendChild(el) { this.children.push(el); }
  replaceChildren() { this.children = []; }
  setAttribute(k, v) { this.attrs[k] = v; }
  set innerHTML(_) { throw new Error("Unsafe HTML insertion"); }
}
function fixture() {
  const queue = Object.fromEntries(keys.map((k, i) => [k, [{ athleteName: `Athlete ${i + 1}`, athleteUid: `SYN-${i}`, stage: "STRIPE_PROGRESS", decision: { tier: 1, stripe: 2 } }]]));
  return { ok: true, queue, system: Object.fromEntries(keys.map(k => [k, 1])), legacy: Object.fromEntries(keys.map(k => [k, 99])) };
}
const flatten = el => [el, ...el.children.flatMap(flatten)];
async function run(data, { denied = false, responseOK = true, reject = false } = {}) {
  assert.match(script, /await import\("\/assets\/js\/coach-guard.js"\)/);
  const elements = Object.fromEntries([...ids, "queue", "queueStatus"].map(id => [id, new Element()]));
  const calls = [];
  const mockGuard = { requireCoach: async () => {
    if (denied) throw new Error("denied");
    return { user: { getIdToken: async force => { assert.equal(force, true); return "synthetic-token"; } } };
  }};
  const ctx = vm.createContext({
    document: { getElementById: id => elements[id], createElement: tag => new Element(tag) },
    mockGuard,
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (reject) throw new Error("offline");
      return { ok: responseOK, json: async () => data };
    }
  });
  // Stub only the browser's imported guard; execute the actual entry point
  // and rendering against a synthetic DOM. The production import is asserted.
  const executable = script.replace('await import("/assets/js/coach-guard.js")', 'await Promise.resolve(mockGuard)');
  await vm.runInContext(executable, ctx);
  const count = () => ids.map(id => elements[id].textContent);
  const text = () => flatten(elements.queue).map(el => el.textContent).join(" ");
  return { elements, calls, count, text };
}
test("canonical stage-driven counts and all five category rows render", async () => {
  const r = await run(fixture());
  assert.deepEqual(r.count(), ["1", "1", "1", "1", "1"]);
  for (let i = 1; i <= 5; i++) assert.match(r.text(), new RegExp(`Athlete ${i}`));
  assert.equal(r.elements.queue.children.length, 5);
  assert.equal(r.elements.queue.attrs["aria-busy"], "false");
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].url, "/testRecognitionQueue");
  assert.equal(r.calls[0].options.method, "GET");
  assert.equal(r.calls[0].options.headers.Authorization, "Bearer synthetic-token");
  assert.equal(r.calls[0].options.cache, "no-store");
});
test("zero is rendered only for a verified empty queue", async () => {
  const d = fixture();
  d.queue.certificates = [];
  d.system.certificates = 0;
  const r = await run(d);
  assert.equal(r.count()[1], "0");
  assert.match(r.text(), /No items returned/);
});
test("legacy counts work only when exact corresponding arrays agree", async () => {
  const d = fixture();
  Object.assign(d, d.system); delete d.system;
  const r = await run(d);
  assert.deepEqual(r.count(), ["1", "1", "1", "1", "1"]);
  d.certificates = 2;
  assert.equal((await run(d)).count()[1], "—");
});
test("missing or mismatched queues cannot imply zero or show unverified names", async () => {
  const d = fixture();
  delete d.queue.stripeAwards;
  d.system.testing = 2;
  d.queue.promotions = [null];
  const r = await run(d);
  assert.deepEqual(r.count(), ["—", "1", "—", "—", "1"]);
  assert.doesNotMatch(r.text(), /Athlete 3/);
  assert.match(r.elements.queueStatus.textContent, /could not be verified/);
});
test("denied coach makes no request", async () => {
  const r = await run(fixture(), { denied: true });
  assert.equal(r.calls.length, 0);
  assert.deepEqual(r.count(), ids.map(() => "—"));
  assert.equal(r.elements.queue.children.length, 0);
});
test("HTTP errors, rejected reads, and malformed responses display unavailable, not zero", async () => {
  for (const [data, options] of [[fixture(), {responseOK:false}], [fixture(), {reject:true}], [{ok:false}, {}], [{ok:true}, {}]]) {
    const r = await run(data, options);
    assert.deepEqual(r.count(), ids.map(() => "—"));
    assert.equal(r.elements.queue.children.length, 0);
    assert.match(r.elements.queueStatus.textContent, /could not be loaded/);
  }
});
test("athlete text is never interpreted as HTML and legacy note is retained", async () => {
  const d = fixture();
  d.queue.stripeAwards[0].athleteName = '<img src=x onerror=alert(1)>';
  d.queue.stripeAwards[0].ceremonyEligible = false;
  const r = await run(d);
  assert.match(r.text(), /<img src=x onerror=alert\(1\)>/);
  assert.match(r.text(), /Legacy recognition only/);
  assert.equal(flatten(r.elements.queue).filter(el => el.tag === "img").length, 0);
});
test("all owning workflow destinations are fixed local links", async () => {
  const r = await run(fixture());
  assert.deepEqual(flatten(r.elements.queue).filter(el => el.tag === "a").map(el=>el.href), [
    "/coaches/progression/", "/coaches/ceremonies/certificates/queue.html", "/coaches/testing/",
    "/coaches/progression/queue.html", "/coaches/ceremonies/"
  ]);
});
test("loading UI never begins with false zeros", () => {
  const html = read("public/coaches/recognition/index.html");
  for (const id of ids) assert.match(html, new RegExp(`id="${id}">—`));
  assert.match(html, /id="queueStatus" role="status"/);
});
test("promotion history links to existing owner without replacing scoped roster guard", () => {
  const history = read("public/coaches/progression/queue.js");
  assert.match(history, /await ensureSignedIn\(\)/);
  assert.match(history, /await getScopedCoachAthletes\(\)/);
  assert.doesNotMatch(history, /getDocs\(collection\(db, "athletes"\)\)/);
  assert.match(history, /href="\/coaches\/testing-history\/"[^>]*>Open Testing Activity History/);
  assert.doesNotMatch(history, /Coming Soon/);
});

test("existing follow-through still uses only the authorized scoped list", async () => {
  const source = read("public/coaches/progression/queue.js").replace(/^import[\s\S]*?from "[^"]+";\n/gm, "");
  const elements = Object.fromEntries(["cooldownList", "promotionList", "freezeList", "recentList"].map(id => [id, {innerHTML: ""}]));
  const actors = [
    {id:"SYN-1", data:()=>({fullName:"Synthetic Cooldown", testing:{state:"COOLDOWN", cooldownUntil:"2099-01-01"}})},
    {id:"SYN-2", data:()=>({fullName:"Synthetic Promote", testing:{state:"COOLDOWN", cooldownUntil:"2000-01-01"}})},
    {id:"SYN-3", data:()=>({fullName:"Synthetic Preparation", testing:{state:"FREEZE"}})},
    {id:"SYN-4", data:()=>({fullName:"Filtered", isTest:true, testing:{state:"FREEZE"}})}
  ];
  let signedIn = false, scopedReads = 0;
  await vm.runInNewContext(source, {
    document: {getElementById: id=>elements[id]},
    ensureSignedIn: async()=>{signedIn=true},
    getScopedCoachAthletes: async()=>{ assert.equal(signedIn,true); scopedReads++; return actors; },
    console
  });
  assert.equal(scopedReads,1);
  assert.match(elements.cooldownList.innerHTML,/Synthetic Cooldown/);
  assert.match(elements.promotionList.innerHTML,/Synthetic Promote/);
  assert.match(elements.freezeList.innerHTML,/Synthetic Preparation/);
  assert.doesNotMatch(elements.freezeList.innerHTML,/Filtered/);
  assert.match(elements.recentList.innerHTML,/\/coaches\/testing-history\//);
});
