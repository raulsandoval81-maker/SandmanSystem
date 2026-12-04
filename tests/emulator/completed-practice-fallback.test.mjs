import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { after, before } from "node:test";
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.SANDMAN_TEST_BUILD_DIR) throw new Error("Isolated Firestore emulator and temporary build required.");

const require = createRequire(import.meta.url);
const admin = require("../../functions/node_modules/firebase-admin");
const projectId = process.env.GCLOUD_PROJECT || "demo-sandman-completed";
admin.initializeApp({ projectId });
const db = admin.firestore();
const practice = require(process.env.SANDMAN_TEST_BUILD_DIR + "/practice/practiceSessions.js");
const { awardReceiptKey, practiceDayStateKey } = require(process.env.SANDMAN_TEST_BUILD_DIR + "/services/authoritativeXpService.js");
const date = "2026-09-24";
const input = { entryMode: "after-the-fact", sessionDateKey: date, locationId: "santa-ynez-valley",
  discipline: "wrestling", program: "youth-z2h-wrestling", practiceKey: "daily-grind", roomId: "mat-1",
  durationMinutes: 45 };
const call = (fn, data, uid = "fallback-fixture") => fn.run({ auth: { uid, token: {} }, data, rawRequest: {} });
const actor = "fallback-fixture";
const athlete = "F8_FALLBACK_FIXTURE";
const second = "F8_FALLBACK_REVIEW";
let practiceId;
before(async () => {
  await Promise.all([
    db.doc("staff/" + actor).set({ role: "coach", status: "active", locationIds: ["santa-ynez-valley"] }),
    db.doc("staff/other-fixture").set({ role: "coach", status: "active", locationIds: ["lompoc"] }),
    db.doc("athletes/" + athlete).set({ fullName: "Fixture A", locationId: "santa-ynez-valley", rosterStatus: "current",
      journey: "Z2H", disciplineIds: ["wrestling"], tier: "T0", xp: 385, decay: {state: "DECAY_ACTIVE"},
      lastAttendanceAt: admin.firestore.Timestamp.fromDate(new Date("2026-09-30T12:00:00Z")) }),
    db.doc("athletes/" + second).set({ fullName: "Fixture B", locationId: "santa-ynez-valley", rosterStatus: "current",
      journey: "Z2H", disciplineIds: ["wrestling"], tier: "T0", xp: 200, decay: {state: "CLEAR"} }),
  ]);
});
after(() => admin.app().delete());

test("lookup is location scoped, read-only, and rejects ambiguous duplicate creation", async () => {
  await assert.rejects(() => call(practice.recordCompletedPractice, {...input, lookupOnly:true}, "other-fixture"), /authorized scope/);
  const empty = await call(practice.recordCompletedPractice, {...input, lookupOnly:true});
  assert.deepEqual(empty.candidates, []);
  assert.equal((await db.collection("practiceSessions").get()).size, 0);
  const record = await call(practice.recordCompletedPractice, input);
  practiceId = record.practiceId;
  const candidates = (await call(practice.recordCompletedPractice, {...input, lookupOnly:true})).candidates;
  assert.equal(candidates[0].practiceId, practiceId);
  assert.equal(candidates[0].durationMinutes, 45);
  assert.equal((await call(practice.recordCompletedPractice, input)).practiceId, practiceId);
  await assert.rejects(() => call(practice.recordCompletedPractice, {...input, practiceKey:"duplicate"}), /practice may already exist/i);
  assert.equal((await db.collection("liveSessions").get()).size, 0);
});

test("saving historical attendance does not set today's attendance, clear recovery, or award XP", async () => {
  assert.ok(practiceId);
  const saved = await call(practice.finalizePracticeAttendance, {practiceId, presentIds:[athlete,second]});
  assert.equal(saved.status, "finalized");
  const a = (await db.doc("athletes/"+athlete).get()).data();
  assert.equal(a.lastAttendanceAt.toDate().toISOString(), "2026-09-30T12:00:00.000Z");
  assert.equal(a.decay.state, "DECAY_ACTIVE");
  assert.equal(a.xp, 385);
  assert.equal((await db.collection("xpLogs").get()).size, 0);
  const persisted = (await db.doc("attendance_sessions/"+practiceId).get()).data();
  assert.equal(persisted.sessionDateKey, date);
  assert.deepEqual(persisted.checkedInIds, []);
  assert.deepEqual(persisted.presentIds, [athlete, second]);
});

test("the review identifies an exact prior award and an ambiguous same-day credit", async () => {
  await db.doc("xpAwardReceipts/" + awardReceiptKey(athlete, "coach-practice:"+actor+":"+date+":wrestling:daily-grind"))
    .set({ result:{ ok:true, amount:5 } });
  await db.doc("f8PracticeDayState/" + practiceDayStateKey(second,date,"wrestling")).set({ count:1 });
  const result = await call(practice.getPracticeAttendanceReview, {practiceId,includeXpStatus:true});
  assert.deepEqual(result.xpStatus, {[athlete]:"standalone",[second]:"review"});
});

test("a same-day verified return records attendance, clears recovery, and stays at zero XP", async () => {
  const dayParts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  const current = [dayParts.year, dayParts.month, dayParts.day].join("-");
  const live = await call(practice.recordCompletedPractice, {...input, sessionDateKey:current, practiceKey:"return-fixture"});
  await call(practice.finalizePracticeAttendance,{practiceId:live.practiceId,presentIds:[athlete]});
  const a = (await db.doc("athletes/"+athlete).get()).data();
  assert.equal(a.decay.state,"CLEAR");
  assert.equal(a.decay.recoveryCompletedAttendanceSessionId,live.practiceId);
  assert.equal(a.xp,385);
  assert.equal((await db.collection("xpLogs").get()).size,0);
  const review = await call(practice.getPracticeAttendanceReview,{practiceId:live.practiceId,includeXpStatus:true});
  assert.equal(review.xpStatus[athlete],"recovery");
});
