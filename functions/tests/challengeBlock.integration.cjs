const assert = require("node:assert/strict");
const { test, after } = require("node:test");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { challengeBlockCall } = require("../lib/modules/athlete/challengeBlockCall");
const { challengePillars, evaluateChallengeBlock, nextChallengeCoreRelease } = require("../lib/services/challengeBlock");

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "")) {
  throw new Error("Challenge acceptance requires an isolated Firestore emulator.");
}
const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-challenge-block" });
const db = getFirestore(app);
after(() => deleteApp(app));

test("release windows close exactly at the next eligible release and reopen after the next bundle", async () => {
  const { nextLaneReleaseAt } = await import("../../public/assets/js/lane-release-schedule.js");
  for (const date of ["2026-10-31T16:00:00Z", "2026-11-02T16:00:00Z", "2027-03-13T16:00:00Z"]) {
    const at = new Date(date);
    for (const lane of ["strength", "honor"]) {
      assert.equal(nextChallengeCoreRelease(lane, +at), +nextLaneReleaseAt(lane, at));
    }
  }
  const wed = +new Date("2026-11-25T17:00:00Z");
  const thu = +new Date("2026-11-26T17:00:00Z");
  const evidence = { strength: Timestamp.fromMillis(wed), honor: Timestamp.fromMillis(thu) };
  assert.equal(evaluateChallengeBlock(["strength", "honor"], {strength:evidence.strength}, thu, false).open, false);
  const closes = nextChallengeCoreRelease("strength", wed);
  assert.equal(evaluateChallengeBlock(["strength", "honor"], evidence, closes - 1, false).open, true);
  assert.equal(evaluateChallengeBlock(["strength", "honor"], evidence, closes, false).open, false);
  assert.equal(evaluateChallengeBlock(["strength", "honor"], {
    ...evidence, strength: Timestamp.fromMillis(closes + 1),
  }, closes + 2, false).open, true);
  assert.equal(evaluateChallengeBlock(["strength", "honor"], evidence, thu, true).open, false);
});

test("zero eligible pillars never open; locked Honor is excluded only at the existing stripe gate", () => {
  assert.deepEqual(challengePillars({stripeCount:0}, false), []);
  assert.deepEqual(challengePillars({stripeCount:1}, false), ["strength"]);
  assert.deepEqual(challengePillars({stripeCount:2}, false), ["strength","honor"]);
  assert.deepEqual(challengePillars({stripeCount:1,legacy:true}, false), []);
  assert.deepEqual(challengePillars({progressionTier:"T0",stripeCount:3}, true), []);
  assert.deepEqual(challengePillars({progressionTier:"T1",stripeCount:1}, true), ["strength","honor"]);
});

test("only scoped Coach confirmation binds archival Honor evidence and repeat verification is inert", async () => {
  const athleteId = "F4_CHALLENGE", coach = "challenge-coach";
  const call = (uid, action, extra = {}) => challengeBlockCall.run({
    auth: { uid, token: { firebase: { sign_in_provider: "password" } } }, data: { action, athleteId, ...extra },
  });
  const athlete = db.doc(`athletes/${athleteId}`);
  const submissions = db.doc(`laneSubmissions/${athleteId}`);
  const refs = submissions.collection("challengeHonorCompletions");
  const key = "HON-001";
  const body = "Synthetic reflection.";
  const submittedAt = Timestamp.fromMillis(Date.now() - 2000);
  const closedAt = Timestamp.fromMillis(Date.now() - 1000);
  await athlete.set({ authUid: "self", journey: "PATH2LEGEND", locationId: "north", stripeCount: 2 });
  await db.doc(`staff/${coach}`).set({ role: "coach", status: "active", locationIds: ["north"] });
  await db.doc("staff/challenge-outside").set({ role: "coach", status: "active", locationIds: ["south"] });
  const entry = { athleteUid: athleteId, segmentId: "segment1", sessionN: 1, lane: "honor",
    body, submittedAt, status: "pending" };
  await submissions.set({ [key]: entry, fakeStrength: { status: "approved" }, spartan_assignment: { status: "approved" } });
  const confirm = { submissionKey: key, reviewedBody: body };
  assert.equal((await call("self", "load")).open, false);
  await assert.rejects(call("self", "record-honor", confirm), {code:"permission-denied"});
  await assert.rejects(call("challenge-outside", "record-honor", confirm), {code:"permission-denied"});
  await assert.rejects(call(coach, "record-honor", confirm), {code:"failed-precondition"});
  await db.doc(`laneHistory/${athleteId}__${key}`).set({
    athleteId, sourceAthleteId: athleteId, sourceKey: key, lane: "honor",
    status: "closed", submittedAt, closedAt, submissionText: body,
  });
  await assert.rejects(call(coach, "record-honor", {...confirm, reviewedBody:"changed"}), {code:"failed-precondition"});
  // A Coach archive cannot predate the athlete's matching submission.
  await db.doc(`laneHistory/${athleteId}__${key}`).update({
    closedAt: Timestamp.fromMillis(submittedAt.toMillis() - 1),
  });
  await assert.rejects(call(coach, "record-honor", confirm), {code:"failed-precondition"});
  await db.doc(`laneHistory/${athleteId}__${key}`).update({ closedAt });

  const results = await Promise.all([call(coach,"record-honor",confirm), call(coach,"record-honor",confirm)]);
  assert.equal(results.filter(result => result.idempotent).length, 1);
  assert.equal((await refs.doc("latest").get()).data().verifiedAt.toMillis(), closedAt.toMillis());
  assert.equal((await refs.get()).size, 2);
  const spartan = submissions.collection("spartanSessions");
  await spartan.doc("progress").set({nextSessionN:2});
  await spartan.doc("1").set({status:"approved",awardReceiptId:"synthetic-receipt",verifiedAt:closedAt});
  assert.equal((await call("self", "load")).open, false);
  await db.doc("xpAwardReceipts/synthetic-receipt").set({
    uid:athleteId, kind:"STRENGTH", source:"spartan-coach-verification", awardIdentity:"spartan-strength:spartan-session-1",
  });
  assert.equal((await call("self", "load")).open, true);
  await spartan.doc("2").set({status:"assigned"});
  assert.equal((await call("self", "load")).open, false);
});
