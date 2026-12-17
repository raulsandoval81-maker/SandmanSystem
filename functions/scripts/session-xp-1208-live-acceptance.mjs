import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { guardCleanup, interruptedRuns, runInterruptedCleanup } from "./session-xp-1208-cleanup-plan.mjs";
import { assertQuietWindow, runSchedulerWindow, windowConfirmation, windowPermissions }
  from "./session-xp-1208-scheduler-window.mjs";

const project = "sandman-combat-staging";
const repo = "raulsandoval81-maker/SandmanSystem";
const owner = "raulsandoval81@gmail.com";
const ownerConfirmation = "SESSION_XP_1208_OWNER_SYNTHETIC_ONLY";
const installRun = "49902946767";
const installArtifact = "17048546075";
const installWorkflow = 393367802;
const installHead = "4e6402e92b3cbff71b944651e58a5b9b72b99d9b";
const installDigest = "fe3fab3e6cfc1f74a5c2961d70aa1fd8826b84630d5fd256233a177c15245bda";
const testedCandidate = "5b7dee5b97ef7b6893bc631938bcec95a83dfa37";
const number = "991554514268";
const region = "us-central1";
const projectPath = "projects/" + project + "/locations/" + region;
const jobId = "firebase-schedule-stagingSessionAutoAwards-us-central1";
const jobName = projectPath + "/jobs/" + jobId;
const jobUrl = "https://cloudscheduler.googleapis.com/v1/" + jobName;
const service = "stagingsessionautoawards";
const scheduler = number + "-compute@developer.gserviceaccount.com";
const origin = "https://" + project + ".web.app";
const functions = "https://" + region + "-" + project + ".cloudfunctions.net/";
const confirmation = "SESSION_XP_1208_SYNTHETIC_ONLY";
const workflows = "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main";
const lanes = ["spartan", "iron", "honor"];
const cases = ["early", "due", "hold", "race"];
const hour = 3600000;
const honor = "HON-001";
const reflection = "Synthetic staging test: I helped a teammate.";

export function guard(env) {
  assert.equal(env.GITHUB_REPOSITORY, "raulsandoval81-maker/SandmanSystem");
  assert.equal(env.GITHUB_WORKFLOW_REF, workflows);
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.GITHUB_RUN_ATTEMPT, "1");
  assert.match(env.GITHUB_RUN_ID ?? "", /^\d{6,20}$/);
  assert.equal(env.TEST_CONFIRMATION, confirmation);
  guardProject(env);
}

function guardProject(env) {
  assert.equal(env.TEST_PROJECT, project);
  for (const key of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) assert(!env[key], "No emulator allowed in live run");
  for (const key of ["GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT", "CLOUDSDK_CORE_PROJECT"]) {
    if (env[key]) assert.equal(env[key], project);
  }
}

export function guardOwner(env) {
  guardProject(env);
  assert.equal(env.TEST_CONFIRMATION, ownerConfirmation);
  assert.match(env.XP1208_OWNER_REVIEWED_SHA ?? "", /^[a-f0-9]{40}$/, "Use the reviewed full merge SHA");
  for (const key of Object.keys(env)) {
    assert(!env[key] || (!key.startsWith("GITHUB_") && !key.startsWith("ACTIONS_") &&
      !key.startsWith("CLOUDSDK_AUTH_") && ![
        "CI", "GH_TOKEN", "GH_ENTERPRISE_TOKEN", "GH_HOST", "GOOGLE_APPLICATION_CREDENTIALS",
        "CLOUDSDK_CORE_ACCOUNT", "GOOGLE_CLOUD_UNIVERSE_DOMAIN", "GCE_METADATA_HOST",
      ].includes(key)), "Owner mode needs the existing local sign-ins without credential overrides");
  }
}

export function checkOwnerInstall(run, zipBytes, names, journal) {
  assert.equal(String(run.id), installRun);
  assert.equal(run.workflow_id, installWorkflow);
  assert.equal(run.head_sha, installHead);
  assert.equal(run.head_branch, "main");
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.run_attempt, 1);
  assert.equal(run.conclusion, "success");
  assert.equal(createHash("sha256").update(zipBytes).digest("hex"), installDigest);
  assert.equal(names.trim(), "xp1208-install.jsonl");
  const last = journal.trim().split("\n").map(line => JSON.parse(line)).at(-1);
  assert.equal(last.stage, "PASS_STAGING_INSTALL_PILOT_DISABLED");
  assert.equal(last.project, project);
  assert.equal(last.candidate, testedCandidate);
  assert.equal(last.signedInAcceptancePending, true);
}

function command(bin, args, options = {}) {
  // Avoid forwarding subprocess stderr or command output to a receipt.
  return execFileSync(bin, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 30000, ...options });
}

function ownerCheckoutAndEvidence() {
  const cwd = fileURLToPath(new URL("../../", import.meta.url));
  const git = (...args) => command("git", args, { cwd, encoding: "utf8" }).trim();
  const github = (endpoint, encoding = "utf8") =>
    command("gh", ["api", "--hostname", "github.com", endpoint], { cwd, encoding });
  assert.equal(git("remote", "get-url", "origin"), "https://github.com/" + repo + ".git");
  assert.equal(git("status", "--porcelain", "--untracked-files=all"), "");
  const head = git("rev-parse", "HEAD");
  assert.equal(head, process.env.XP1208_OWNER_REVIEWED_SHA, "Checkout does not match the reviewed SHA");
  assert.equal(JSON.parse(github("repos/" + repo + "/commits/main")).sha, head, "Checkout is not current main");
  const run = JSON.parse(github("repos/" + repo + "/actions/runs/" + installRun));
  const zipBytes = github("repos/" + repo + "/actions/artifacts/" + installArtifact + "/zip", "buffer");
  // Verify bytes before passing the archive to unzip.
  assert.equal(createHash("sha256").update(zipBytes).digest("hex"), installDigest);
  const scratch = mkdtempSync(join(tmpdir(), "xp1208-owner-evidence-"));
  try {
    const archive = join(scratch, "install.zip");
    writeFileSync(archive, zipBytes, { mode: 0o600, flag: "wx" });
    const names = command("unzip", ["-Z1", archive], { encoding: "utf8" });
    assert.equal(names.trim(), "xp1208-install.jsonl");
    const journal = command("unzip", ["-p", archive, "xp1208-install.jsonl"], { encoding: "utf8" });
    checkOwnerInstall(run, zipBytes, names, journal);
  } finally {
    rmSync(scratch, { recursive: true });
  }
  return head;
}

async function ownerAccessToken() {
  const gcloud = (...args) => command("gcloud", args, { encoding: "utf8" }).trim();
  assert.equal(gcloud("auth", "list", "--filter=status:ACTIVE", "--format=value(account)"), owner);
  const token = gcloud("auth", "print-access-token", "--account=" + owner);
  assert(token && !/\s/.test(token), "No owner access token");
  const response = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: "Bearer " + token },
    redirect: "error", signal: AbortSignal.timeout(18000),
  });
  assert(response.ok, "Could not verify the staging owner's access token");
  assert.equal((await response.json()).email, owner);
  return token;
}

export function checkJob(job, uri, state = "PAUSED") {
  assert.equal(new URL(uri).hostname, "stagingsessionautoawards-kvzwhz57qq-uc.a.run.app");
  assert.equal(uri, "https://stagingsessionautoawards-kvzwhz57qq-uc.a.run.app");
  assert.equal(job.name, jobName);
  assert(["PAUSED", "ENABLED"].includes(state));
  assert.equal(job.state, state);
  assert.equal(job.schedule, "0 */4 * * *");
  assert.equal(job.timeZone, "Etc/UTC");
  assert.equal(job.httpTarget?.httpMethod, "POST");
  assert([uri, uri + "/"].includes(job.httpTarget?.uri), "Unexpected job URI");
  assert.deepEqual(job.httpTarget?.oidcToken, { audience: uri, serviceAccountEmail: scheduler });
}

function expectedAward(scenario, lane) {
  assert(["early", "due", "hold", "race", "immediate"].includes(scenario) && lanes.includes(lane));
  return {
    count: ["early", "hold"].includes(scenario) ? 0 : 1,
    modes: scenario === "due" ? ["automatic"] : scenario === "immediate" ? ["coach"] :
      scenario === "race" ? ["automatic", "coach"] : [],
    xpByMode: { automatic: lane === "iron" ? 10 : 5, coach: lane === "spartan" ? 5 : 10 },
  };
}

export function awardDiagnostic(scenario, lane, rows, honorReflectionPreserved = null) {
  const expected = expectedAward(scenario, lane);
  const awards = rows.slice(0, 3).map(row => ({
    mode: ["automatic", "coach"].includes(row?.sessionAwardMode) ? row.sessionAwardMode : "unknown",
    xp: typeof row?.result?.delta === "number" && Number.isFinite(row.result.delta) ? row.result.delta : null,
  }));
  const observed = { count: rows.length, awards, ...(lane === "honor" ? { honorReflectionPreserved } : {}) };
  let issue = null;
  if (expected.count === 0 && observed.count > 0) issue = "unexpected_award";
  else if (observed.count < expected.count) issue = "missing_award";
  else if (observed.count > expected.count) issue = "duplicate_awards";
  else if (expected.count && !expected.modes.includes(awards[0].mode)) issue = "wrong_award_mode";
  else if (expected.count && awards[0].xp !== expected.xpByMode[awards[0].mode]) issue = "wrong_xp_amount";
  else if (lane === "honor" && honorReflectionPreserved === false) issue = "honor_reflection_changed";
  return { lane, scenario, expected, observed, issue };
}

export function checkAward(scenario, lane, rows) {
  assert.equal(awardDiagnostic(scenario, lane, rows).issue, null);
}

// Keep the report bounded and independent of Firestore document paths or data.
export async function collectAwardDiagnostics(casesToCheck, readCase, persist) {
  assert(casesToCheck.length <= 12);
  const evidence = [];
  for (const item of casesToCheck) {
    const { scenario, lane } = item;
    const expected = expectedAward(scenario, lane);
    let itemEvidence;
    try {
      const { rows, reflectionPreserved } = await readCase(item);
      assert(lane !== "honor" || typeof reflectionPreserved === "boolean");
      itemEvidence = awardDiagnostic(scenario, lane, rows, reflectionPreserved);
    } catch {
      itemEvidence = { lane, scenario, expected, observed: null, issue: "could_not_read_case" };
    }
    evidence.push(itemEvidence);
    persist(evidence.slice());
  }
  return evidence;
}

export function checkWindowAuthorization(env, receipt) {
  assert.equal(env.XP1208_SCHEDULER_WINDOW_CONFIRMATION, windowConfirmation);
  assert.equal(receipt.project, project);
  assert.equal(receipt.status, "PASS_STAGING_CLEANUP_VERIFIED");
  assert.equal(receipt.digest, "ed0765c2345db1ad4b02df9357f9bba05375a9b4ceb48be14be7fae31950607a");
  assert.deepEqual(receipt.reconciles, interruptedRuns);
  assert.equal(receipt.documents?.length, 96);
  assert.equal(receipt.authUsers?.length, 0);
}

async function main() {
  const reconcileApply = process.argv[2] === "--staging-owner-cleanup-apply";
  const reconcile = reconcileApply || process.argv[2] === "--staging-owner-cleanup-preview";
  const schedulerWindow = process.argv[2] === "--staging-owner-scheduler-window";
  const ownerMode = reconcile || schedulerWindow;
  const cleanupOnly = process.argv[2] === "--pilot-off";
  assert(process.argv.length === (ownerMode || cleanupOnly ? 3 : 2));
  assert(ownerMode || cleanupOnly, "Live acceptance requires the separately approved staging owner window");
  const out = process.env.XP1208_ACCEPTANCE_RECEIPT;
  assert(out);
  const run = ownerMode ? String(Date.now()) + String(randomInt(100000, 1000000)) : process.env.GITHUB_RUN_ID;
  let checkout;
  if (ownerMode) {
    guardOwner(process.env);
    if (reconcile) guardCleanup(process.env, reconcileApply);
    if (schedulerWindow) {
      checkWindowAuthorization(process.env, JSON.parse(readFileSync("/tmp/xp1208-refresh.js6bjo/apply.json", "utf8")));
      assertQuietWindow(Date.now());
    }
    // Refuse any previous receipt before fetching credentials or touching staging.
    writeFileSync(out, JSON.stringify({ project, run, status: "STOP_NO_RETRY", phase: "owner checkout and install evidence" }) + "\n",
      { flag: "wx", mode: 0o600 });
    checkout = ownerCheckoutAndEvidence();
  } else guard(process.env);

  const { initializeApp, deleteApp } = await import("firebase-admin/app");
  const { getAuth } = await import("firebase-admin/auth");
  const { Firestore, Timestamp } = await import("@google-cloud/firestore");
  const { GoogleAuth, OAuth2Client } = await import("google-auth-library");
  const scope = "https://www.googleapis.com/auth/cloud-platform";
  const token = ownerMode ? await ownerAccessToken() :
    await new GoogleAuth({ projectId: project, scopes: [scope] }).getAccessToken();
  assert(token, "No staging access token");
  // Use the same verified owner token for Firestore, Auth and direct API calls.
  // Do not fall back to Cloud Shell metadata or application-default credentials.
  let ownerFirestoreSettings = {};
  if (ownerMode) {
    const client = new OAuth2Client();
    client.setCredentials({ access_token: token });
    ownerFirestoreSettings = { preferRest: true, auth: new GoogleAuth({ authClient: client, projectId: project, scopes: [scope] }) };
  }
  const prefix = "staging-xp1208-" + run + "-";
  const coach = prefix + "coach";
  const ids = lanes.flatMap(lane => cases.map(scenario => ({ lane, scenario, uid: prefix + lane + "-" + scenario })));
  const app = initializeApp({ projectId: project, credential: {
    getAccessToken: async () => ({ access_token: token, expires_in: 900 }),
  } }, "xp1208-acceptance");
  const db = new Firestore({ projectId: project, ...ownerFirestoreSettings });
  const auth = getAuth(app);
  const pilot = db.doc("sessionAutoAwardSettings/staging");
  async function checkSharedIdle() {
    const [shared, backup] = await db.getAll(db.doc("spartanDeliverySettings/system"), db.doc("spartanDeliverySettings/honor1129StageTestBackup"));
    assert(shared.get("enabled") !== true && !shared.get("honor1129TestRun") && !backup.exists,
      "The existing shared staging scheduler must remain off");
  }
  const phase = { project, run, checks: [], status: "STOP_NO_RETRY",
    ...(ownerMode ? { mode: reconcile ? "staging-owner-cleanup" : "staging-owner", checkout, installRun, installArtifact } : {}) };
  const save = () => writeFileSync(out, JSON.stringify(phase, null, 2) + "\n");
  const mark = name => { phase.checks.push(name); save(); console.log(name); };
  if (!cleanupOnly) save();

  async function call(url, { token: credential = token, body, action = "GET" } = {}) {
    const response = await fetch(url, {
      method: action, redirect: "error", signal: AbortSignal.timeout(18000),
      headers: { "Content-Type": "application/json", ...(credential ? { Authorization: "Bearer " + credential } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert(response.ok, "HTTP " + response.status + " from " + new URL(url).hostname);
    return response.json();
  }

  const schedulerJob = () => call(jobUrl);
  const readTimer = () => call("https://cloudfunctions.googleapis.com/v2/" + projectPath + "/functions/stagingSessionAutoAwards");
  const readInvokers = () => call("https://run.googleapis.com/v2/" + projectPath + "/services/" + service + ":getIamPolicy?options.requestedPolicyVersion=3");
  const checkInvite = policy => assert.deepEqual((policy.bindings ?? []).filter(b => b.role === "roles/run.invoker"),
    [{ role: "roles/run.invoker", members: ["serviceAccount:" + scheduler] }]);
  const getPermissions = (permissions) => call("https://cloudresourcemanager.googleapis.com/v1/projects/" + project + ":testIamPermissions",
    { action: "POST", body: { permissions } });

  let runUnreconciled = false;
  async function schedulerAction(action) {
    assert(["resume", "run", "pause"].includes(action));
    if (action === "run") runUnreconciled = true;
    const response = await fetch(jobUrl + ":" + action, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(18000),
      headers: { Authorization: "Bearer " + token },
    });
    if (!response.ok) {
      const status = (await response.json().catch(() => null))?.error?.status;
      phase.schedulerFailure = { action, http: response.status,
        rpc: typeof status === "string" && /^[A-Z_]{1,45}$/.test(status) ? status : "UNKNOWN" };
      save();
      assert.fail("Staging scheduler operation rejected; see sanitized receipt");
    }
    return response.json();
  }
  function withSchedulerWindow(name, execute) {
    phase.phase = name;
    return runSchedulerWindow({
      readJob: schedulerJob, checkJob: (job, state) => {
        checkJob(job, timerUri, state);
        assert.equal(job.retryConfig?.retryCount ?? 0, 0, "Manual dispatch must not use retry attempts");
      },
      resume: () => schedulerAction("resume"), pause: () => schedulerAction("pause"), execute,
      saveCheckpoint: checkpoint => { phase.schedulerWindow = checkpoint; save(); console.log(checkpoint); },
    });
  }
  async function finishedSince(start) {
    const filter = [
      'resource.type="cloud_scheduler_job"',
      'resource.labels.job_id="' + jobId + '"',
      'resource.labels.location="' + region + '"',
      'jsonPayload."@type"="type.googleapis.com/google.cloud.scheduler.logging.AttemptFinished"',
      'timestamp >= "' + new Date(start).toISOString() + '"',
    ].join(" AND ");
    const deadline = Date.now() + 200000;
    while (Date.now() < deadline) {
      const found = await call("https://logging.googleapis.com/v2/entries:list", {
        action: "POST", body: { resourceNames: ["projects/" + project], filter, orderBy: "timestamp desc", pageSize: 10 },
      });
      const row = found.entries?.[0];
      if (row) {
        const rpc = row.jsonPayload?.status;
        const http = Number(row.httpRequest?.status ?? 200);
        assert((rpc === undefined || rpc === "" || rpc === "OK" || rpc === 0) &&
          http >= 200 && http < 300 && !["ERROR", "CRITICAL", "ALERT", "EMERGENCY"].includes(row.severity),
          "Scheduler attempt finished unsuccessfully");
        runUnreconciled = false;
        return row.timestamp;
      }
      await sleep(4000);
    }
    assert.fail("Scheduler attempt not reconciled; no retry");
  }

  const uidQuery = (collection, uid) => db.collection(collection).where("uid", "==", uid);
  const matches = (doc, uid) => doc.exists && doc.get("uid") === uid;
  const laneRef = uid => db.doc("laneSubmissions/" + uid);
  let fixtureAttempted = false, grantAttempted = false, authCreated = false, pilotAttempted = false;
  let timerUri;
  const owned = data => data?.synthetic === true && data?.xp1208AcceptanceRun === run;
  // Never delete a previous pilot or another run's records.
  async function disableOwnedPilot() {
    await db.runTransaction(async tx => {
      const s = await tx.get(pilot);
      if (!s.exists) return;
      assert(owned(s.data()) && s.get("enabled") === true);
      assert.deepEqual(s.get("syntheticAthleteIds"), ids.map(x => x.uid));
      tx.delete(pilot);
    });
    assert(!(await pilot.get()).exists, "Pilot teardown not verified");
  }

  async function removeFixtures() {
    const prefixCheck = uid => assert(uid.startsWith(prefix));
    for (const {uid} of ids) {
      prefixCheck(uid);
      const athlete = db.doc("athletes/" + uid), lane = laneRef(uid);
      const [a, l] = await db.getAll(athlete, lane);
      assert(!a.exists || owned(a.data()));
      assert(!l.exists || owned(l.data()));
      const batch = db.batch();
      const months = new Set();
      for (const coll of ["xpAwardReceipts", "xpLogs", "xp_logs", "xp_monthly"]) {
        for (const doc of (await uidQuery(coll, uid).get()).docs) {
          assert(matches(doc, uid));
          const month = doc.get("result.monthKey") ?? doc.get("monthKey") ?? doc.get("month");
          if (month) {
            assert.match(month, /^\d{4}-\d{2}$/);
            months.add(month);
          }
          batch.delete(doc.ref);
        }
      }
      for (const scope of ["months", "lifetime"]) {
        for (const key of scope === "months" ? months : ["summary"]) {
          const entries = db.collection("leaderboards/foundry4/" + scope + "/" + key + "/entries");
          for (const entry of (await entries.where("uid", "==", uid).get()).docs) {
            assert(matches(entry, uid));
            batch.delete(entry.ref);
          }
        }
      }
      for (const doc of (await lane.collection("spartanSessions").get()).docs) {
        assert(owned(doc.data()) || (a.exists && ["1", "progress"].includes(doc.id)));
        batch.delete(doc.ref);
      }
      if (l.exists) batch.delete(lane);
      if (a.exists) batch.delete(athlete);
      await batch.commit();
      assert((await db.getAll(athlete, lane)).every(s => !s.exists));
      assert((await lane.collection("spartanSessions").get()).empty);
      for (const coll of ["xpAwardReceipts", "xpLogs", "xp_logs", "xp_monthly"]) {
        assert((await uidQuery(coll, uid).get()).empty);
      }
      for (const [scope, key] of [["lifetime", "summary"], ...[...months].map(m => ["months", m])]) {
        assert((await db.collection("leaderboards/foundry4/" + scope + "/" + key + "/entries").where("uid", "==", uid).get()).empty);
      }
    }
    const staff = db.doc("staff/" + coach);
    await db.runTransaction(async tx => {
      const row = await tx.get(staff);
      if (row.exists) { assert(owned(row.data())); tx.delete(staff); }
    });
    assert(!(await staff.get()).exists);
  }

  if (reconcile) {
    phase.reconciles = interruptedRuns;
    phase.phase = "verify cleanup boundary";
    save();
    try {
      const marker = await call(origin + "/staging-environment.json", { token: null });
      assert(marker.projectId === project && marker.syntheticDataOnly === true);
      const required = ["cloudscheduler.jobs.get", "cloudfunctions.functions.get",
        "run.services.getIamPolicy", "datastore.entities.get", "datastore.entities.list", "firebaseauth.users.get"];
      if (reconcileApply) required.push("firebaseauth.users.delete", "datastore.entities.delete");
      const { permissions = [] } = await getPermissions(required);
      assert(required.every(key => permissions.includes(key)), "Existing staged cleanup permissions missing");
      async function verifyIdle() {
        const [timer, job, policy, settings] = await Promise.all([readTimer(), schedulerJob(), readInvokers(), pilot.get()]);
        assert.equal(timer.serviceConfig.revision, "stagingsessionautoawards-00001-vex");
        assert.equal(timer.buildConfig.sourceProvenance.resolvedStorageSource.generation, "1797394990535584");
        checkJob(job, timer.serviceConfig.uri);
        checkInvite(policy);
        assert(!settings.exists, "Cleanup requires an absent pilot");
        await checkSharedIdle();
      }
      phase.phase = reconcileApply ? "verify approved inventory and remove only owned records" : "read-only inventory";
      save();
      await runInterruptedCleanup({ db, auth, checkout, verifyIdle, receipt: phase, save,
        approvedDigest: reconcileApply ? process.env.XP1208_CLEANUP_APPROVED_SHA256 : null });
      console.log(phase.status);
    } finally {
      await db.terminate();
      await deleteApp(app);
    }
    return;
  }

  if (cleanupOnly) {
    try {
      await disableOwnedPilot();
      console.log("Verified the staging acceptance allowlist is absent");
    } finally {
      await db.terminate();
      await deleteApp(app);
    }
    return;
  }

  try {
    phase.phase = "staging boundary and existing permissions"; save();
    const marker = await call(origin + "/staging-environment.json", { token: null });
    assert(marker.projectId === project && marker.syntheticDataOnly === true);
    const required = ["cloudscheduler.jobs.get", "cloudscheduler.jobs.run", "cloudfunctions.functions.get",
      ...windowPermissions, "run.services.getIamPolicy", "logging.logEntries.list", "datastore.entities.get", "datastore.entities.list",
      "datastore.entities.create", "datastore.entities.update", "datastore.entities.delete",
      "firebaseauth.users.get", "firebaseauth.users.create", "firebaseauth.users.update", "firebaseauth.users.delete"];
    const {permissions=[]} = await getPermissions(required);
    const missing = required.filter(k => !permissions.includes(k));
    if (missing.length) { phase.missingExistingPermissions = missing; save(); assert.fail("Staging identity is missing test permissions; no live writes"); }
    const [timer, job, policy, preexisting] = await Promise.all([readTimer(), schedulerJob(), readInvokers(), pilot.get()]);
    assert.equal(timer.serviceConfig.revision, "stagingsessionautoawards-00001-vex");
    assert.equal(timer.buildConfig.sourceProvenance.resolvedStorageSource.generation, "1797394990535584");
    timerUri = timer.serviceConfig.uri;
    checkJob(job, timerUri);
    assert.equal(job.retryConfig?.retryCount ?? 0, 0, "Manual dispatch must not use retry attempts");
    assertQuietWindow(Date.now());
    checkInvite(policy);
    assert(!preexisting.exists, "Pilot must start disabled");
    await checkSharedIdle();
    // Prove log access before creating fixtures.
    await call("https://logging.googleapis.com/v2/entries:list", { action:"POST", body:{
      resourceNames:["projects/"+project], filter:'resource.type="cloud_scheduler_job"', pageSize:1
    }});
    mark("PASS_STAGING_BOUNDARY_PAUSED_PILOT_ABSENT");

    const password = randomBytes(32).toString("base64url") + "Aa1!";
    const email = coach + "@example.invalid";
    await assert.rejects(auth.getUser(coach), { code: "auth/user-not-found" });
    await assert.rejects(auth.getUserByEmail(email), { code: "auth/user-not-found" });
    phase.phase = "synthetic coach sign-in"; save();
    grantAttempted = true;
    await auth.createUser({ uid: coach, email, password, emailVerified: true });
    authCreated = true;
    await auth.setCustomUserClaims(coach, { synthetic:true, environment:"staging", xp1208AcceptanceRun:run });
    const key = process.env.XP1208_STAGING_WEB_KEY ?? "";
    assert.match(key, /^AIza[A-Za-z0-9_-]{30,50}$/);
    const creds = await call("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + key, {
      token: null, action: "POST", body: { email, password, returnSecureToken: true },
    });
    const decoded = await auth.verifyIdToken(creds.idToken);
    assert(decoded.uid === coach && decoded.aud === project && owned(decoded));

    phase.phase = "create isolated staging fixtures"; save();
    const fix = { synthetic: true, xp1208AcceptanceRun: run };
    const now = Date.now();
    const iron = new Date(now).toISOString().slice(0,10) + "_1100";
    const cutoff = now - 20 * hour;
    const batch = db.batch();
    batch.create(db.doc("staff/" + coach), { ...fix, role:"coach", status:"active", locationIds:["santa-ynez-valley"] });
    for (const {uid,lane,scenario} of ids) {
      const submittedAt = Timestamp.fromMillis(cutoff + (scenario === "early" ? 1800000 : -60000));
      const ref = laneRef(uid), held = scenario === "hold";
      batch.create(db.doc("athletes/" + uid), { ...fix, authUid:uid, publicName:"Synthetic XP acceptance", locationId:"santa-ynez-valley",
        coachUid:coach, coachIds:[coach], journey:"PATH2LEGEND", tier:"T2", progressionTier:"T2",
        stripeCount:2, activeRankXp:80, xp:80, parentUid:null, rosterStatus:"current" });
      if (lane === "spartan") {
        batch.create(ref, fix);
        batch.create(ref.collection("spartanSessions").doc("1"), { ...fix, status:held?"needs_revision":"submitted",
          track:"f4", sessionN:1, revision:1, evidence:"Synthetic staging workout.", submittedBy:uid, submittedAt });
      } else if (lane === "honor") {
        batch.create(ref,{...fix,[honor]:{status:held?"needs_revision":"pending",lane:"honor",athleteUid:uid,
          body:reflection,submittedAt,submissionRevision:1}});
      } else {
        const entry={status:held?"needs_revision":"pending",lane:"strength",kind:"iron",phase:"inseason",day:1,
          completedPrescribedWork:true,setsCompleted:3,repsCompleted:15,topSetReps:5,topSetWeight:50,
          topMovement:"Squat",note:"Synthetic staging workout.",submittedAt};
        batch.create(ref,{...fix,strength_iron_logs:{[iron]:entry},strength_iron_latest:entry});
      }
    }
    fixtureAttempted = true;
    await batch.commit();

    const checkReceipts = async (checkpoint, afterImmediate = false) => {
      phase.phase = "read synthetic XP cases: " + checkpoint;
      phase.awardDiagnostics ??= {};
      save();
      const toCheck = ids.map(x => ({ ...x, scenario: afterImmediate && x.scenario === "early" ? "immediate" : x.scenario }));
      const evidence = await collectAwardDiagnostics(toCheck, async ({uid, lane}) => {
        const docs = (await uidQuery("xpAwardReceipts", uid).get()).docs;
        const reflectionPreserved = lane === "honor" ?
          (await laneRef(uid).get()).get(honor + ".body") === reflection : null;
        return { rows: docs.map(d => d.data()), reflectionPreserved };
      }, report => {
        phase.awardDiagnostics[checkpoint] = report;
        save(); // Persist each result before teardown can remove its fixtures.
      });
      const issues = evidence.filter(x => x.issue !== null);
      for (const result of issues) console.error("XP1208 synthetic case:", result.lane, result.scenario, result.issue);
      assert.equal(issues.length, 0, "See synthetic per-case diagnostics");
    };
    for (const {uid} of ids) assert((await uidQuery("xpAwardReceipts",uid).get()).empty);
    checkJob(await schedulerJob(),timerUri);
    checkInvite(await readInvokers());
    await checkSharedIdle();
    pilotAttempted = true;
    await pilot.create({ ...fix, enabled:true, enabledSince:Timestamp.fromMillis(cutoff-60001),
      syntheticAthleteIds:ids.map(x => x.uid) });
    const approval = ({uid,lane}) => {
      if (lane === "spartan") return call(functions+"spartanSessionCall", { token:creds.idToken,action:"POST",
        body:{ data:{ action:"approve",athleteId:uid,sessionN:1,revision:1 } } });
      const source=lane==="iron"?"lane-review":"honor_lane_review";
      return call(functions+"xpHttp", { token:creds.idToken,action:"POST",
        body:{ uid,kind:lane==="iron"?"STRENGTH":"HONOR",amount:10,
          meta:{source,key:lane==="iron"?"iron-log-"+iron:honor} } });
    };
    const first = await withSchedulerWindow("one enabled dispatch with concurrent coach approvals", async () => {
      const start = Date.now();
      const attempts = await Promise.allSettled([schedulerAction("run"), ...ids.filter(x => x.scenario === "race").map(approval)]);
      assert.equal(attempts[0].status, "fulfilled", "Scheduler dispatch uncertain");
      return { attempts, last: await finishedSince(start) };
    });
    const { attempts } = first;
    // The scheduler and coach requests were sent concurrently. Verify one
    // durable receipt after both handlers settle; ordering need not be fixed.
    phase.coachResponses = attempts.slice(1).map((x,i) => ({lane:lanes[i],accepted:x.status==="fulfilled"}));
    save();
    await checkReceipts("after_first_scheduler_dispatch");
    mark("PASS_BEFORE_CUTOFF_REVISION_HOLD_AND_CONCURRENT_APPROVAL_ONE_RECEIPT");
    // The early fixtures also prove authenticated coach approval still awards
    // immediately. A rejected race by itself cannot count as a working Coach path.
    const immediate = await Promise.allSettled(ids.filter(x => x.scenario === "early").map(approval));
    phase.immediateCoachResponses = immediate.map((x,i) => ({lane:lanes[i],accepted:x.status==="fulfilled"}));
    save();
    await checkReceipts("after_immediate_coach_approval", true);
    assert(immediate.every(x => x.status === "fulfilled"), "Immediate Coach approval did not pass in all lanes");
    mark("PASS_IMMEDIATE_COACH_APPROVAL_ALL_LANES");
    await Promise.allSettled(ids.filter(x => x.scenario === "race" || x.scenario === "due").map(approval));
    checkJob(await schedulerJob(),timerUri);
    await withSchedulerWindow("one enabled replay dispatch", async () => {
      const replayStart = Math.max(Date.now(), Date.parse(first.last) + 1);
      await schedulerAction("run");
      await finishedSince(replayStart);
    });
    await checkReceipts("after_scheduler_replay", true);
    mark("PASS_TIMER_AND_COACH_REPLAY_NO_DUPLICATE_XP");
    phase.status = "PASS_TESTS";
  } finally {
    // Remove the allowlist before touching fixtures, even if dispatch was uncertain.
    try {
      if (pilotAttempted) { await disableOwnedPilot(); phase.pilotAbsentVerified = true; save(); }
      if (fixtureAttempted && !runUnreconciled) { await removeFixtures(); phase.fixturesRemovedVerified = true; save(); }
      if (grantAttempted) {
        let existing;
        try { existing=await auth.getUser(coach); } catch (e) { if (e?.code!=="auth/user-not-found") throw e; }
        if (existing) {
          assert(existing.email===coach+"@example.invalid" && (owned(existing.customClaims) ||
            (authCreated && !existing.customClaims?.xp1208AcceptanceRun)));
          await auth.deleteUser(coach);
        }
        await assert.rejects(auth.getUser(coach), {code:"auth/user-not-found"});
        phase.coachAuthRemovedVerified = true; save();
      }
      if (timerUri) { checkJob(await schedulerJob(),timerUri);checkInvite(await readInvokers());await checkSharedIdle(); }
      assert(!runUnreconciled,"Pilot off; fixture cleanup needs reconciliation");
      if (phase.status==="PASS_TESTS") {
        phase.status="PASS_STAGING_SYNTHETIC_XP_ACCEPTANCE_PILOT_OFF";
        mark(phase.status);
      } else save();
    } catch (e) {
      phase.status="STOP_RECONCILE_CLEANUP";
      save();
      throw e;
    } finally {
      await db.terminate();
      await deleteApp(app);
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(error => {
    // Do not print credentials, response bodies, fixture contents, or arbitrary child output.
    const code = typeof error?.code === "string" && /^[A-Z0-9_-]+$/.test(error.code) ? error.code : "unknown";
    console.error("XP1208 acceptance stopped:", code);
    process.exitCode=1;
  });
}
