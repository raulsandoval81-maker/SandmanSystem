const assert = require("node:assert/strict");
const { test, after } = require("node:test");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { Timestamp, getFirestore } = require("firebase-admin/firestore");
if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8081") throw new Error("Isolated emulator required.");
const app = initializeApp({ projectId: "sandman-combat-staging" });
const db = getFirestore(app);
const {
  autoAwardStagingSpartan, autoAwardStagingIron, autoAwardStagingHonor,
  verifySpartanStrengthXp, awardXpAuthoritatively,
} = require("../lib/services/authoritativeXpService.js");
const { spartanSessionCall } = require("../lib/modules/athlete/spartanSessionCall.js");
const { stagingSessionAutoAwards } = require("../lib/modules/athlete/stagingSessionAutoAwards.js");
const hour = 60 * 60 * 1000;
const submitted = Date.UTC(2026, 11, 15, 0, 1);
const cutoff = submitted + 20 * hour;
const previousCheck = Date.UTC(2026, 11, 15, 20);
const nextCheck = previousCheck + 4 * hour;
const coach = "xp24-coach";
const programs = ["spartan", "iron", "honor"];
const scenarios = ["untouched", "revision", "race", "immediate"];
const idFor = (program, scenario) => `F4_XP24_${program}_${scenario}`;
const honorKey = "HON-001";
const ironKey = "2026-12-15_1100";
const due = Timestamp.fromMillis(submitted);
after(() => deleteApp(app));

async function fixture(program, scenario) {
  const id = idFor(program, scenario);
  await db.doc(`athletes/${id}`).set({authUid:id, synthetic:true, locationId:"north",
    journey:"PATH2LEGEND", tier:"T2", progressionTier:"T2", stripeCount:2, activeRankXp:80, xp:80});
  const ref = db.doc(`laneSubmissions/${id}`);
  if (program === "spartan") {
    await ref.collection("spartanSessions").doc("1").set({status:"submitted", track:"f4",
      sessionN:1, revision:1, evidence:"Completed the assigned workout.", submittedBy:id, submittedAt:due});
  } else if (program === "honor") {
    await ref.set({[honorKey]: {status:"pending", lane:"honor", athleteUid:id,
      body:"I helped a teammate today.", submittedAt:due, submissionRevision:1}});
  } else {
    const entry = {status:"pending", lane:"strength", kind:"iron", phase:"inseason", day:1,
      completedPrescribedWork:true, setsCompleted:3, repsCompleted:15, topSetReps:5, topSetWeight:50,
      topMovement:"Squat", note:"Finished the work.", submittedAt:due};
    await ref.set({strength_iron_logs:{[ironKey]:entry}, strength_iron_latest:entry});
  }
  if (scenario === "revision") {
    if (program === "spartan") {
      await spartanSessionCall.run({auth:{uid:coach,token:{firebase:{sign_in_provider:"password"}}},
        data:{action:"revision", athleteId:id, sessionN:1, revision:1, feedback:"Add workout details."}});
    } else {
      const path = program === "iron" ? `strength_iron_logs.${ironKey}` : honorKey;
      await ref.update({[`${path}.status`]:"needs_revision"});
    }
  }
  return id;
}

const timer = (program, id) => program === "spartan" ? autoAwardStagingSpartan(id, 1, 1)
  : program === "iron" ? autoAwardStagingIron(id, ironKey, submitted)
  : autoAwardStagingHonor(id, honorKey, submitted);
const manual = (program, id) => program === "spartan" ? verifySpartanStrengthXp(coach, id, 1, 1)
  : awardXpAuthoritatively(coach, {uid:id, kind:program === "honor" ? "HONOR" : "STRENGTH", amount:10,
      meta:{source:program === "honor" ? "honor_lane_review" : "lane-review",
        key:program === "honor" ? honorKey : `iron-log-${ironKey}`}});

test("all three programs: four-hour timer, revision hold and cutoff race use one receipt", async (t) => {
  assert.equal(stagingSessionAutoAwards.__endpoint.scheduleTrigger.schedule, "0 */4 * * *");
  assert.equal(stagingSessionAutoAwards.__endpoint.scheduleTrigger.timeZone, "Etc/UTC");
  let clock = previousCheck;
  t.mock.method(Timestamp, "now", () => Timestamp.fromMillis(clock));
  await db.doc(`staff/${coach}`).set({role:"coach",status:"active",locationIds:["north"]});
  const ids = programs.flatMap(program => scenarios.map(scenario => idFor(program, scenario)));
  await db.doc("sessionAutoAwardSettings/staging").set({enabled:true, syntheticAthleteIds:ids,
    enabledSince:Timestamp.fromMillis(submitted - 1)});
  for (const program of programs) for (const scenario of scenarios) await fixture(program, scenario);
  await stagingSessionAutoAwards.run({});
  for (const program of programs) {
    await assert.rejects(timer(program, idFor(program, "untouched")), { code: "failed-precondition" });
  }
  assert.equal((await db.collection("xpAwardReceipts").get()).size, 0);

  for (const program of programs) {
    const immediate = await manual(program, idFor(program, "immediate"));
    assert.equal(immediate.delta, program === "spartan" ? 5 : 10);
  }

  clock = cutoff;
  for (const program of programs) {
    const id = idFor(program, "race");
    const results = await Promise.all([timer(program,id), manual(program,id)]);
    assert.equal(results.filter(result => result.delta > 0).length, 1);
  }
  clock = nextCheck;
  await stagingSessionAutoAwards.run({});
  await stagingSessionAutoAwards.run({});
  for (const program of programs) for (const scenario of scenarios) {
    const id = idFor(program, scenario);
    const receipts = (await db.collection("xpAwardReceipts").where("uid","==",id).get()).docs.map(doc => doc.data());
    assert.equal(receipts.length, scenario === "revision" ? 0 : 1, `${program} ${scenario}`);
    if (!receipts.length) continue;
    const { sessionAwardMode, result } = receipts[0];
    assert.ok(["automatic","coach"].includes(sessionAwardMode));
    const amount = program === "iron" || (program === "honor" && sessionAwardMode === "coach") ? 10 : 5;
    assert.equal(result.delta, amount);
    if (scenario === "untouched") {
      assert.equal(sessionAwardMode, "automatic");
      assert.equal(receipts[0].createdAt.toMillis(), nextCheck);
    }
    if (scenario === "immediate") assert.equal(sessionAwardMode, "coach");
  }
  assert.equal((await db.doc(`laneSubmissions/${idFor("honor","untouched")}`).get()).get(honorKey).body,
    "I helped a teammate today.");
});
