import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { verifyStagingBoundary } from "./verify-staging-boundary.mjs";

const project = "sandman-combat-staging";
const targets = new Set(["scheduleTesting", "startTesting"]);
const names = [...targets, "finalizeTestingSession", "retestAthlete", "promoteTierAction"];
const paths = [
  "/coaches/ceremonies/index.html",
  "/coaches/ceremonies/history.html",
  "/coaches/ceremonies/ceremony-planning-state.js",
];
const hosting = "https://firebasehosting.googleapis.com/v1beta1/";
const functions = "https://cloudfunctions.googleapis.com/v2/";
const publicOrigin = "https://sandman-combat-staging.web.app";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

async function get(url, token) {
  const result = await fetch(url, {
    method: "GET", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  if (!result.ok) throw Object.assign(Error(new URL(url).pathname + " returned HTTP " + result.status), {status: result.status});
  return result;
}
const { projectId } = await verifyStagingBoundary();
if (projectId !== project || process.env.GITHUB_RUN_ATTEMPT !== "1" ||
    process.env.GITHUB_WORKFLOW_REF !==
      "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main") {
  throw Error("Wrong staging workflow");
}
const token = process.env.STAGING_ACCESS_TOKEN?.trim();
if (!token || /\s/.test(token)) throw Error("Missing staging access token");
const marker = await (await get(publicOrigin + "/staging-environment.json")).json();
if (marker.projectId !== project || marker.environment !== "staging" || marker.syntheticDataOnly !== true) {
  throw Error("Staging marker mismatch");
}
const releaseUrl = hosting + "sites/" + project + "/releases?pageSize=1";
async function currentHosting() {
  const { releases } = await (await get(releaseUrl, token)).json();
  const current = releases?.[0];
  if (!new RegExp("^sites/" + project + "/releases/[a-zA-Z0-9_-]+$").test(current?.name) ||
      !new RegExp("^sites/" + project + "/versions/[a-zA-Z0-9_-]+$").test(current?.version?.name)) {
    throw Error("Unexpected staging Hosting baseline");
  }
  return { release: current.name, version: current.version.name };
}
const rollback = await currentHosting();
const changedWebFiles = {};
for (const path of paths) {
  const publicPath = path.replace(/index\.html$/, "");
  let before = null;
  try {
    before = sha(Buffer.from(await (await get(publicOrigin + publicPath + "?testing-preflight=" +
      encodeURIComponent(process.env.GITHUB_RUN_ID))).arrayBuffer()));
  } catch (error) {
    if (path.endsWith(".js") && error.message.endsWith("HTTP 404")) before = null;
    else throw error;
  }
  changedWebFiles[path] = { before, proposed: sha(await readFile("public" + path)) };
}
const functionRevisions = {};
for (const name of names) {
  const resource = "projects/" + project + "/locations/us-central1/functions/" + name;
  const found = [];
  for (const [api, type] of [[functions, "GEN_2"], ["https://cloudfunctions.googleapis.com/v1/", "GEN_1"]]) {
    try {
      const f = await (await get(api + resource, token)).json();
      if (f.name !== resource) throw Error("Unexpected cloud function resource");
      found.push({type, f});
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }
  const item = found.find(x => x.f.environment === "GEN_2" || x.type === "GEN_2") ?? found[0];
  if (!item) {
    functionRevisions[name] = { state: "absent-in-us-central1", target: targets.has(name) };
    continue;
  }
  const { f, type } = item;
  const gen2 = f.environment === "GEN_2" || type === "GEN_2";
  const provenance = f.buildConfig?.sourceProvenance?.resolvedStorageSource;
  const archive = f.sourceArchiveUrl;
  const rollbackSource = provenance?.bucket && provenance?.object && provenance?.generation
    ? {bucket: provenance.bucket, object: provenance.object, generation: provenance.generation}
    : (typeof archive === "string" && archive.startsWith("gs://") ? {archive} : null);
  functionRevisions[name] = {
    target: targets.has(name), generation: gen2 ? 2 : 1,
    state: f.state ?? f.status, revision: f.serviceConfig?.revision ?? f.versionId,
    updateTime: f.updateTime, runtime: f.buildConfig?.runtime ?? f.runtime,
    entryPoint: f.buildConfig?.entryPoint ?? f.entryPoint, rollbackSource,
  };
}
if (JSON.stringify(rollback) !== JSON.stringify(await currentHosting())) {
  throw Error("Staging Hosting changed during inventory; stopped without writes");
}
await writeFile("testing-promotion-staging-baseline.json", JSON.stringify({
  project, approvedSource: process.env.CONFIRM_SHA,
  workflowCommit: process.env.GITHUB_SHA, hosting: rollback, changedWebFiles, functionRevisions,
}, null, 2) + "\n", { flag: "wx" });
for (const [name, item] of Object.entries(functionRevisions)) console.log(name + ": " + item.state + (item.generation ? " (Gen " + item.generation + ")" : ""));
console.log("PASS: read-only inventory. No deployment. An absent function requires an explicit create-only staging plan.");
