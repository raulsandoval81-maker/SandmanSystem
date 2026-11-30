import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { canonicalParentLinkId, logicalRelationshipCount, postCanonicalDuplicateCandidates } from "../parent-links/parent-link-normalization-core.mjs";

const project = "sandman-combat-staging";
const repo = "raulsandoval81-maker/SandmanSystem";
const expected = {
  GITHUB_REPOSITORY: repo,
  GITHUB_REF: "refs/heads/main",
  GITHUB_WORKFLOW_REF: repo + "/.github/workflows/staging-exact-sha-release.yml@refs/heads/main",
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_RUN_ATTEMPT: "1",
  CONFIRM_PROJECT: project,
};
for (const [key, value] of Object.entries(expected)) assert.equal(process.env[key], value, key);

const token = execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8" }).trim();
const db = `projects/${project}/databases/(default)`;
const firestore = `https://firestore.googleapis.com/v1/${db}/documents/parentAthleteLinks`;
const rules = "https://firebaserules.googleapis.com/v1/";
const cloudFunctions = `https://cloudfunctions.googleapis.com/v2/projects/${project}/locations/-/functions`;
const evidence = { project, status: "STOP_NO_RETRY", phase: "deployed rules" };
const sha = text => createHash("sha256").update(text).digest("hex");

async function get(url) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30000),
    headers: { Authorization: `Bearer ${token}` } });
  evidence.lastHttpStatus = response.status;
  assert(response.ok);
  return response.json();
}

async function pages(url, key) {
  const values = [];
  const seen = new Set();
  let cursor;
  do {
    const next = new URL(url);
    next.searchParams.set("pageSize", "200");
    if (cursor) next.searchParams.set("pageToken", cursor);
    const response = await get(next);
    values.push(...(response[key] ?? []));
    cursor = response.nextPageToken;
    if (cursor) {
      assert(!seen.has(cursor), "Repeated page token");
      seen.add(cursor);
    }
  } while (cursor);
  return values;
}

try {
  const release = await get(rules + `projects/${project}/releases/cloud.firestore`);
  assert(release.rulesetName.startsWith(`projects/${project}/rulesets/`));
  const deployed = await get(rules + release.rulesetName);
  assert.deepEqual(deployed.source.files.map(file => file.name), ["firestore.rules"]);
  const actual = deployed.source.files[0].content;
  writeFileSync("guardian-deployed-staging.rules", actual);
  evidence.rules = { release: release.name, ruleset: release.rulesetName, sha256: sha(actual),
    matches: Object.fromEntries(["firestore.rules", "scripts/staging/p0-containment/firestore.rules"]
      .map(path => [path, sha(readFileSync(path)) === sha(actual)])) };

  evidence.phase = "guardian link inventory";
  const linksUrl = new URL(firestore);
  for (const field of ["parentUid", "athleteUid", "status", "deactivationReason", "source"]) {
    linksUrl.searchParams.append("mask.fieldPaths", field);
  }
  const documents = await pages(linksUrl, "documents");
  const links = documents.map(doc => Object.fromEntries([
    ["id", doc.name.split("/").at(-1)],
    ...Object.entries(doc.fields ?? {}).map(([key, field]) => [key, field.stringValue ?? ""]),
  ]));
  const countBy = (rows, key) => rows.reduce((counts, row) => {
    const label = key(row);
    counts[label] = (counts[label] ?? 0) + 1;
    return counts;
  }, Object.create(null));
  const status = row => ["active", "pending", "revoked", "inactive", "disabled"].includes(row.status)
    ? row.status : "missing-or-other";
  const keyFormat = row => {
    if (!row.parentUid || !row.athleteUid) return "unresolved";
    if (row.id === canonicalParentLinkId(row.parentUid, row.athleteUid)) return "canonical";
    if (row.id === canonicalParentLinkId(row.parentUid.toLowerCase(), row.athleteUid)) return "normalized-parent-uid";
    return "other";
  };
  const pairs = new Map();
  for (const row of links) {
    if (!row.parentUid || !row.athleteUid) continue;
    const key = canonicalParentLinkId(row.parentUid, row.athleteUid);
    pairs.set(key, [...(pairs.get(key) ?? []), row]);
  }
  const duplicates = [...pairs.values()].filter(rows => rows.length > 1);
  evidence.links = { physical: links.length, logical: logicalRelationshipCount(links),
    statuses: countBy(links, status), formats: countBy(links, keyFormat),
    duplicatePairs: duplicates.length, activeNoncanonicalDuplicateCandidates: postCanonicalDuplicateCandidates(links).length,
    duplicateStatusPatterns: countBy(duplicates, rows => [...new Set(rows.map(status))].sort().join("+")),
    missingAthleteCleanup: links.filter(row => row.deactivationReason === "missing_athlete_repair_artifact").length,
    inactiveWithoutKnownReason: links.filter(row => status(row) === "inactive" && !row.deactivationReason).length };

  evidence.phase = "deployed Functions inventory";
  const exports = readFileSync("functions/src/index.ts", "utf8");
  const functions = await pages(cloudFunctions, "functions");
  const targets = ["getMyAthlete", "getAthleteProfileFeed", "getAthleteSkillsSummary", "spartanSessionCall",
    "getAthleteScheduleScope", "listMyCompetitionEvents", "getParentInbox", "createParentSignal",
    "sendParentSignalToAthleteParents", "linkParentToAthlete"];
  evidence.functions = { total: functions.length, targets: Object.fromEntries(targets.map(name => {
    const deployed = functions.filter(fn => fn.name.endsWith("/" + name));
    return [name, { mentionedInRepositoryEntrypoint: new RegExp(`\\b${name}\\b`).test(exports),
      deployed: deployed.map(fn => ({ name: fn.name, state: fn.state, entryPoint: fn.buildConfig?.entryPoint,
        sourceShaLabel: fn.labels?.["sandman-source-sha"] ?? null,
        revision: fn.serviceConfig?.revision ?? null })) }];
  })) };
  evidence.status = "READ_ONLY_COMPLETE";
} catch (error) {
  evidence.errorType = error?.name === "AssertionError" ? "AssertionError" : "ExecutionError";
  process.exitCode = 1;
} finally {
  writeFileSync("guardian-staging-audit.json", JSON.stringify(evidence, null, 2) + "\n");
  console.log(JSON.stringify({ project, status: evidence.status, phase: evidence.phase, lastHttpStatus: evidence.lastHttpStatus }));
}
