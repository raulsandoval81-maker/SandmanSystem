import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { verifyStagingBoundary } from "./verify-staging-boundary.mjs";

const project = "sandman-combat-staging";
const names = ["scheduleTesting", "startTesting"];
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
  if (!result.ok) throw Error(new URL(url).pathname + " returned HTTP " + result.status);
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
  const f = await (await get(functions + resource, token)).json();
  if (f.name !== resource || f.state !== "ACTIVE" || f.environment !== "GEN_2" ||
      !f.serviceConfig?.revision || !f.serviceConfig?.serviceAccountEmail?.endsWith("@" + project + ".iam.gserviceaccount.com") ||
      !f.buildConfig?.sourceProvenance?.resolvedStorageSource?.generation) {
    throw Error("Could not establish active staging rollback baseline for " + name);
  }
  const { bucket, object, generation } = f.buildConfig.sourceProvenance.resolvedStorageSource;
  if (!bucket || !object) throw Error("Missing rollback source for " + name);
  functionRevisions[name] = {
    revision: f.serviceConfig.revision, updateTime: f.updateTime,
    runtime: f.buildConfig.runtime, entryPoint: f.buildConfig.entryPoint,
    rollbackSource: { bucket, object, generation },
  };
}
if (JSON.stringify(rollback) !== JSON.stringify(await currentHosting())) {
  throw Error("Staging Hosting changed during inventory; stopped without writes");
}
await writeFile("testing-promotion-staging-baseline.json", JSON.stringify({
  project, approvedSource: process.env.CONFIRM_SHA,
  workflowCommit: process.env.GITHUB_SHA, hosting: rollback, changedWebFiles, functionRevisions,
}, null, 2) + "\n", { flag: "wx" });
console.log("PASS: read-only staging baseline for two existing testing functions and three ceremony files. No deployment.");
