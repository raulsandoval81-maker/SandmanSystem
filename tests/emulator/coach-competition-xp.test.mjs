import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const project = "demo-competition-xp";
if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8081" || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" || process.env.GCLOUD_PROJECT !== project) throw Error("Local Firestore emulator required");
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { awardReceiptKey } = require("./lib/services/authoritativeXpService");
const db = getFirestore(initializeApp({ projectId: project }));
const run = randomUUID();
const local = "http://127.0.0.1";

test("Coach schedule and authenticated XP HTTP entry point", async (t) => {
  const app = require("express")();
  app.use(require("express").json());
  app.post("/xp", require("./lib/modules/xpHttp").xpHttp);
  app.post("/upsertCompetitionEvent", require("./lib/competitions/upsertCompetitionEvent").upsertCompetitionEvent);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => server.close());
  const auth = await fetch(local + ":9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: run + "@example.invalid", password: randomUUID(), returnSecureToken: true }),
  }).then(r => r.json());
  await db.doc("staff/" + auth.localId).set({ role: "coach", status: "active", locationId: "fixture" });
  const call = async (fn, data) => {
    const res = await fetch(local + ":" + server.address().port + "/" + (fn === "xpHttp" ? "xp" : fn), {
      method: "POST", headers: { authorization: "Bearer " + auth.idToken, "content-type": "application/json" },
      body: JSON.stringify({ data }),
    });
    const json = await res.json();
    if (!res.ok) throw Error(JSON.stringify(json));
    return json.result ?? json;
  };
  const schedule = (format, fields = {}) => call("upsertCompetitionEvent", {
    name: (format === "league-round-robin" ? "Mini Tournament " : format + " ") + run,
    competitionFormat: format, disciplineId: "wrestling", programScopes: ["wrestling"],
    startDate: "2026-12-01", seasonYear: 2026, ...fields,
  });
  const quick = { createOnly: true, name: "Quick meet " + run, locationName: "Fixture venue" };
  const concurrentDrafts = await Promise.allSettled([schedule("dual-meet", quick), schedule("dual-meet", quick)]);
  assert.deepEqual(concurrentDrafts.map(r => r.status).sort(), ["fulfilled", "rejected"]);
  const quickResult = concurrentDrafts.find(r => r.status === "fulfilled").value;
  assert.equal(quickResult.publicationStatus, "draft");
  const quickRef = db.doc("events/" + quickResult.eventId);
  const quickBefore = (await quickRef.get()).data();
  await assert.rejects(schedule("dual-meet", { ...quick, locationName: "Should not overwrite" }), /already exists/);
  assert.deepEqual((await quickRef.get()).data(), quickBefore);
  await assert.rejects(schedule("dual-meet", { ...quick, eventId: quickResult.eventId }), /canonical new/);
  await assert.rejects(schedule("regular", quick), /canonical new/);
  const dual = (await schedule("dual-meet")).eventId;
  const league = (await schedule("league-round-robin")).eventId;
  const regular = (await schedule("regular")).eventId;
  await assert.rejects(schedule("league-round-robin", { endDate: "2026-12-02" }), /one-day/);
  const athlete = async (suffix, fields = {}) => {
    const uid = "F4_" + run + suffix;
    await db.doc("athletes/" + uid).set({ uid, tier: "T0", trackBase: "F4", xp: 40,
      xpDaily: 20, stripeCount: 0, locationId: "fixture", discipline: "wrestling", ...fields });
    return uid;
  };
  const award = (uid, id, kind, outcome, meta = {}) => call("xpHttp", { uid, kind: "ARENA/" + kind,
    meta: { tournamentId: id, eventId: id, outcome, ...meta } });
  const xp = async uid => (await db.doc("athletes/" + uid).get()).data().xp;
  for (const result of ["show", "loss", "no-match", "forfeit", "win"]) {
    const uid = await athlete(result);
    await assert.rejects(award(uid, dual, "DUAL_WRESTLED_WIN", "wrestled-win"), /prior participation/);
    const base = () => award(uid, dual, "DUAL_READY", result === "forfeit" ? "forfeit" : "ready");
    const concurrent = await Promise.all([base(), base()]);
    assert.deepEqual(concurrent.map(r => r.delta).sort(), [0, 5]);
    if (result === "forfeit") await assert.rejects(award(uid, dual, "DUAL_WRESTLED_WIN", "wrestled-win"), /forfeit/);
    if (result === "win") {
      assert.equal((await award(uid, dual, "DUAL_WRESTLED_WIN", "wrestled-win")).delta, 5);
      assert.equal((await award(uid, dual, "DUAL_WRESTLED_WIN", "wrestled-win")).delta, 0);
    }
    assert.equal(await xp(uid), result === "win" ? 50 : 45);
    await assert.rejects(award(uid, dual, "BATTLE", "win"), /scheduled competition format/);
  }
  const uid = await athlete("league");
  await assert.rejects(award(uid, league, "LEAGUE_WRESTLED", "warmup"), /confirm/);
  assert.equal((await award(uid, league, "LEAGUE_WRESTLED", "wrestled")).delta, 10);
  assert.equal((await award(uid, league, "LEAGUE_WRESTLED", "wrestled")).delta, 0);
  await assert.rejects(award(uid, league, "PODIUM", "win"), /format/);
  await assert.rejects(award(uid, league, "WEEKEND_BATTLE", "win", { eventId: regular }), /identities/);
  assert.equal((await award(uid, regular, "WEEKEND_BATTLE", "wrestled")).delta, 15);
  assert.equal((await db.doc("athletes/" + uid).get()).data().xpDaily, 20);
  const legacy = await athlete("historical", { xp: 55 });
  const receipt = db.doc("xpAwardReceipts/" + awardReceiptKey(legacy, "arena:" + dual + ":PARTICIPATION"));
  await receipt.set({ kind: "ARENA/BATTLE", source: "duel-arena" });
  await assert.rejects(award(legacy, dual, "DUAL_READY", "ready"), /Prior competition credit/);
  assert.equal(await xp(legacy), 55);
  assert.deepEqual((await receipt.get()).data(), { kind: "ARENA/BATTLE", source: "duel-arena" });
  const conduct = await athlete("conduct");
  assert.equal((await award(conduct, dual, "SPORTSMANSHIP", undefined, { source: "duel-arena" })).delta, -5);
  assert.equal((await award(conduct, dual, "DUAL_READY", "ready")).delta, 5);
  assert.equal((await award(conduct, dual, "DUAL_WRESTLED_WIN", "wrestled-win")).delta, 5);
  assert.equal((await award(conduct, dual, "SPORTSMANSHIP", undefined, { source: "duel-arena" })).delta, 0);
  assert.equal((await award(conduct, dual, "STYLEIQ", undefined, { matchIq: "bull", source: "duel-arena" })).delta, 5);
  assert.equal((await award(conduct, league, "LEAGUE_WRESTLED", "wrestled")).delta, 10);
  assert.equal((await award(conduct, league, "SPORTSMANSHIP", undefined, { source: "duel-arena" })).delta, -5);
  await assert.rejects(award(conduct, league, "STYLEIQ", undefined, { matchIq: "bull", source: "duel-arena" }), /format/);
  const other = await athlete("other", { locationId: "elsewhere" });
  await assert.rejects(award(other, league, "LEAGUE_WRESTLED", "wrestled"), /scope/);
});
