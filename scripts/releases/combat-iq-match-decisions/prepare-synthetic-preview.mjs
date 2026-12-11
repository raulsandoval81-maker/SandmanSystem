import {createHash} from "node:crypto";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

// Local fixture only: for a protected synthetic browser session, route ONLY
// these URLs to the output bytes. Never upload this directory to Firebase.
// Fixture flags satisfy the real player's filters; they do not certify content.
const [target, revision, candidateRoot] = process.argv.slice(2);
assert.equal(target, "sandman-combat-staging", "Expected staging-only target");
assert(/^[a-f0-9]{40}$/.test(revision || ""), "Expected exact reviewed commit SHA");
const root = candidateRoot ? resolve(candidateRoot) : fileURLToPath(new URL("../../../", import.meta.url));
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
  ...["foundations-style-packs","match-decisions","match-decisions-session","match-decisions-panel","match-decisions-catalog"].map(name=>"/assets/js/combat-iq/"+name+".mjs"),
]) files.set(route, blob("public" + route));
const catalogRoute = "/data/combat-iq/v2/catalog.json";
const catalog = JSON.parse(blob("public" + catalogRoute));
for (const id of [...ids, "usaw-freestyle-iq1-2027", "usaw-greco-roman-iq1-2027"]) {
  const pack = catalog.packs.find(row => row.id === id);
  const expected = "/data/combat-iq/v2/" + id + ".json";
  assert(pack && pack.url === expected && pack.publicationStatus === "published" && pack.reviewStatus === "source-verified");
  const bytes=blob("public"+expected);
  const bank=JSON.parse(bytes);
  assert.equal(bank.bankId,id);
  assert(!bank.fixtureOnly && bank.questions.every(q=>q.publicationStatus==="published" && (q.reviewStatus==="source-verified" ||
    (bank.releaseAuthorization==="owner-authorized-post-launch-review" && ["source-verified", "owner-authorized-post-launch-review"].includes(q.reviewStatus)))));
  const matchRoute="/data/combat-iq/v2/match-decisions-"+id+".json";
  const match=blob("public"+matchRoute), matchBank=JSON.parse(match);
  assert.equal(matchBank.packId,id);
  assert.equal(matchBank.releaseAuthorization,"owner-authorized-post-launch-review");
  assert.equal(matchBank.scenarios.length,75);
  assert(matchBank.scenarios.every(q=>q.roundUse==="assessment" && q.publicationStatus==="published" && q.reviewStatus===matchBank.releaseAuthorization));
  files.set(matchRoute,match);
  files.set(expected,bytes);
}
files.set(catalogRoute,blob("public"+catalogRoute));
const {mkdtemp} = await import("node:fs/promises");
const out = await mkdtemp(join(tmpdir(), "combat-iq-synthetic-preview-"));
const manifest = {fixtureOnly:true, releaseAssets:true, target, revision, files:{}};
for (const [route, data] of files) {
  const path = join(out, route.slice(1));
  await mkdir(path.slice(0, path.lastIndexOf("/")), {recursive:true});
  await writeFile(path, data, {flag:"wx"});
  manifest.files[route] = createHash("sha256").update(await readFile(path)).digest("hex");
}
await writeFile(join(out,"fixture-manifest.json"), JSON.stringify(manifest, null, 2), {flag:"wx"});
console.log(JSON.stringify({fixtureOnly:true, output:out, ...manifest}));
