import {createHash} from "node:crypto";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

// Local fixture only: for a protected synthetic browser session, route ONLY
// these URLs to the output bytes. Never upload this directory to Firebase.
// Fixture flags satisfy the real player's filters; they do not certify content.
const [target, revision] = process.argv.slice(2);
assert.equal(target, "sandman-combat-staging", "Expected staging-only target");
assert(/^[a-f0-9]{40}$/.test(revision || ""), "Expected exact reviewed commit SHA");
const root = fileURLToPath(new URL("../../../", import.meta.url));
const git = (...args) => execFileSync("git", ["-C", root, ...args], {maxBuffer: 2**20});
assert.equal(git("rev-parse", "HEAD").toString().trim(), revision, "Wrong checkout");
const blob = path => git("show", revision + ":" + path);
const ids = [
  "usaw-kids-folkstyle-2027", "cif-central-hs-folkstyle-2027",
  "ifma-youth-core-2026", "usa-boxing-core-2026",
];
const files = new Map();
for (const route of [
  "/athletes/combat-iq/index.html", "/athletes/combat-iq/combat-iq.js",
  "/assets/js/combat-iq/access-policy.js", "/assets/js/combat-iq/engine.js",
  "/assets/js/combat-iq/foundations-next.js", "/assets/js/combat-iq/progress.js",
  "/assets/js/combat-iq/question-bank.js",
]) files.set(route, blob("public" + route));
const catalogRoute = "/data/combat-iq/v2/catalog.json";
const catalog = JSON.parse(blob("public" + catalogRoute));
assert.equal(catalog.packs.filter(pack => ids.includes(pack.id)).length, 4, "Missing pack");
for (const pack of catalog.packs) {
  if (!ids.includes(pack.id)) continue;
  const draft = JSON.parse(blob("docs/combat-iq/qualifier-candidates/" + pack.id + ".json"));
  assert.equal(draft.bankId, pack.id);
  assert.equal(draft.questions.length, 25);
  assert.equal(new Set(draft.questions.map(q => q.id)).size, 25);
  for (const q of draft.questions) {
    assert.equal(q.publicationStatus, "draft");
    assert.equal(q.sport, pack.sport);
  }
  const route = "/data/combat-iq/v2/" + pack.id + ".json";
  Object.assign(pack, {url: route, publicationStatus: "published", reviewStatus: "source-verified"});
  files.set(route, Buffer.from(JSON.stringify({
    ...draft, questions:draft.questions.map(q => ({...q, publicationStatus:"published", reviewStatus:"source-verified"})),
    fixtureOnly: true,
  })));
}
files.set(catalogRoute, Buffer.from(JSON.stringify({...catalog, fixtureOnly:true})));
const {mkdtemp} = await import("node:fs/promises");
const out = await mkdtemp(join(tmpdir(), "combat-iq-synthetic-preview-"));
const manifest = {fixtureOnly:true, target, revision, files:{}};
for (const [route, data] of files) {
  const path = join(out, route.slice(1));
  await mkdir(path.slice(0, path.lastIndexOf("/")), {recursive:true});
  await writeFile(path, data, {flag:"wx"});
  manifest.files[route] = createHash("sha256").update(await readFile(path)).digest("hex");
}
await writeFile(join(out,"fixture-manifest.json"), JSON.stringify(manifest, null, 2), {flag:"wx"});
console.log(JSON.stringify({fixtureOnly:true, output:out, ...manifest}));
