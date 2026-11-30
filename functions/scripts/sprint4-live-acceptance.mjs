import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { Firestore } from "@google-cloud/firestore";
import { verifyStagingBoundary } from "../../scripts/staging/verify-staging-boundary.mjs";
import { commitSyntheticManifestTransaction } from "./staging-seed-safety.mjs";

const project = "sandman-combat-staging";
const origin = "https://sandman-combat-staging.web.app";
const athleteId = "staging-sprint4-acceptance-athlete-v1";
const parentUid = "staging-sprint4-acceptance-parent-v1";
const coachUid = "staging-coach-wrestling";
const lesson = "HON-001";
const locationId = "santa-ynez-valley";
const evidence = "Synthetic reflection: I stayed focused and respected my practice partner.";
const receipt = { project, status: "STOP_NO_RETRY", phase: "workflow boundary", checks: [] };

function pass(phase) {
  receipt.checks.push(phase);
}

async function call(name, token, data) {
  assert(["spartanSessionCall", "challengeBlockCall"].includes(name));
  const response = await fetch(`https://us-central1-${project}.cloudfunctions.net/${name}`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json", Origin: origin, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ data: { ...data, athleteId } }),
  });
  receipt.lastHttpStatus = response.status;
  if (!response.ok) receipt.callableFailure = { name, action: data.action, status: response.status };
  assert.equal(response.status, 200);
  const body = await response.json();
  assert(body.result && typeof body.result === "object");
  return body.result;
}

async function reconcile(db, expectedStripeCount = 1) {
  const lane = `laneSubmissions/${athleteId}`;
  const [profile, session, progression, honor, archive, submissions] = await db.getAll(
    db.doc(`athletes/${athleteId}`),
    db.doc(`${lane}/spartanSessions/1`),
    db.doc(`${lane}/spartanSessions/progress`),
    db.doc(`${lane}/challengeHonorCompletions/latest`),
    db.doc(`laneHistory/${athleteId}__${lesson}`),
    db.doc(lane),
  );
  assert.equal(profile.get("synthetic"), true);
  assert.equal(profile.get("authUid"), athleteId);
  assert.equal(profile.get("parentUid"), parentUid);
  assert.equal(profile.get("coachUid"), coachUid);
  const receiptId = session.get("awardReceiptId");
  const expectedReceiptId = createHash("sha256")
    .update(`xp-award-v1|${athleteId}|spartan-strength:spartan-session-1`).digest("hex").slice(0, 32);
  const award = await db.doc(`xpAwardReceipts/${expectedReceiptId}`).get();
  assert(!award.exists || award.get("uid") === athleteId);
  const actual = {
    sessionStatus: session.get("status") ?? null,
    revision: session.get("revision") ?? null,
    verifiedByExpectedCoach: session.get("verifiedBy") === coachUid,
    sessionXp: session.get("awardedXp") ?? null,
    receiptLinked: receiptId === expectedReceiptId,
    receiptExists: award.exists,
    receiptKind: award.get("kind") ?? null,
    receiptSource: award.get("source") ?? null,
    awardIdentity: award.get("awardIdentity") ?? null,
    receiptDelta: award.get("result.delta") ?? null,
    receiptBeforeXp: award.get("result.beforeXp") ?? null,
    receiptAfterXp: award.get("result.afterXp") ?? null,
    receiptStripeCount: award.get("result.stripeCount") ?? null,
    xp: profile.get("xp") ?? null,
    xpStrength: profile.get("xpStrength") ?? null,
    activeRankXp: profile.get("activeRankXp") ?? null,
    rank: profile.get("rank") ?? null,
    stripeCount: profile.get("stripeCount") ?? null,
    progressionTier: profile.get("progressionTier") ?? null,
    nextSessionN: progression.get("nextSessionN") ?? null,
    honorSubmissionExists: submissions.get(lesson) !== undefined,
    honorArchiveExists: archive.exists,
    honorCompletionExists: honor.exists,
  };
  const expected = {
    sessionStatus: "approved", revision: 2, verifiedByExpectedCoach: true, sessionXp: 5,
    receiptLinked: true, receiptExists: true, receiptKind: "STRENGTH",
    receiptSource: "spartan-coach-verification", awardIdentity: "spartan-strength:spartan-session-1",
    receiptDelta: 5, receiptBeforeXp: 500, receiptAfterXp: 505,
    xp: 505, xpStrength: 5, rank: "Prospect", stripeCount: expectedStripeCount, progressionTier: "T2",
    nextSessionN: 2, honorSubmissionExists: false, honorArchiveExists: false, honorCompletionExists: false,
  };
  receipt.reconciliation = { sourceRun: 46345136431, actual,
    mismatches: Object.entries(expected).filter(([key, value]) => actual[key] !== value)
      .map(([field, expected]) => ({ field, expected, actual: actual[field] })) };
  return { actual, verifiedAt: session.get("verifiedAt") };
}

function assertStrengthWindow(verifiedAt) {
  const hour = 3600000;
  const pacific = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", weekday: "short", hour: "2-digit", hourCycle: "h23",
  });
  const firstHour = (Math.floor(verifiedAt / hour) + 1) * hour;
  for (let candidate = firstHour; candidate < firstHour + 192 * hour; candidate += hour) {
    const parts = pacific.formatToParts(candidate);
    if (parts.find(part => part.type === "hour")?.value === "08"
      && ["Mon", "Wed", "Fri"].includes(parts.find(part => part.type === "weekday")?.value)) {
      assert(candidate > Date.now() + 60000, "The original Strength eligibility window has ended or is about to end");
      return;
    }
  }
  assert.fail("Could not resolve the original Strength release window");
}

function honorCheckpoint(entry, archive, completion, latest) {
  if (entry) {
    assert.equal(entry.athleteUid, athleteId);
    assert.equal(entry.lane, "honor");
    assert.equal(entry.segmentId, "segment1");
    assert.equal(entry.sessionN, 1);
    assert.equal(entry.body, evidence);
    assert(["pending", "closed"].includes(entry.status));
    assert(Number.isFinite(entry.submittedAt?.toMillis?.()));
    assert.equal(Number(entry.awardedXp ?? 0), 0);
  }
  if (archive) {
    assert(entry);
    assert.equal(archive.athleteId, athleteId);
    assert.equal(archive.sourceAthleteId, athleteId);
    assert.equal(archive.sourceKey, lesson);
    assert.equal(archive.sourceCollection, "laneSubmissions");
    assert.equal(archive.historyType, "submission");
    assert.equal(archive.lane, "honor");
    assert.equal(archive.status, "closed");
    assert.equal(archive.submissionText, evidence);
    assert.equal(Number(archive.awardedXp ?? 0), 0);
    assert(archive.submittedAt?.isEqual(entry.submittedAt));
    assert(archive.closedAt?.toMillis() >= entry.submittedAt.toMillis());
  }
  if (completion || latest) {
    assert(archive && completion && latest);
    assert.equal(completion.key, lesson);
    assert.equal(completion.verifiedBy, coachUid);
    assert.equal(latest.sourceKey, lesson);
    assert(completion.verifiedAt?.isEqual(archive.closedAt));
    assert(latest.verifiedAt?.isEqual(completion.verifiedAt));
  }
  if (entry?.status === "closed") assert(archive);
  return { submission: entry?.status ?? "missing", archive: Boolean(archive),
    completion: Boolean(completion), latest: Boolean(latest) };
}

async function recoverHonor(db, lane, history, athlete, coachSession) {
  const completions = lane.collection("challengeHonorCompletions");
  const read = async () => {
    const [submission, archive, completion, latest] = await db.getAll(
      lane, history, completions.doc(lesson), completions.doc("latest"));
    receipt.honorObserved = { submission: submission.get(lesson) !== undefined,
      archive: archive.exists, completion: completion.exists, latest: latest.exists };
    return honorCheckpoint(submission.get(lesson), archive.data(), completion.data(), latest.data());
  };
  const browserAction = async (actor, uid, action) => {
    const result = await actor.page.evaluate(async ({ uid, action, athleteId, lesson, evidence, project }) => {
      try {
        const { auth, db, doc, collection, query, where, getDocs, getDoc, setDoc, updateDoc, serverTimestamp } =
          await import("/assets/js/firebase-init.js");
        if (auth.app.options.projectId !== project || auth.currentUser?.uid !== uid) {
          return { ok: false, code: "ROLE_CONTEXT_MISMATCH" };
        }
        const target = doc(db, "laneSubmissions", athleteId);
        if (action === "submit") {
          await setDoc(target, {
            [lesson]: { lane: "honor", athleteUid: athleteId, athleteName: "Synthetic Sprint Four",
              segmentId: "segment1", sessionN: 1, status: "pending", body: evidence, submittedAt: serverTimestamp() },
          }, { merge: true });
        } else if (action === "archive") {
          const entry = (await getDoc(target)).data()?.[lesson];
          if (!entry || entry.body !== evidence || entry.status !== "pending") {
            return { ok: false, code: "HONOR_SUBMISSION_MISMATCH" };
          }
          const { ensureImmutableLaneArchive } = await import("/assets/js/immutable-lane-archive.js");
          await ensureImmutableLaneArchive({
            historyRef: doc(db, "laneHistory", athleteId + "__" + lesson),
            athleteId, key: lesson, lane: "honor", setDoc,
            readHistoryForAthlete: id => getDocs(query(collection(db, "laneHistory"), where("athleteId", "==", id))),
            archive: { athleteId, athleteName: entry.athleteName, lane: "honor", segmentId: "segment1",
              segment: 1, sessionN: 1, session: 1, status: "closed", body: evidence, notes: evidence,
              submissionText: evidence, coachNote: "", awardedXp: 0, xpAwarded: 0, progressPercent: 0,
              submittedAt: entry.submittedAt, reviewedAt: entry.reviewedAt ?? null, closedAt: serverTimestamp(),
              sourceCollection: "laneSubmissions", sourceAthleteId: athleteId, sourceKey: lesson, historyType: "submission" },
          });
        } else if (action === "close") {
          await updateDoc(target, { [lesson + ".status"]: "closed", [lesson + ".coachNote"]: "",
            [lesson + ".closedAt"]: serverTimestamp() });
        } else {
          return { ok: false, code: "UNRECOGNIZED_HONOR_ACTION" };
        }
        return { ok: true };
      } catch (error) {
        const allowed = ["permission-denied", "not-found", "unavailable", "unauthenticated", "failed-precondition",
          "HISTORY_ARCHIVE_CONFLICT_REQUIRES_REVIEW"];
        return { ok: false, code: allowed.find(code => code === error?.code || code === error?.message) ?? "HONOR_CLIENT_ERROR" };
      }
    }, { uid, action, athleteId, lesson, evidence, project });
    if (!result.ok) {
      receipt.checkpointError = result.code;
      assert.fail("Authenticated Honor action failed");
    }
  };

  receipt.phase = "read existing Honor checkpoint";
  let state = await read();
  receipt.honorBefore = state;
  pass(receipt.phase);
  if (state.submission === "missing") {
    receipt.phase = "Athlete creates missing Honor reflection";
    await browserAction(athlete, athleteId, "submit");
    state = await read();
    assert.equal(state.submission, "pending");
    pass(receipt.phase);
  }
  if (!state.archive) {
    receipt.phase = "Coach creates missing immutable Honor archive";
    await browserAction(coachSession, coachUid, "archive");
    state = await read();
    assert(state.archive);
    pass(receipt.phase);
  }
  if (!state.completion) {
    receipt.phase = "Coach records missing Honor Challenge completion";
    const result = await call("challengeBlockCall", coachSession.token,
      { action: "record-honor", submissionKey: lesson, reviewedBody: evidence });
    assert.equal(result.recorded, true);
    state = await read();
    assert(state.completion && state.latest);
    pass(receipt.phase);
  }
  if (state.submission !== "closed") {
    receipt.phase = "Coach closes pending Honor reflection";
    await browserAction(coachSession, coachUid, "close");
    state = await read();
    assert.equal(state.submission, "closed");
    pass(receipt.phase);
  }
  receipt.honorAfter = state;
}

async function run() {
  assert.equal(process.env.GITHUB_REPOSITORY, "raulsandoval81-maker/SandmanSystem");
  assert.equal(process.env.GITHUB_WORKFLOW_REF,
    "raulsandoval81-maker/SandmanSystem/.github/workflows/seed-mixed-journey-staging-roster.yml@refs/heads/main");
  assert.equal(process.env.GITHUB_REF, "refs/heads/main");
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
  const audit = process.env.SPRINT4_FIXTURE_APPROVAL === "AUDIT-SPRINT4-RUN-46345136431";
  const recovery = process.env.SPRINT4_FIXTURE_APPROVAL === "RECOVER-SPRINT4-HONOR-AFTER-46348396441";
  const resume = recovery || process.env.SPRINT4_FIXTURE_APPROVAL === "RESUME-SPRINT4-AFTER-AUDIT-46347224260";
  assert(audit || resume || process.env.SPRINT4_FIXTURE_APPROVAL === "SEED-AND-ACCEPT-SPRINT4-SYNTHETIC-ATHLETE");
  assert.equal((await verifyStagingBoundary()).projectId, project);
  assert(!process.env.FIRESTORE_EMULATOR_HOST && !process.env.FIREBASE_AUTH_EMULATOR_HOST);

  if (audit) {
    receipt.phase = "read-only Sprint 4 fixture reconciliation";
    const db = new Firestore({ projectId: project });
    try {
      await reconcile(db);
      receipt.status = "READ_ONLY_COMPLETE";
    } finally {
      await db.terminate();
    }
    return;
  }

  const password = process.env.P0_STAGING_PASSWORD || "";
  const accessToken = process.env.SANDMAN_STAGING_ACCESS_TOKEN;
  assert(password.length >= 12 && accessToken && process.env.P0_PLAYWRIGHT);
  const { chromium } = await import(process.env.P0_PLAYWRIGHT);
  const environment = await fetch(`${origin}/staging-environment.json`, { redirect: "error" });
  assert(environment.ok);
  const marker = await environment.json();
  assert.equal(marker.projectId, project);
  assert.equal(marker.syntheticDataOnly, true);
  // Keep the run clear of the 08:00 Pacific release edge.
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", hour: "2-digit", hourCycle: "h23",
  }).format(Date.now());
  assert.notEqual(hour, "07");

  const app = initializeApp({ projectId: project, credential: {
    getAccessToken: async () => ({ access_token: accessToken, expires_in: 3600 }),
  } }, "sprint4-acceptance");
  const db = new Firestore({ projectId: project });
  const auth = getAuth(app);
  let browser;
  try {
    receipt.phase = "verify fixture boundaries";
    const coach = await auth.getUser(coachUid);
    const staff = await db.doc(`staff/${coachUid}`).get();
    assert(coach.customClaims?.synthetic === true && coach.customClaims?.environment === "staging"
      && !coach.disabled && /@example\.(com|org|net|invalid)$/.test(coach.email ?? ""));
    assert(staff.get("synthetic") === true && staff.get("role") === "coach"
      && staff.get("status") === "active" && staff.get("locationIds")?.includes(locationId));

    browser = await chromium.launch({ env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    const signIn = async (uid, email) => {
      const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
      await context.route("**/*", route => {
        const url = new URL(route.request().url());
        const allowed = url.origin === origin || (url.protocol === "https:" && [
          "www.gstatic.com", "identitytoolkit.googleapis.com", "securetoken.googleapis.com",
          "firestore.googleapis.com", `us-central1-${project}.cloudfunctions.net`,
        ].includes(url.hostname));
        return allowed ? route.continue() : route.abort();
      });
      const page = await context.newPage();
      await page.goto(`${origin}/staging-environment.json`);
      assert.equal(new URL(page.url()).origin, origin);
      const token = await page.evaluate(async ({ uid, email, password, project }) => {
        const { auth } = await import("/assets/js/firebase-init.js");
        if (auth.app.options.projectId !== project) return null;
        const { signInWithEmailAndPassword } = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
        const { user } = await signInWithEmailAndPassword(auth, email, password);
        const result = await user.getIdTokenResult();
        return user.uid === uid && result.claims.synthetic === true && result.claims.aud === project
          ? result.token : null;
      }, { uid, email, password, project });
      assert(token);
      return { page, token };
    };
    const coachSession = await signIn(coachUid, coach.email);
    const reservedEmail = uid => `${uid}@example.invalid`;
    const profile = db.doc(`athletes/${athleteId}`);
    const lane = db.doc(`laneSubmissions/${athleteId}`);
    const history = db.doc(`laneHistory/${athleteId}__${lesson}`);
    if (!resume) {
      for (const uid of [athleteId, parentUid]) {
        await assert.rejects(auth.getUser(uid), { code: "auth/user-not-found" });
        await assert.rejects(auth.getUserByEmail(reservedEmail(uid)), { code: "auth/user-not-found" });
      }
      const records = new Map([
        [profile.path, { authUid: athleteId, parentUid, coachUid, locationId,
          firstName: "Synthetic", lastName: "Sprint Four", rosterStatus: "current",
          journey: "ROAD2CHAMPION", tier: "T2", progressionTier: "T2", rank: "Prospect",
          stripeCount: 1, xp: 500, activeRankXp: 500, xpStrength: 0, unlocks: { strength: true, honor: true } }],
        [`parents/${parentUid}`, { uid: parentUid, primaryAthleteUid: athleteId, status: "active" }],
        [`parentAthleteLinks/${parentUid}_${athleteId}`, { parentUid, athleteUid: athleteId, status: "active" }],
      ].map(([path, data]) => [path, { ...data, synthetic: true }]));
      const paths = [...records.keys(), lane.path, history.path,
        `${lane.path}/spartanSessions/1`, `${lane.path}/spartanSessions/progress`,
        `${lane.path}/challengeHonorCompletions/${lesson}`, `${lane.path}/challengeHonorCompletions/latest`];
      assert((await db.getAll(...paths.map(path => db.doc(path)))).every(snapshot => !snapshot.exists));

      receipt.phase = "create dedicated synthetic fixture";
      writeFileSync("sprint4-live-acceptance.json", JSON.stringify(receipt, null, 2) + "\n");
      for (const uid of [athleteId, parentUid]) {
        await auth.createUser({ uid, email: reservedEmail(uid), password, emailVerified: true });
        await auth.setCustomUserClaims(uid, { synthetic: true, environment: "staging" });
      }
      await commitSyntheticManifestTransaction(db, records, { createOnly: true });
      pass(receipt.phase);
    }

    receipt.phase = "baseline progression, XP and locked Challenge Block";
    const athlete = await signIn(athleteId, reservedEmail(athleteId));
    const parent = await signIn(parentUid, reservedEmail(parentUid));
    const spartan = (actor, action, fields = {}) => call("spartanSessionCall", actor.token, { action, ...fields });
    const challenge = () => call("challengeBlockCall", athlete.token, { action: "load" });
    if (resume) {
      receipt.phase = "reconcile approved Spartan checkpoint before Honor writes";
      const { actual, verifiedAt } = await reconcile(db, 0);
      assert.deepEqual(receipt.reconciliation.mismatches.filter(
        ({ field }) => !recovery || !field.startsWith("honor")), []);
      assert.equal(actual.receiptStripeCount, 0);
      // Active rank XP is athlete.xp per resolveAuthoritativeActiveRankXp.
      receipt.activeRankXp = { authoritative: actual.xp, storedLegacyField: actual.activeRankXp };
      const loaded = await spartan(athlete, "load");
      assert.equal(loaded.nextSessionN, 2);
      assert.equal(loaded.lastVerified.status, "approved");
      assert.equal(loaded.lastVerified.revision, 2);
      assert.equal(loaded.lastVerified.awardedXp, 5);
      const eligibility = await challenge();
      assert.deepEqual(eligibility.required, ["strength", "honor"]);
      if (!recovery) assert.equal(eligibility.open, false);
      assertStrengthWindow(verifiedAt.toMillis());
      receipt.strengthXpDelta = actual.receiptDelta;
      receipt.duplicateProtection = "one committed receipt, one progression advance, one net award";
      pass(receipt.phase);
    } else {
      const before = (await profile.get()).data();
      receipt.baseline = { xp: before.xp, xpStrength: before.xpStrength, rank: before.rank, stripeCount: before.stripeCount };
      const starting = await spartan(athlete, "load");
      assert.equal(starting.nextSessionN, 1);
      assert.equal(starting.level, 1);
      assert.equal(starting.session, null);
      const initialChallenge = await challenge();
      assert.deepEqual(initialChallenge.required, ["strength", "honor"]);
      assert.equal(initialChallenge.open, false);
      pass(receipt.phase);

      receipt.phase = "Coach assignment and Athlete submission";
      const session = { sessionN: 1 };
      assert.equal((await spartan(coachSession, "assign", session)).status, "assigned");
      assert.equal((await spartan(athlete, "load")).session.track, "f8");
      assert.equal((await spartan(athlete, "submit", { ...session, evidence: "Synthetic coached workout." })).revision, 1);
      pass(receipt.phase);
      receipt.phase = "Coach revision and Athlete resubmission";
      assert.equal((await spartan(coachSession, "revision", { ...session, revision: 1, feedback: "Describe the final round." })).status, "needs_revision");
      assert.equal((await spartan(athlete, "load")).session.feedback, "Describe the final round.");
      assert.equal((await spartan(athlete, "submit", { ...session, evidence: "Synthetic coached workout. All rounds completed." })).revision, 2);
      pass(receipt.phase);

      receipt.phase = "Coach verification and exactly-once Strength XP";
      const verification = { ...session, revision: 2, verifiedMinutes: 25 };
      const approved = await spartan(coachSession, "approve", verification);
      assert.equal(approved.delta, 5);
      const duplicate = await spartan(coachSession, "approve", verification);
      assert.equal(duplicate.idempotent, true);
      assert.equal(duplicate.delta, 0);
      const completed = (await lane.collection("spartanSessions").doc("1").get()).data();
      assert.equal(completed.status, "approved");
      assert.match(completed.awardReceiptId, /^[A-Za-z0-9_-]+$/);
      const award = (await db.doc(`xpAwardReceipts/${completed.awardReceiptId}`).get()).data();
      assert.equal(award.uid, athleteId);
      assert.equal(award.kind, "STRENGTH");
      assert.equal(award.source, "spartan-coach-verification");
      assert.equal(award.awardIdentity, "spartan-strength:spartan-session-1");
      const after = (await profile.get()).data();
      assert.equal(after.xpStrength, before.xpStrength + 5);
      assert.equal(after.xp, before.xp + 5);
      assert.equal(after.rank, before.rank);
      assert.equal(after.stripeCount, before.stripeCount);
      assert.equal((await challenge()).open, false);
      receipt.strengthXpDelta = approved.delta;
      receipt.duplicateXpDelta = duplicate.delta;
      pass(receipt.phase);
    }

    if (recovery) {
      await recoverHonor(db, lane, history, athlete, coachSession);
    } else {
      receipt.phase = "Athlete Honor reflection and Coach archive";
      // Use the deployed Firebase client and the Athlete's authenticated rules for the standard reflection payload.
      await athlete.page.evaluate(async ({ athleteId, lesson, evidence, project }) => {
        const { auth, db, doc, setDoc, serverTimestamp } = await import("/assets/js/firebase-init.js");
        if (auth.app.options.projectId !== project || auth.currentUser?.uid !== athleteId) throw new Error("Unexpected Athlete context");
        await setDoc(doc(db, "laneSubmissions", athleteId), {
          [lesson]: { lane: "honor", athleteUid: athleteId, athleteName: "Synthetic Sprint Four",
            segmentId: "segment1", sessionN: 1, status: "pending", body: evidence, submittedAt: serverTimestamp() },
        }, { merge: true });
      }, { athleteId, lesson, evidence, project });
      await coachSession.page.goto(`${origin}/coaches/lanes/honor/`);
      assert.equal(new URL(coachSession.page.url()).origin, origin);
      const approve = coachSession.page.locator(
        `button[data-act="approve"][data-id="${athleteId}"][data-key="${lesson}"]`);
      await approve.click({ timeout: 15000 });
      await approve.waitFor({ state: "detached", timeout: 15000 });
      const archive = (await history.get()).data();
      assert.equal(archive.status, "closed");
      assert.equal(archive.submissionText, evidence);
      assert.equal((await lane.get()).get(`${lesson}.status`), "closed");
      assert((await lane.collection("challengeHonorCompletions").doc(lesson).get()).exists);
      pass(receipt.phase);
    }

    receipt.phase = "Challenge Block eligibility";
    const eligible = await challenge();
    assert.deepEqual(eligible.required, ["strength", "honor"]);
    assert.equal(eligible.open, true);
    assert(eligible.closesAt > Date.now());
    pass(receipt.phase);

    receipt.phase = "linked Parent callable and Parent OS visibility";
    const visible = await spartan(parent, "load");
    assert.equal(visible.nextSessionN, 2);
    assert.equal(visible.lastVerified.status, "approved");
    assert.equal(visible.lastVerified.awardedXp, 5);
    for (const width of [1280, 390]) {
      receipt.phase = `linked Parent OS visibility at ${width}px`;
      await parent.page.setViewportSize({ width, height: 900 });
      await parent.page.goto(`${origin}/parent/my-athlete/`);
      assert.equal(new URL(parent.page.url()).origin, origin);
      await parent.page.locator("#parent-spartan").getByText("Level 1 · 1 of 120 sessions verified by Coach.", { exact: true })
        .waitFor({ timeout: 15000 });
      pass(receipt.phase);
    }
    receipt.nextSessionN = visible.nextSessionN;
    receipt.status = "PASS";
  } finally {
    try {
      await browser?.close();
    } finally {
      await db.terminate();
      await deleteApp(app);
    }
  }
}

try {
  await run();
} catch (error) {
  receipt.errorType = ["AssertionError", "TimeoutError", "TypeError"].includes(error?.name) ? error.name : "ExecutionError";
  receipt.status = "STOP_NO_RETRY";
  process.exitCode = 1;
} finally {
  writeFileSync("sprint4-live-acceptance.json", JSON.stringify(receipt, null, 2) + "\n");
  console.log(JSON.stringify(receipt));
}
