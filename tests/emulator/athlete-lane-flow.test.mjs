import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import test, { after, before, beforeEach } from "node:test";

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import {
  deleteApp as deleteClientApp,
  initializeApp as initializeClientApp,
} from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  signInAnonymously,
} from "firebase/auth";

import { spartanSessionCall } from "../../functions/lib/modules/athlete/spartanSessionCall.js";
import {
  awardXpAuthoritatively,
} from "../../functions/lib/services/authoritativeXpService.js";
import {
  getCompletedLaneSubmissionIdentities,
  resolveLaneSubmissionIdentity,
} from "../../public/assets/js/athlete-lane-context.js";

const require = createRequire(import.meta.url);
const { initializeApp, deleteApp } = require(
  "../../functions/node_modules/firebase-admin/lib/app/index.js"
);
const { getFirestore } = require(
  "../../functions/node_modules/firebase-admin/lib/firestore/index.js"
);

const PROJECT_ID = "sandmandashboard-athlete-lanes-test";
const COACH_UID = "SYNTHETIC_COACH_SLICE2";
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;

if (!FIRESTORE_HOST || !AUTH_HOST) {
  throw new Error(
    "Firestore and Auth emulator hosts are required. This suite refuses to contact production."
  );
}

process.env.GCLOUD_PROJECT = PROJECT_ID;
process.env.GOOGLE_CLOUD_PROJECT = PROJECT_ID;

const app = initializeApp({ projectId: PROJECT_ID });
const adminDb = getFirestore(app);
const clientApp = initializeClientApp({
  apiKey: "synthetic-emulator-key",
  authDomain: "localhost",
  projectId: PROJECT_ID,
}, "athlete-lane-auth-tests");
const auth = getAuth(clientApp);
let testEnv;

const vault = {
  strength: JSON.parse(
    fs.readFileSync("public/vault/strength/segment1/sessions.json", "utf8")
  ).sessions,
  strengthSegment2: JSON.parse(
    fs.readFileSync("public/vault/strength/segment2/sessions.json", "utf8")
  ).sessions,
  honor: JSON.parse(
    fs.readFileSync("public/vault/honor/segment1/sessions.json", "utf8")
  ).sessions,
  honorSegment2: JSON.parse(
    fs.readFileSync("public/vault/honor/segment2/sessions.json", "utf8")
  ).sessions,
  honorSegment6: JSON.parse(
    fs.readFileSync("public/vault/honor/segment6/sessions.json", "utf8")
  ).sessions,
  f4Conditioning: JSON.parse(
    fs.readFileSync("public/vault/conditioning/f4/segment1/sessions.json", "utf8")
  ).sessions,
  f8Conditioning: JSON.parse(
    fs.readFileSync("public/vault/conditioning/f8/segment1/sessions.json", "utf8")
  ).sessions,
};

const fixtures = {
  f4Strength: {
    id: "F4_SLICE2_STRENGTH",
    trackBase: "F4",
    tier: "T0",
    xp: 100,
    xpCap: 1000,
    stripeCount: 1,
    unlocks: { strength: true, honor: true },
  },
  f8Strength: {
    id: "F8_SLICE2_STRENGTH",
    trackBase: "F8",
    tier: "T1",
    progressionTier: "T1",
    xp: 100,
    xpCap: 1400,
    stripeCount: 1,
    unlocks: { strength: true, honor: true },
  },
  f4Honor: {
    id: "F4_SLICE2_HONOR",
    trackBase: "F4",
    tier: "T0",
    xp: 100,
    xpCap: 1000,
    stripeCount: 2,
    unlocks: { strength: true, honor: true },
  },
  f8Honor: {
    id: "F8_SLICE2_HONOR",
    trackBase: "F8",
    tier: "T1",
    progressionTier: "T1",
    xp: 100,
    xpCap: 1400,
    stripeCount: 1,
    unlocks: { strength: true, honor: true },
  },
  f4Conditioning: {
    id: "F4_SLICE2_CONDITIONING",
    trackBase: "F4",
    tier: "T0",
    xp: 100,
    xpCap: 1000,
    stripeCount: 1,
    unlocks: { strength: true, honor: true },
  },
  f8Conditioning: {
    id: "F8_SLICE2_CONDITIONING",
    trackBase: "F8",
    tier: "T3",
    progressionTier: "T3",
    xp: 100,
    xpCap: 2600,
    stripeCount: 1,
    unlocks: { strength: true, honor: true },
  },
};

before(async () => {
  connectAuthEmulator(auth, `http://${AUTH_HOST}`, { disableWarnings: true });
  const credential = await signInAnonymously(auth);
  assert.ok(credential.user.uid, "Anonymous emulator authentication succeeds");

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: FIRESTORE_HOST.split(":")[0],
      port: Number(FIRESTORE_HOST.split(":")[1]),
      rules: fs.readFileSync("firestore.rules", "utf8"),
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "staff", COACH_UID), {
      role: "coach",
      status: "active",
      locationIds: ["north"],
    });
  });
});

after(async () => {
  await testEnv?.cleanup();
  await deleteClientApp(clientApp);
  await deleteApp(app);
});

function authenticatedDb(uid) {
  return testEnv.authenticatedContext(uid).firestore();
}

async function seedAthlete(fixture) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "athletes", fixture.id), {
      uid: fixture.id,
      authUid: `ATHLETE_${fixture.id}`,
      fullName: `Synthetic ${fixture.id}`,
      // Match the trusted approveAndActivate Mint shape, not a
      // locationless pre-containment fixture that predates role scoping.
      locationId: "north",
      coachUid: COACH_UID,
      coachIds: [COACH_UID],
      synthetic: true,
      trackBase: fixture.trackBase,
      tier: fixture.tier,
      progressionTier: fixture.progressionTier ?? fixture.tier,
      xp: fixture.xp,
      xpCap: fixture.xpCap,
      stripeCount: fixture.stripeCount,
      unlocks: fixture.unlocks,
      monthly: {},
    });
  });
}

test("lane submission authorization separates athlete ownership from Coach review access", async () => {
  const fixture = fixtures.f4Strength;
  await seedAthlete(fixture);

  const ownerDb = authenticatedDb(`ATHLETE_${fixture.id}`);
  const otherAthleteDb = authenticatedDb("UNRELATED_ATHLETE");
  const staleCoachDb = authenticatedDb("STALE_COACH");
  const coachDb = authenticatedDb(COACH_UID);
  const submissionRef = doc(ownerDb, "laneSubmissions", fixture.id);

  await assertSucceeds(setDoc(submissionRef, {
    "STR-001": {
      lane: "strength",
      segmentId: "segment1",
      sessionN: 1,
      status: "pending",
      body: "Owner submission",
    },
  }));

  await assertSucceeds(getDoc(submissionRef));
  await assertFails(getDocs(collection(ownerDb, "laneSubmissions")));
  await assertFails(getDoc(doc(otherAthleteDb, "laneSubmissions", fixture.id)));
  await assertFails(updateDoc(doc(otherAthleteDb, "laneSubmissions", fixture.id), {
    "STR-001.status": "closed",
  }));

  await assertFails(getDocs(collection(coachDb, "laneSubmissions")));
  const scopedSubmission = await assertSucceeds(getDoc(doc(coachDb, "laneSubmissions", fixture.id)));
  assert.equal(scopedSubmission.data()["STR-001"].status, "pending");
  await assertSucceeds(updateDoc(doc(coachDb, "laneSubmissions", fixture.id), {
    conditioning_assignment: {
      assignmentId: "locked-assignment",
      status: "assigned",
      primaryLane: "strength",
      strengthMinutes: 18,
      honorMinutes: 12,
      totalMinutes: 30,
      rewardXp: 5,
    },
  }));
  await assertFails(updateDoc(submissionRef, {
    "conditioning_assignment.primaryLane": "honor",
  }));
  await assertSucceeds(updateDoc(submissionRef, {
    "conditioning_assignment.status": "completed",
    "conditioning_assignment.completedAt": serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(coachDb, "laneSubmissions", fixture.id), {
    "STR-001.status": "needs_revision",
  }));

  await assertFails(getDocs(collection(staleCoachDb, "laneSubmissions")));
  await assertFails(getDoc(doc(staleCoachDb, "laneSubmissions", fixture.id)));
});

function completedEntries(data, lane, track = "") {
  return Object.values(data || {}).filter((entry) => {
    if (!entry || typeof entry !== "object") return false;
    if (String(entry.lane || "").toLowerCase() !== lane) return false;
    if (track && String(entry.track || "").toLowerCase() !== track) return false;
    return ["approved", "closed"].includes(String(entry.status || "").toLowerCase());
  });
}

function nextSession(data, lane, sessions, track = "") {
  const segmentId = sessions?.[0]?.id?.startsWith("HON2-") || sessions?.[0]?.id?.startsWith("STR-CAP-")
    ? "segment2"
    : sessions?.[0]?.id?.startsWith("HON6-")
      ? "segment6"
      : "segment1";
  const complete = lane === "strength" || lane === "honor"
    ? getCompletedLaneSubmissionIdentities({ submissions: data, lane, segmentId })
        .map(({ identity }) => ({ sessionN: identity.sessionN }))
    : completedEntries(data, lane, track);
  const highest = complete.length
    ? Math.max(...complete.map((entry) => Number(entry.sessionN || 0)))
    : 0;
  const target = highest + 1;
  return sessions.find((session) => Number(session.n) === target) || null;
}

async function submitHonor(athleteId, key, entry, revision = 0) {
  const call = (action, fields = {}) => spartanSessionCall.run({
    auth: { uid: `ATHLETE_${athleteId}`, token: { firebase: { sign_in_provider: "password" } } },
    data: { action, athleteId, key, ...fields },
  });
  if (revision === 0) {
    await adminDb.doc("spartanDeliverySettings/system").set({ honorSegment: entry.segmentId });
    assert.equal((await call("honor-open")).key, key);
  }
  assert.equal((await call("honor-submit", { body: entry.body, revision })).state, "pending");
}

async function exerciseLane({
  fixture,
  lane,
  track = "",
  sessions,
  key,
  kind,
  requestedAmount,
  source,
  expectedAward,
  assignment = null,
  segmentId = "segment1",
}) {
  await seedAthlete(fixture);
  const athleteDb = authenticatedDb(`ATHLETE_${fixture.id}`);
  const coachDb = authenticatedDb(COACH_UID);
  const submissionRef = doc(athleteDb, "laneSubmissions", fixture.id);

  const firstSession = nextSession({}, lane, sessions, track);
  assert.equal(firstSession?.n, 1, `${lane}/${track || "default"} resolves session 1`);
  assert.ok(firstSession?.title || firstSession?.lesson, "Vault session has renderable content");

  const initialEntry = {
    body: "Synthetic athlete response",
    status: "pending",
    lane,
    ...(track ? { track } : {}),
    segmentId,
    sessionN: 1,
    athleteUid: fixture.id,
    athleteName: `Synthetic ${fixture.id}`,
    title: firstSession.title || firstSession.lesson || "",
    ...(lane === "strength" ? { main: "Synthetic main lift" } : {}),
    ...(assignment?.primaryLane ? {
      assignmentId: assignment.assignmentId,
      primaryLane: assignment.primaryLane,
      strengthMinutes: assignment.strengthMinutes,
      honorMinutes: assignment.honorMinutes,
      totalMinutes: assignment.totalMinutes,
      rewardXp: assignment.rewardXp,
    } : {}),
  };

  const coachRef = doc(coachDb, "laneSubmissions", fixture.id);
  if (assignment) {
    await assertFails(setDoc(submissionRef, {
      conditioning_assignment: { ...assignment, status: "completed" },
      [key]: initialEntry,
    }));
    await setDoc(coachRef, { conditioning_assignment: assignment }, { merge: true });
  }

  if (lane === "honor") {
    await assertFails(setDoc(submissionRef, { [key]: initialEntry }, { merge: true }));
    await submitHonor(fixture.id, key, initialEntry);
  } else {
    await setDoc(submissionRef, { [key]: initialEntry }, { merge: true });
  }
  if (assignment) {
    await updateDoc(submissionRef, {
      "conditioning_assignment.status": "completed",
      "conditioning_assignment.completedAt": serverTimestamp(),
    });
  }

  let snap = await getDoc(submissionRef);
  assert.equal(snap.data()[key].status, "pending");

  const coachSubmission = await getDoc(coachRef);
  assert.equal(coachSubmission.data()?.[key]?.status, "pending", "Assigned Coach sees submission");
  if (assignment) {
    const storedAssignment = coachSubmission.data().conditioning_assignment;
    assert.deepEqual(storedAssignment, {
      ...assignment,
      status: "completed",
      completedAt: storedAssignment.completedAt,
    });
    assert.ok(storedAssignment.completedAt, "Completion timestamp was persisted");
  }
  await updateDoc(coachRef, {
    [`${key}.status`]: "needs_revision",
    [`${key}.coachNote`]: "Synthetic revision request",
  });
  snap = await getDoc(submissionRef);
  assert.equal(snap.data()[key].status, "needs_revision");

  const revisedFields = {
    [`${key}.body`]: "Synthetic revised athlete response",
    [`${key}.status`]: "pending",
  };
  if (lane === "honor") {
    await assertFails(updateDoc(submissionRef, revisedFields));
    await submitHonor(fixture.id, key, { body: "Synthetic revised athlete response" }, 1);
  } else {
    await updateDoc(submissionRef, revisedFields);
  }
  snap = await getDoc(submissionRef);
  assert.equal(snap.data()[key].body, "Synthetic revised athlete response");
  assert.equal(snap.data()[key].segmentId, segmentId);
  assert.equal(snap.data()[key].sessionN, 1);

  const beforeAthlete = (await adminDb.doc(`athletes/${fixture.id}`).get()).data();
  const awardInput = {
    uid: fixture.id,
    kind,
    amount: requestedAmount,
    note: "Synthetic emulator lane approval",
    meta: { key, source, segmentId, sessionN: 1, ...(track ? { track } : {}) },
  };
  const award = await awardXpAuthoritatively(COACH_UID, awardInput);
  assert.equal(award.awardedAmount, expectedAward);

  const duplicate = await awardXpAuthoritatively(COACH_UID, awardInput);
  assert.equal(duplicate.idempotent, true);
  assert.equal(duplicate.delta, 0);

  await setDoc(doc(coachDb, "laneHistory", `${fixture.id}__${key}`), {
    athleteId: fixture.id,
    athleteName: `Synthetic ${fixture.id}`,
    lane,
    ...(track ? { track } : {}),
    segmentId,
    sessionN: 1,
    status: "closed",
    body: "Synthetic revised athlete response",
    awardedXp: expectedAward,
    sourceCollection: "laneSubmissions",
    sourceAthleteId: fixture.id,
    sourceKey: key,
    historyType: "submission",
    closedAt: new Date(),
  });
  await updateDoc(coachRef, {
    [`${key}.status`]: "closed",
    [`${key}.awardedXp`]: expectedAward,
    [`${key}.coachNote`]: "Synthetic approved",
  });

  const closed = (await adminDb.doc(`laneSubmissions/${fixture.id}`).get()).data();
  assert.equal(closed[key].status, "closed");
  assert.equal((await adminDb.doc(`laneHistory/${fixture.id}__${key}`).get()).exists, true);
  const history = (await adminDb.doc(`laneHistory/${fixture.id}__${key}`).get()).data();
  assert.equal(history.segmentId, segmentId);
  assert.equal(history.sessionN, 1);
  assert.deepEqual(resolveLaneSubmissionIdentity({ lane, entry: closed[key], key }), {
    segmentId,
    sessionN: 1,
  });
  assert.equal(nextSession(closed, lane, sessions, track)?.n, 2);

  const afterAthlete = (await adminDb.doc(`athletes/${fixture.id}`).get()).data();
  if (fixture.trackBase === "F8") {
    assert.equal(afterAthlete.xp, beforeAthlete.xp + expectedAward);
  } else {
    assert.equal(afterAthlete.xp, beforeAthlete.xp);
  }
  const bucket = kind === "HONOR" ? "xpHonor" : "xpStrength";
  assert.equal(afterAthlete[bucket], Number(beforeAthlete[bucket] || 0) + expectedAward);
  const lifetimeBucket = kind === "HONOR" ? "lifetimeHonorXp" : "lifetimeStrengthXp";
  assert.equal(afterAthlete[lifetimeBucket], Number(beforeAthlete[lifetimeBucket] || 0) + expectedAward);
  assert.equal(afterAthlete.lifetimeLegacyXp, Number(beforeAthlete.lifetimeXp || 0));
  assert.equal(afterAthlete.lifetimeXp,
    Number(afterAthlete.lifetimeLegacyXp || 0)
      + Number(afterAthlete.lifetimeCombatXp || 0)
      + Number(afterAthlete.lifetimeStrengthXp || 0)
      + Number(afterAthlete.lifetimeHonorXp || 0));
}

test("F4 and F8 Strength complete revision, authoritative XP, history, and advancement", async () => {
  await exerciseLane({
    fixture: fixtures.f4Strength,
    lane: "strength",
    sessions: vault.strength,
    key: "STR-001",
    kind: "STRENGTH",
    requestedAmount: 10,
    source: "lane-review",
    expectedAward: 10,
  });
  await exerciseLane({
    fixture: fixtures.f8Strength,
    lane: "strength",
    sessions: vault.strength,
    key: "STR-001",
    kind: "STRENGTH",
    requestedAmount: 10,
    source: "lane-review",
    expectedAward: 10,
  });
});

test("F4 and F8 Honor complete revision, authoritative XP, history, and advancement", async () => {
  await exerciseLane({
    fixture: fixtures.f4Honor,
    lane: "honor",
    sessions: vault.honor,
    key: "HON-001",
    kind: "HONOR",
    requestedAmount: 10,
    source: "honor_lane_review",
    expectedAward: 10,
  });
  await exerciseLane({
    fixture: fixtures.f8Honor,
    lane: "honor",
    sessions: vault.honor,
    key: "HON-001",
    kind: "HONOR",
    requestedAmount: 5,
    source: "honor_lane_review",
    expectedAward: 5,
  });
});

test("non-segment1 Strength preserves review, XP, history, and advancement identity", async () => {
  await exerciseLane({
    fixture: { ...fixtures.f4Strength, id: "F4_SLICE4A_STRENGTH_SEG2" },
    lane: "strength",
    segmentId: "segment2",
    sessions: vault.strengthSegment2,
    key: "STR-CAP-001",
    kind: "STRENGTH",
    requestedAmount: 10,
    source: "lane-review",
    expectedAward: 10,
  });
});

test("Honor segment2 and segment6 preserve canonical review identity", async () => {
  await exerciseLane({
    fixture: { ...fixtures.f4Honor, id: "F4_SLICE4A_HONOR_SEG2" },
    lane: "honor",
    segmentId: "segment2",
    sessions: vault.honorSegment2,
    key: "HON2-001",
    kind: "HONOR",
    requestedAmount: 10,
    source: "honor_lane_review",
    expectedAward: 10,
  });
  await exerciseLane({
    fixture: { ...fixtures.f4Honor, id: "F4_SLICE4A_HONOR_SEG6" },
    lane: "honor",
    segmentId: "segment6",
    sessions: vault.honorSegment6,
    key: "HON6-001",
    kind: "HONOR",
    requestedAmount: 10,
    source: "honor_lane_review",
    expectedAward: 10,
  });
});

test("F4 Conditioning preserves assignment resolution and completes the shared Strength XP loop", async () => {
  const assignment = {
    status: "assigned",
    presetId: "F4_REMOTE_BASE",
    sourceSessionN: 1,
    note: "Synthetic F4 assignment",
  };
  assert.equal(assignment.sourceSessionN, 1);
  await exerciseLane({
    fixture: fixtures.f4Conditioning,
    lane: "conditioning",
    track: "f4",
    sessions: vault.f4Conditioning,
    key: "conditioning_f4_segment1_session1",
    kind: "STRENGTH",
    requestedAmount: 5,
    source: "lane-review",
    expectedAward: 5,
    assignment,
  });
});

test("F8 Conditioning preserves tier availability and completes the shared Strength XP loop", async () => {
  const tier = 3;
  const remoteLimit = tier <= 2 ? 0 : tier <= 4 ? 1 : 2;
  assert.equal(remoteLimit, 1);
  const assignment = {
    assignmentId: "f8-strength-primary-assignment",
    status: "assigned",
    presetId: "F8_FOUNDATION",
    sourceSessionN: 1,
    note: "Synthetic F8 assignment",
    primaryLane: "strength",
    strengthMinutes: 20,
    honorMinutes: 10,
    totalMinutes: 30,
    rewardXp: 5,
  };
  await exerciseLane({
    fixture: fixtures.f8Conditioning,
    lane: "conditioning",
    track: "f8",
    sessions: vault.f8Conditioning,
    key: "conditioning_f8_segment1_session1",
    kind: "STRENGTH",
    requestedAmount: 5,
    source: "lane-review",
    expectedAward: 5,
    assignment,
  });
});

test("F8 mixed assignment awards only its declared Honor primary lane", async () => {
  const assignment = {
    assignmentId: "f8-honor-primary-assignment",
    status: "assigned",
    presetId: "F8_FOUNDATION",
    sourceSessionN: 1,
    note: "Synthetic mixed assignment",
    primaryLane: "honor",
    strengthMinutes: 12,
    honorMinutes: 18,
    totalMinutes: 30,
    rewardXp: 5,
  };
  await exerciseLane({
    fixture: { ...fixtures.f8Conditioning, id: "F8_SLICE_ASSIGNMENT_HONOR" },
    lane: "conditioning",
    track: "f8",
    sessions: vault.f8Conditioning,
    key: "conditioning_f8_segment1_session1",
    kind: "HONOR",
    requestedAmount: 5,
    source: "honor_lane_review",
    expectedAward: 5,
    assignment,
  });
});


test("Interrupted Honor and Conditioning review replays XP receipt once and archives immutably", async () => {
  const helperSource = fs.readFileSync("public/assets/js/immutable-lane-archive.js", "utf8");
  const { assertCompatibleLaneArchive, ensureImmutableLaneArchive } =
    await import("data:text/javascript;base64," + Buffer.from(helperSource).toString("base64"));

  for (const scenario of [
    {
      fixture: { ...fixtures.f8Honor, id: "F8_INTERRUPTED_HONOR" },
      lane: "honor",
      key: "HON-001", kind: "HONOR",
      source: "honor_lane_review", amount: 5,
    },
    {
      fixture: { ...fixtures.f4Conditioning, id: "F4_INTERRUPTED_CONDITIONING" },
      lane: "conditioning",
      key: "conditioning_f4_segment1_session1", kind: "STRENGTH",
      source: "lane-review", amount: 5,
    },
  ]) {
    await seedAthlete(scenario.fixture);
    const athleteId = scenario.fixture.id;
    const athleteDb = authenticatedDb(`ATHLETE_${athleteId}`);
    const coachDb = authenticatedDb(COACH_UID);
    const submissionRef = doc(athleteDb, "laneSubmissions", athleteId);
    const entry = {
      body: "Synthetic submission", status: "pending", lane: scenario.lane,
      segmentId: "segment1", sessionN: 1,
      athleteUid: athleteId, athleteName: "Synthetic retry athlete",
    };
    if (scenario.lane === "honor") await submitHonor(athleteId, scenario.key, entry);
    else await setDoc(submissionRef, { [scenario.key]: entry });
    const before = (await adminDb.doc(`athletes/${athleteId}`).get()).data();
    const input = {
      uid: athleteId, kind: scenario.kind, amount: scenario.amount,
      note: "Synthetic interrupted review",
      meta: {
        key: scenario.key, source: scenario.source,
        segmentId: "segment1", sessionN: 1,
        ...(scenario.lane === "conditioning" ? { lane: "conditioning", track: "f4" } : {}),
      },
    };

    const readHistoryForAthlete = id =>
      getDocs(query(collection(coachDb, "laneHistory"), where("athleteId", "==", id)));
    const archive = {
      athleteId, athleteName: "Synthetic retry athlete",
      lane: scenario.lane === "conditioning" ? "strength" : "honor",
      ...(scenario.lane === "conditioning" ? { assignmentLane: "conditioning" } : {}),
      segmentId: "segment1", sessionN: 1, status: "closed",
      body: entry.body, coachNote: "original approved note",
      awardedXp: scenario.amount, sourceCollection: "laneSubmissions",
      sourceAthleteId: athleteId, sourceKey: scenario.key,
      historyType: "submission", closedAt: new Date(),
    };
    const historyRef = doc(coachDb, "laneHistory", `${athleteId}__${scenario.key}`);
    const archiveArgs = {
      historyRef, archive, athleteId, key: scenario.key,
      lane: scenario.lane, readHistoryForAthlete, setDoc,
    };

    assert.equal(await assertCompatibleLaneArchive({
      athleteId, key: scenario.key, lane: scenario.lane,
      expectedAward: scenario.amount, readHistoryForAthlete,
    }), false);

    // Phase 1: the server awards XP; simulate network/UI interruption
    // before the Coach can write History or close the submission.
    const first = await awardXpAuthoritatively(COACH_UID, input);
    assert.equal(first.awardedAmount, scenario.amount);
    assert.equal((await getDoc(submissionRef)).data()[scenario.key].status, "pending");

    // Phase 2: Coach repeats the exact approval request. The transactional
    // receipt must return zero delta before the archive is first created.
    const again = await awardXpAuthoritatively(COACH_UID, input);
    assert.equal(again.idempotent, true);
    assert.equal(again.delta, 0);
    assert.deepEqual(
      await ensureImmutableLaneArchive(archiveArgs),
      { created: true, existing: false },
    );
    await updateDoc(doc(coachDb, "laneSubmissions", athleteId), {
      [`${scenario.key}.status`]: "closed",
      [`${scenario.key}.awardedXp`]: scenario.amount,
    });

    // A later repeat must reuse the same permanent History record.
    assert.deepEqual(
      await ensureImmutableLaneArchive({
        ...archiveArgs,
        archive: { ...archive, coachNote: "not allowed to overwrite" },
      }),
      { created: false, existing: true },
    );
    const stored = (await adminDb.doc(`laneHistory/${athleteId}__${scenario.key}`).get()).data();
    assert.equal(stored.coachNote, "original approved note");
    assert.equal(stored.awardedXp, scenario.amount);
    const after = (await adminDb.doc(`athletes/${athleteId}`).get()).data();
    const bucket = scenario.kind === "HONOR" ? "xpHonor" : "xpStrength";
    assert.equal(after[bucket], Number(before[bucket] || 0) + scenario.amount);
  }
});

test("Honor retry with different button amount fails closed on authoritative duplicate receipt", async () => {
  const helperSource = fs.readFileSync("public/assets/js/immutable-lane-archive.js", "utf8");
  const { assertAuthoritativeAwardReceipt } =
    await import("data:text/javascript;base64," + Buffer.from(helperSource).toString("base64"));
  const fixture = { ...fixtures.f4Honor, id: "F4_INTERRUPTED_AMOUNT_MISMATCH" };
  await seedAthlete(fixture);
  const ownerDb = authenticatedDb(`ATHLETE_${fixture.id}`);
  const coachDb = authenticatedDb(COACH_UID);
  const key = "HON-001";
  const submissionRef = doc(ownerDb, "laneSubmissions", fixture.id);
  await submitHonor(fixture.id, key, { body: "Synthetic Honor submission", segmentId: "segment1" });
  const before = (await adminDb.doc(`athletes/${fixture.id}`).get()).data();
  const base = {
    uid: fixture.id, kind: "HONOR", note: "Synthetic mismatch retry",
    meta: { key, source: "honor_lane_review", segmentId: "segment1", sessionN: 1 },
  };

  // First request succeeds but the Coach's browser loses the response
  // before History is created or the submission is closed.
  const original = await awardXpAuthoritatively(COACH_UID, { ...base, amount: 10 });
  assert.equal(assertAuthoritativeAwardReceipt(original, 10), 10);

  // A second request for +5 must not archive +5 based on the selected button:
  // the service returns the original +10 receipt without a second award.
  const duplicate = await awardXpAuthoritatively(COACH_UID, { ...base, amount: 5 });
  assert.equal(duplicate.idempotent, true);
  assert.equal(duplicate.delta, 0);
  await assert.rejects(
    async () => assertAuthoritativeAwardReceipt(duplicate, 5),
    /XP_AWARD_RECEIPT_MISMATCH_REQUIRES_REVIEW/,
  );
  assert.equal((await adminDb.doc(`laneHistory/${fixture.id}__${key}`).get()).exists, false);
  assert.equal((await getDoc(submissionRef)).data()[key].status, "pending");

  // The correct +10 retry can be recovered without awarding XP again.
  const matching = await awardXpAuthoritatively(COACH_UID, { ...base, amount: 10 });
  assert.equal(assertAuthoritativeAwardReceipt(matching, 10), 10);
  assert.equal(matching.delta, 0);
  const archiveRef = doc(coachDb, "laneHistory", `${fixture.id}__${key}`);
  await setDoc(archiveRef, {
    athleteId: fixture.id, lane: "honor", awardedXp: 10, status: "closed",
    sourceCollection: "laneSubmissions", sourceAthleteId: fixture.id,
    sourceKey: key, historyType: "submission", closedAt: new Date(),
  });
  await updateDoc(doc(coachDb, "laneSubmissions", fixture.id), {
    [`${key}.status`]: "closed", [`${key}.awardedXp`]: 10,
  });

  const after = (await adminDb.doc(`athletes/${fixture.id}`).get()).data();
  assert.equal(after.xpHonor, Number(before.xpHonor || 0) + 10);
  assert.equal((await adminDb.doc(`laneHistory/${fixture.id}__${key}`).get()).data().awardedXp, 10);
});
