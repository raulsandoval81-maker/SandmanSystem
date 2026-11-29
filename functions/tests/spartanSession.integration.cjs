const assert = require("node:assert/strict");
const { test, after } = require("node:test");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { spartanSessionCall } = require("../lib/modules/athlete/spartanSessionCall");
const { awardXpAuthoritatively } = require("../lib/services/authoritativeXpService");

if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8081") {
  throw new Error("Use the isolated Firestore emulator.");
}
const app = initializeApp({projectId: process.env.GCLOUD_PROJECT || "demo-spartan"});
const db = getFirestore();
const call = (uid, athleteId, action, fields = {}) => spartanSessionCall.run({
  auth: {uid, token: {firebase: {sign_in_provider: "password"}}},
  data: {athleteId, action, ...fields},
});
const coach = "spartan-coach";
const old = {conditioning_f8_segment1_session38: {status: "closed"}};
after(() => deleteApp(app));

for (const [athleteId, journey, track, minutes, award] of [
  ["F8_SYNTHETIC", "ROAD2CHAMPION", "f8", 30, 5],
  ["F4_SYNTHETIC", "PATH2LEGEND", "f4", 45, 10],
  ["Q2M_SYNTHETIC", "QUEST2MASTERY", "f4", 25, 5],
]) {
  test(`${journey}: authoritative assignment, revision, replay and exactly-once Strength XP`, async () => {
    const athlete = athleteId + "-auth";
    const parent = athleteId + "-parent";
    const profile = db.doc(`athletes/${athleteId}`);
    const lane = db.doc(`laneSubmissions/${athleteId}`);
    const record = lane.collection("spartanSessions").doc("1");
    await profile.set({authUid: athlete, parentUid: parent, locationId: "north",
      journey, tier: "T2", progressionTier: "T2", activeRankXp: 50, xp: 50, xpStrength: 0});
    await lane.set(old);
    await db.doc(`staff/${coach}`).set({role: "coach", status: "active", locationIds: ["north"]});
    await db.doc("staff/unassigned-spartan-coach").set({role: "coach", status: "active", locationIds: ["south"]});

    const session = {sessionN: 1};
    const review = {...session, revision: 1};
    assert.equal((await call(athlete, athleteId, "load")).nextSessionN, 1);
    await assert.rejects(call(athlete, athleteId, "submit", {...session, evidence: "Finished"}), {code: "failed-precondition"});
    await assert.rejects(call(athlete, athleteId, "assign", session), {code: "permission-denied"});
    await assert.rejects(call("unassigned-spartan-coach", athleteId, "assign", session), {code: "permission-denied"});
    await assert.rejects(call(coach, athleteId, "assign", {sessionN: 41}), {code: "failed-precondition"});
    await assert.rejects(call(coach, athleteId, "assign", {sessionN: 121}), {code: "invalid-argument"});
    const assigned = await call(coach, athleteId, "assign", session);
    assert.equal(assigned.status, "assigned");
    assert.equal((await call(athlete, athleteId, "load")).session.track, track);
    await assert.rejects(call(coach, athleteId, "approve", {...review, verifiedMinutes: minutes}), {code: "failed-precondition"});
    await assert.rejects(call(parent, athleteId, "submit", {...session, evidence: "Finished"}), {code: "permission-denied"});

    const submitted = {...session, evidence: "Completed the assigned sequence under Coach supervision."};
    await call(athlete, athleteId, "submit", submitted);
    assert.equal((await call(athlete, athleteId, "submit", submitted)).idempotent, true);
    await call(coach, athleteId, "revision", {...review, feedback: "Describe the final round."});
    assert.equal((await call(athlete, athleteId, "load")).session.feedback, "Describe the final round.");
    await call(athlete, athleteId, "submit", {...submitted, evidence: submitted.evidence + " Finished all rounds."});
    await assert.rejects(call(coach, athleteId, "approve", {...review, verifiedMinutes: minutes}), {code: "failed-precondition"});
    const currentReview = {...review, revision: 2};
    await assert.rejects(call(athlete, athleteId, "approve", {...currentReview, verifiedMinutes: minutes}), {code: "permission-denied"});
    await assert.rejects(call(coach, athleteId, "approve", {...currentReview, verifiedMinutes: 35}), {code: "failed-precondition"});
    await assert.rejects(awardXpAuthoritatively(coach, {uid: athleteId, kind: "STRENGTH",
      meta: {source: "spartan-coach-verification", key: "spartan-session-1"}}), {code: "failed-precondition"});
    assert.equal((await record.get()).data().status, "submitted");

    const outcomes = await Promise.all([0, 1].map(() => call(coach, athleteId,
      "approve", {...currentReview, verifiedMinutes: minutes})));
    assert.equal(outcomes.filter(row => row.idempotent === true).length, 1);
    assert.equal(outcomes.reduce((sum, row) => sum + row.delta, 0), award);
    const completion = (await record.get()).data();
    assert.equal(completion.status, "approved");
    assert.ok((await db.doc(`xpAwardReceipts/${completion.awardReceiptId}`).get()).exists);
    const loaded = await call(parent, athleteId, "load");
    assert.equal(loaded.nextSessionN, 2);
    assert.equal(loaded.lastVerified.status, "approved");
    assert.deepEqual((await lane.get()).data(), old);
    const updated = (await profile.get()).data();
    assert.equal(updated.xpStrength, award);
    assert.equal(updated.xp, track === "f8" ? 50 + award : 50);
  });
}

test("youth stripe gate and session 40 to 41 transition use server state", async () => {
  const id = "F8_LEVEL_TEST";
  const athlete = id + "-auth";
  const profile = db.doc(`athletes/${id}`);
  await profile.set({authUid: athlete, locationId: "north", journey: "ROAD2CHAMPION",
    tier: "T1", progressionTier: "T1", stripeCount: 0, xp: 100, activeRankXp: 100});
  await assert.rejects(call(coach, id, "assign", {sessionN: 1}), {code: "failed-precondition"});
  await profile.update({stripeCount: 1, xp: 400, activeRankXp: 400});
  const records = db.doc(`laneSubmissions/${id}`).collection("spartanSessions");
  await records.doc("progress").set({nextSessionN: 40});
  await call(coach, id, "assign", {sessionN: 40});
  await call(athlete, id, "submit", {sessionN: 40, evidence: "Coach observed the assigned workout."});
  await assert.rejects(call("unassigned-spartan-coach", id, "approve", {
    sessionN: 40, revision: 1, verifiedMinutes: 20,
  }), {code: "permission-denied"});
  await call(coach, id, "approve", {sessionN: 40, revision: 1, verifiedMinutes: 20});
  const state = await call(athlete, id, "load");
  assert.equal(state.nextSessionN, 41);
  assert.equal(state.level, 2);
  assert.equal((await profile.get()).data().tier, "T1");
});
