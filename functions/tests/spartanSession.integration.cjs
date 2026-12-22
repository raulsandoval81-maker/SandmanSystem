const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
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
before(() => db.doc("spartanDeliverySettings/system").delete());
after(() => deleteApp(app));

test("coach cadence exceptions are audited, isolated, reversible, and preserve active work", async () => {
  const athleteId = "F8_CADENCE_FIXTURE";
  const secondId = "F8_CADENCE_UNAFFECTED";
  const profile = db.doc(`athletes/${athleteId}`);
  const second = db.doc(`athletes/${secondId}`);
  const records = db.doc(`laneSubmissions/${athleteId}`).collection("spartanSessions");
  const secondRecords = db.doc(`laneSubmissions/${secondId}`).collection("spartanSessions");
  const schedule = records.doc("scheduleOverride");
  const open = {status:"assigned",track:"f8",sessionN:1,assignedBy:"scheduled-delivery"};
  const pendingRevision = {status:"needs_revision",track:"f8",sessionN:1,feedback:"Keep the original revision open."};
  await profile.set({authUid:`${athleteId}-auth`,locationId:"north",journey:"ROAD2CHAMPION",
    tier:"T2",progressionTier:"T2",primaryDiscipline:"wrestling",stripeCount:2});
  await second.set({authUid:`${secondId}-auth`,locationId:"north",journey:"ROAD2CHAMPION",
    tier:"T2",progressionTier:"T2",primaryDiscipline:"wrestling",stripeCount:2});
  await db.doc(`staff/${coach}`).set({role:"coach",status:"active",locationIds:["north"]});
  await db.doc("staff/unassigned-spartan-coach").set({role:"coach",status:"active",locationIds:["south"]});
  await db.doc("spartanDeliverySettings/system").set({enabled:true,enabledAt:Date.now()-86400000,
    calendars:{f8:["Tue","Thu"],f4:["Mon","Tue","Thu","Fri"]}});
  await records.doc("1").set(open);
  const legacySchedule = {kind:"custom",days:["Tue","Thu"],paused:false,effectiveAt:Date.now()-86400000};
  await schedule.set(legacySchedule);
  await secondRecords.doc("1").set(pendingRevision);
  await db.doc(`laneSubmissions/${athleteId}`).set({HON001:{lane:"honor",status:"pending",body:"Keep Honor independent."}});

  assert.deepEqual((await call(coach,athleteId,"coach-schedule")).programDefault,["Tue","Thu"]);
  await assert.rejects(call("unassigned-spartan-coach",athleteId,"coach-schedule",{
    schedule:{kind:"custom",days:["Mon","Wed","Fri"]},reason:"Family transportation exception",
  }),{code:"permission-denied"});
  const endsAt = Date.now()+86400000;
  const three = await call(coach,athleteId,"coach-schedule",{
    schedule:{kind:"custom",days:["Mon","Wed","Fri"],endsAt},reason:"Family transportation exception",
  });
  assert.deepEqual(three.schedule.days,["Mon","Wed","Fri"]);
  const sameFrequency = await call(coach,athleteId,"coach-schedule",{
    schedule:{kind:"custom",days:["Tue","Thu","Sat"]},reason:"Move the same three weekly sessions",
  });
  assert.deepEqual(sameFrequency.schedule.days,["Tue","Thu","Sat"]);
  const reloaded = (await call(coach,athleteId,"coach-schedule")).schedule;
  assert.deepEqual(reloaded.days, sameFrequency.schedule.days);
  assert.equal(reloaded.endsAt, undefined, "Replacing a temporary cadence with a permanent one clears its stored end date");
  const persisted = await schedule.get();
  for (const [key,value] of Object.entries(legacySchedule)) assert.deepEqual(persisted.get(key),value);
  const audit = (await schedule.collection("changes").get()).docs.map(doc=>doc.data());
  assert.equal(audit.find(change=>change.reason==="Family transportation exception").next.endsAt,endsAt);
  assert.equal(audit.find(change=>change.reason==="Move the same three weekly sessions").previous.endsAt,endsAt);
  const restored = await call(coach,athleteId,"coach-schedule",{
    schedule:{kind:"default"},reason:"Athlete can resume the program cadence",
  });
  assert.equal(restored.schedule,null);
  assert.equal((await schedule.get()).get("spartan.kind"),"default");
  assert.equal((await schedule.collection("changes").get()).size,3);
  assert.deepEqual((await records.doc("1").get()).data(),open);
  assert.deepEqual((await secondRecords.doc("1").get()).data(),pendingRevision);
  assert.equal((await secondRecords.doc("scheduleOverride").get()).exists,false);
  assert.equal((await db.doc(`laneSubmissions/${athleteId}`).get()).get("HON001.body"),"Keep Honor independent.");
  await assert.rejects(call(coach,athleteId,"coach-schedule",{
    schedule:{kind:"custom",days:["Mon","Tue","Wed","Thu"]},reason:"Too many youth sessions",
  }),{code:"invalid-argument",message:"Youth Spartan allows 1–3 sessions per week."});
  await db.doc("spartanDeliverySettings/system").delete();
});

for (const [athleteId, journey, track, minutes, award] of [
  ["F8_SYNTHETIC", "ROAD2CHAMPION", "f8", 30, 5],
  ["F4_SYNTHETIC", "PATH2LEGEND", "f4", 45, 5],
  ["Q2M_SYNTHETIC", "QUEST2MASTERY", "f4", 25, 5],
]) {
  test(`${journey}: authoritative assignment, revision, replay and exactly-once Strength XP`, async () => {
    const athlete = athleteId + "-auth";
    const parent = athleteId + "-parent";
    const profile = db.doc(`athletes/${athleteId}`);
    const lane = db.doc(`laneSubmissions/${athleteId}`);
    const record = lane.collection("spartanSessions").doc("1");
    await profile.set({authUid: athlete, parentUid: parent, locationId: "north",
      ...(track === "f8" ? {age: 9} : {}), journey, tier: "T2", progressionTier: "T2", activeRankXp: 50, xp: 50, xpStrength: 0});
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
    await call(athlete, athleteId, "submit", {...submitted, revision: 1, evidence: submitted.evidence + " Finished all rounds."});
    await assert.rejects(call(coach, athleteId, "approve", {...review, verifiedMinutes: minutes}), {code: "failed-precondition"});
    const currentReview = {...review, revision: 2};
    await assert.rejects(call(athlete, athleteId, "approve", {...currentReview, verifiedMinutes: minutes}), {code: "permission-denied"});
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
    tier: "T1", progressionTier: "T1", stripeCount: 1, xp: 400, activeRankXp: 400});
  await assert.rejects(call(coach, id, "assign", {sessionN: 1}), {
    code: "failed-precondition", message: "Remote Strength: Confirm age with Coach.",
  });
  await profile.update({age: 8, stripeCount: 0, xp: 100, activeRankXp: 100});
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

for (const [track, journey, prefix] of [
  ["f8", "ROAD2CHAMPION", "F8"], ["f4", "PATH2LEGEND", "F4"], ["f4", "QUEST2MASTERY", "Q2M"],
]) {
  test(`${journey}: a revision reopens the prior workout without consuming the scheduled drop`, async () => {
    const athleteId = `${prefix}_REVISION_FIXTURE`;
    const athlete = `${athleteId}-auth`;
    const profile = db.doc(`athletes/${athleteId}`);
    const records = db.doc(`laneSubmissions/${athleteId}`).collection("spartanSessions");
    const policy = db.doc("spartanDeliverySettings/system");
    await profile.set({ authUid: athlete, locationId: "north", journey, tier: "T2", progressionTier: "T2",
      ...(track === "f8" ? {age: 9} : {}), primaryDiscipline: "wrestling", stripeCount: 2, activeRankXp: 50, xp: 50, xpStrength: 0 });
    await db.doc(`staff/${coach}`).set({ role: "coach", status: "active", locationIds: ["north"] });
    await policy.set({ enabled: true, enabledAt: Date.now() - 14 * 86400000 });
    try {
      if (journey === "QUEST2MASTERY") {
        const incompatible = "F4_CONFLICTING_ADULT_FIXTURE";
        await db.doc(`athletes/${incompatible}`).set({ authUid: athlete, journey });
        await assert.rejects(call(athlete, incompatible, "delivery"), {
          code: "failed-precondition", message: "AMBIGUOUS_ATHLETE_PROGRAM",
        });
        await assert.rejects(call("not-the-owner", athleteId, "delivery"), { code: "permission-denied" });
        assert.deepEqual((await call(athlete, athleteId, "delivery-calendar")).days, ["Mon", "Tue", "Thu", "Fri"]);
        await profile.update({ stripeCount: 0 });
        assert.equal((await call(athlete, athleteId, "delivery", { open: true })).delivery.state, "locked");
        assert.equal((await records.doc("1").get()).exists, false);
        await profile.update({ stripeCount: 2, rosterStatus: "suspended" });
        assert.equal((await call(athlete, athleteId, "delivery", { open: true })).delivery.state, "locked");
        await profile.update({ rosterStatus: "active" });
      }
      const first = await call(athlete, athleteId, "delivery", { open: true });
      assert.equal(first.session.sessionN, 1);
      const original = { sessionN: 1, evidence: "Original round results" };
      await call(athlete, athleteId, "submit", original);
      const tomorrow = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/Los_Angeles" })
        .format(new Date(Date.now() + 86400000));
      const schedule = await call(coach, athleteId, "coach-schedule", {
        schedule: { kind: "custom", days: [tomorrow] }, reason: "Synthetic revision timing check",
      });
      const scheduled = await call(athlete, athleteId, "delivery");
      assert.equal(scheduled.nextSessionN, 2);
      assert.equal(scheduled.delivery.state, "scheduled");
      const cursor = (await records.doc("deliveryProgress").get()).data();
      const assignment = (await records.doc("1").get()).data();
      if (track === "f8") {
        await records.doc("1").update({ firstSubmittedAt: FieldValue.delete() });
      }

      await call(coach, athleteId, "revision", { sessionN: 1, revision: 1, feedback: "Explain round one." });
      const reopen = await call(athlete, athleteId, "delivery", { open: true });
      assert.equal(reopen.revisionSession.sessionN, 1);
      assert.equal(reopen.revisionSession.track, track);
      assert.equal(reopen.revisionSession.evidence, original.evidence);
      assert.equal(reopen.revisionSession.feedback, "Explain round one.");
      assert.deepEqual(reopen.delivery, scheduled.delivery);
      assert.equal((await records.doc("2").get()).exists, false);
      await assert.rejects(call(athlete, athleteId, "submit", original), { code: "failed-precondition" });
      await assert.rejects(call(athlete, athleteId, "submit", { sessionN: 2, evidence: "Too early" }), { code: "failed-precondition" });
      const corrected = { ...original, revision: 1, evidence: "Corrected round results" };
      const attempts = await Promise.all([call(athlete, athleteId, "submit", corrected), call(athlete, athleteId, "submit", corrected)]);
      assert.ok(attempts.every(result => result.revision === 2));
      assert.equal(attempts.filter(result => result.idempotent).length, 1);

      const archived = await records.doc("1").collection("revisions").get();
      assert.equal(archived.size, 1);
      assert.equal(archived.docs[0].get("evidence"), original.evidence);
      assert.equal(archived.docs[0].get("feedback"), "Explain round one.");
      assert.equal(archived.docs[0].get("reviewedBy"), coach);
      const saved = (await records.doc("1").get()).data();
      assert.equal(saved.evidence, corrected.evidence);
      assert.deepEqual(saved.firstSubmittedAt, assignment.firstSubmittedAt);
      assert.deepEqual((await records.doc("deliveryProgress").get()).data(), cursor);
      assert.deepEqual((await call(coach, athleteId, "coach-schedule")).schedule, schedule.schedule);
      const resumed = await call(athlete, athleteId, "delivery", { open: true });
      assert.deepEqual(resumed.delivery, scheduled.delivery);
      assert.equal(resumed.revisionSession, null);
      assert.equal((await records.doc("2").get()).exists, false);
      assert.equal((await profile.get()).get("xpStrength"), 0);
      await assert.rejects(call(athlete, athleteId, "approve", { sessionN: 1, revision: 2, verifiedMinutes: 25 }),
        { code: "permission-denied" });
    } finally {
      await policy.delete();
    }
  });
}
