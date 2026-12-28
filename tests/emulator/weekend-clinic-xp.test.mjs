import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const projectId = "demo-weekend-clinic";
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "") ||
    process.env.GCLOUD_PROJECT !== projectId) throw Error("Local clinic fixture project required");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const db = getFirestore(initializeApp({ projectId }));
const { awardXpAuthoritatively } = require("./lib/services/authoritativeXpService");

for (const date of ["2026-09-05", "2026-09-06"]) {
  test("verified clinic transaction " + date, async t => {
    t.mock.method(Timestamp, "now", () => Timestamp.fromDate(new Date(date + "T18:00:00Z")));
    const uid = "F4_" + randomUUID();
    const athlete = db.doc("athletes/" + uid);
    await db.doc("staff/fixture-coach").set({ role:"coach",status:"active",locationIds:["santa-ynez-valley"] });
    await athlete.set({ uid, trackBase: "F4", tier: "T0", xp: 40, locationId: "santa-ynez-valley", disciplineIds: ["wrestling", "boxing"] });
    const award = (kind, practiceKey, minutes, discipline = "wrestling", extra = {}) =>
      awardXpAuthoritatively("fixture-coach", { uid, kind, amount: 5,
        meta: { source: "coach-verified-practice", practiceKey, sessionDateKey: date,
          durationMinutes: minutes, discipline, hostLocationId: "santa-ynez-valley", ...extra } });
    await assert.rejects(award("WEEKEND_CLINIC", "short", 59), /60_VERIFIED/);
    await assert.rejects(award("WEEKEND_CLINIC", "old", 90, "wrestling", { sessionDateKey: "2026-08-30" }), /CURRENT_PACIFIC_DATE/);
    await assert.rejects(award("WEEKEND_CLINIC", "wrong", 90, "mma"), /NOT_ENROLLED/);
    if (date.endsWith("06")) {
      await assert.rejects(award("ATTENDANCE", "ordinary", 60, "wrestling", { practiceCategory: "weekend-clinic" }), /BLOCKED_SUNDAY/);
    }
    const duplicates = await Promise.all([award("WEEKEND_CLINIC", "morning", 90), award("WEEKEND_CLINIC", "morning", 90)]);
    assert.deepEqual(duplicates.map(result => result.delta).sort((a,b) => a-b), [0,15]);
    await assert.rejects(award("WEEKEND_CLINIC", "second", 60, "boxing"), /DAILY_GRIND/);
    if (date.endsWith("05")) {
      assert.equal((await award("ATTENDANCE", "second", 60, "boxing")).delta, 5);
      await assert.rejects(award("ATTENDANCE", "third", 60), /DAILY_GRIND/);
    }
    assert.equal((await athlete.get()).get("xp"), date.endsWith("05") ? 60 : 55);
  });
}

test("clinic award and roster require approved cross-training in both directions", async t => {
  const date = "2026-09-06";
  t.mock.method(Timestamp, "now", () => Timestamp.fromDate(new Date(date + "T18:00:00Z")));
  const { listWeekendClinicRoster } = require("./lib/services/weekendClinicAccess");
  for (const [home,host] of [["lompoc","santa-ynez-valley"],["santa-ynez-valley","lompoc"]]) {
    const coachUid = "coach-"+randomUUID(), uid="F4_"+randomUUID(), denied="F4_"+randomUUID(), archived="F4_"+randomUUID();
    const actor = {uid:coachUid,role:"coach",staff:{role:"coach",status:"active",locationIds:[host]}};
    await db.doc("staff/"+coachUid).set(actor.staff);
    for (const id of [uid,denied,archived]) await db.doc("athletes/"+id).set({ uid:id, locationId:home, rosterStatus: id===archived?"archived":"current", trackBase:"F4", tier:"T0", xp:40, disciplineIds:["wrestling"]});
    const assignment = id => ({ athleteId:id, homeLocationId:home, hostLocationId:host, status:"active", disciplineIds:["wrestling"], approvedBy:coachUid });
    await db.collection("athleteCrossTrainingAssignments").doc(uid+"_"+host).set(assignment(uid));
    await db.collection("athleteCrossTrainingAssignments").doc(archived+"_"+host).set(assignment(archived));
    const roster = await listWeekendClinicRoster(actor,{hostLocationId:host,discipline:"wrestling"},db,new Date(date+"T18:00:00Z"));
    assert.ok(roster.athletes.some(a=>a.id===uid&&a.attendanceEligibility==="visitor"));
    assert.ok(!roster.athletes.some(a=>[denied,archived].includes(a.id)));
    const request = athleteId => ({uid:athleteId,kind:"WEEKEND_CLINIC",meta:{sessionDateKey:date,practiceKey:"clinic",durationMinutes:90,discipline:"wrestling",hostLocationId:host}});
    await assert.rejects(awardXpAuthoritatively(coachUid,request(denied)), /CLINIC_ATHLETE_NOT_AUTHORIZED/);
    await assert.rejects(awardXpAuthoritatively(coachUid,request(archived)), /ATHLETE_NOT_CURRENT/);
    await assert.rejects(awardXpAuthoritatively(coachUid,{...request(uid),meta:{...request(uid).meta,hostLocationId:home}}), /outside the staff member/);
    assert.equal((await awardXpAuthoritatively(coachUid,request(uid))).delta,15);
    assert.equal((await awardXpAuthoritatively(coachUid,request(uid))).delta,0);
    assert.equal((await db.doc("athletes/"+uid).get()).get("xp"),55);
    assert.equal((await db.doc("athletes/"+denied).get()).get("xp"),40);
    assert.equal((await db.doc("athletes/"+archived).get()).get("xp"),40);
  }
});
