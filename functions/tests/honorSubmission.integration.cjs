const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { spartanSessionCall } = require("../lib/modules/athlete/spartanSessionCall");

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "")) {
  throw new Error("Honor acceptance requires an isolated Firestore emulator.");
}
const app = initializeApp({ projectId: "demo-sandman-honor-1129" });
const db = getFirestore(app);
after(() => deleteApp(app));

test("Honor opens once, survives pause, rejects an outsider and preserves revised evidence", async () => {
  const athleteId = "F4_SYNTHETIC_HONOR", uid = "synthetic-honor-owner", key = "HON-001";
  const root = db.doc(`laneSubmissions/${athleteId}`);
  const call = (action, extra = {}, caller = uid) => spartanSessionCall.run({
    auth: { uid: caller, token: { firebase: { sign_in_provider: "password" } } },
    data: { action, athleteId, key, ...extra },
  });
  await db.doc(`athletes/${athleteId}`).set({ authUid: uid, tier: "T1", stripeCount: 2, profileType: "teen" });
  await db.doc("spartanDeliverySettings/system").set({ enabled: true, enabledAt: Date.now() - 8 * 86400000 });
  await assert.rejects(call("honor-open", {}, "synthetic-outsider"), { code: "permission-denied" });
  await assert.rejects(call("honor-submit", { body: "A reflection", revision: 0 }), { code: "failed-precondition" });
  const openings = await Promise.all([call("honor-open"), call("honor-open")]);
  assert.ok(openings.every(row => row.key === key && row.revision === 0));
  await root.collection("spartanSessions").doc("scheduleOverride").set({ kind: "paused", effectiveAt: Date.now() });
  assert.equal((await call("honor-open")).key, key);
  const submission = { body: "A reflection", revision: 0 };
  const attempts = await Promise.all([call("honor-submit", submission), call("honor-submit", submission)]);
  assert.deepEqual(attempts.map(row => row.duplicate).sort(), [false, true]);
  await assert.rejects(call("honor-submit", { body: "Overwrite pending", revision: 1 }), { code: "failed-precondition" });
  assert.equal((await root.get()).get(key).body, submission.body);
  await root.update({ [`${key}.status`]: "needs_revision", [`${key}.coachNote`]: "Add context." });
  await call("honor-submit", { body: "Revised reflection", revision: 1 });
  const previous = await root.collection("honorRevisions").doc(`${key}-1`).get();
  assert.equal(previous.get("body"), submission.body);
  assert.equal(previous.get("coachNote"), "Add context.");
  const revised = (await root.get()).get(key);
  assert.equal(revised.status, "pending");
  assert.equal(revised.awardedXp, undefined);
});

test("Youth Honor uses its established gate and keeps a pending prior session across the next drop", async () => {
  const athleteId = "F8_SYNTHETIC_HONOR", uid = "synthetic-youth-owner";
  const athlete = db.doc(`athletes/${athleteId}`);
  const root = db.doc(`laneSubmissions/${athleteId}`);
  const call = (action, key, fields = {}) => spartanSessionCall.run({
    auth: { uid, token: { firebase: { sign_in_provider: "password" } } },
    data: { action, athleteId, key, ...fields },
  });
  await athlete.set({ authUid: uid, tier: "T1", stripeCount: 2, profileType: "youth" });
  await assert.rejects(call("honor-open", "HON-001"), { code: "permission-denied" });
  // Missing age stays denied. At age eight, Honor starts at Prospect Stripe 2.
  await athlete.update({ age: 8, stripeCount: 1 });
  await assert.rejects(call("honor-open", "HON-001"), { code: "permission-denied" });
  await athlete.update({ stripeCount: 2 });
  await db.doc("spartanDeliverySettings/system").set({ enabled: true, enabledAt: Date.now() - 8 * 86400000 });
  await assert.rejects(call("honor-open", "HON-002"), { code: "failed-precondition" });
  await root.set({ "HON-001": {
    lane: "honor", status: "pending", body: "Prior synthetic evidence",
    firstSubmittedAt: Date.now() - 7 * 86400000,
  } });
  assert.equal((await call("honor-open", "HON-002")).key, "HON-002");
  await call("honor-submit", "HON-002", { body: "Next synthetic evidence", revision: 0 });
  const saved = (await root.get()).data();
  assert.equal(saved["HON-001"].status, "pending");
  assert.equal(saved["HON-001"].body, "Prior synthetic evidence");
  assert.equal(saved["HON-002"].status, "pending");
  assert.equal(saved["HON-002"].awardedXp, undefined);
});
