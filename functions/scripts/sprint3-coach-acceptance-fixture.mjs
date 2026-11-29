import assert from "node:assert/strict";
import { Firestore } from "@google-cloud/firestore";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { verifyStagingBoundary } from "../../scripts/staging/verify-staging-boundary.mjs";
import { commitSyntheticManifestTransaction } from "./staging-seed-safety.mjs";

const project = "sandman-combat-staging";
const practiceId = "staging-sprint3-group-skill-acceptance-v1";
const coachUid = "staging-coach-wrestling";
const locationId = "santa-ynez-valley";
const athleteIds = ["staging-athlete-beginner", "staging-athlete-intermediate", "staging-athlete-advanced"];
const discipline = "wrestling";
const card = { groupId: "skillgroup", cardId: "doubleleg", blockId: "technique",
  familyId: "double_leg", discipline, title: "Double leg", athleteIds };
const outcomes = ["LEARNED", "MASTERED"];
const mode = process.argv[2];
assert(["prepare", "verify"].includes(mode));
assert.equal(process.env.GITHUB_REPOSITORY, "raulsandoval81-maker/SandmanSystem");
assert.equal(process.env.GITHUB_WORKFLOW_REF,
  "raulsandoval81-maker/SandmanSystem/.github/workflows/seed-mixed-journey-staging-roster.yml@refs/heads/main");
assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
assert.equal(process.env.SPRINT3_FIXTURE_APPROVAL, "SEED-AND-ACCEPT-SPRINT3-SYNTHETIC-PRACTICE");
assert.equal((await verifyStagingBoundary()).projectId, project);

const db = new Firestore({ projectId: project });
const practice = `practiceSessions/${practiceId}`;
const rosterRefs = athleteIds.map(id => db.doc(`athletes/${id}`));
const digest = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const evidence = suffix => db.doc(`${practice}/${suffix}`);
const receiptPath = "sprint3-practice-fixture.json";
const snapshots = await db.getAll(db.doc("staff/" + coachUid), ...rosterRefs);
const [coach, ...athletes] = snapshots;
assert(coach.exists && coach.get("synthetic") === true && coach.get("status") === "active"
  && coach.get("role") === "coach" && coach.get("locationIds")?.includes(locationId), "Synthetic Coach scope differs");
assert(athletes.every(a => a.exists && a.get("synthetic") === true && a.get("locationId") === locationId
  && String(a.get("rosterStatus") || "current").toLowerCase() === "current"), "Synthetic athlete roster differs");
const athleteDigests = athletes.map(a => digest(a.data()));
const receiptRef = evidence("groupSkillConfirmations/skillgroup__wrestling__double_leg");
const skillRefs = athleteIds.map(id => evidence(`athletes/${id}/verifiedSkills/wrestling__double_leg`));

if (mode === "prepare") {
  const writes = new Map([
    [practice, { practiceId, coachUid, locationId, academyId: "staging-academy", discipline, status: "closed",
      sessionMemory: { plannedCards: [card], workedCards: [card] } }],
    [`attendance_sessions/${practiceId}`, { practiceId, discipline, status: "finalized", finalized: true,
      presentIds: athleteIds }],
    ...athleteIds.map(athleteId => [`${practice}/athletes/${athleteId}`, {
      practiceId, athleteId, discipline, attendance: { status: "present" }, workedCards: [card],
    }]),
  ].map(([path, data]) => [path, { ...data, synthetic: true }]));
  const current = await db.getAll(...[...writes.keys()].map(path => db.doc(path)));
  if (current.every(s => !s.exists)) {
    assert((await db.getAll(receiptRef, ...skillRefs)).every(s => !s.exists), "Fixture evidence already exists without its parent");
    await commitSyntheticManifestTransaction(db, writes, { createOnly: true });
  } else {
    assert(current.every(s => s.exists && isDeepStrictEqual(s.data(), writes.get(s.ref.path))),
      "Existing fixture differs; no records were overwritten");
  }
  writeFileSync(receiptPath, JSON.stringify({ practiceId, athleteDigests }) + "\n", { mode: 0o600 });
  console.log(JSON.stringify({ practiceId, status: "PREPARED", project }));
} else {
  const before = JSON.parse(readFileSync(receiptPath, "utf8"));
  assert.equal(before.practiceId, practiceId);
  assert.deepEqual(athleteDigests, before.athleteDigests, "An athlete record changed during acceptance");
  const [receipt, first, second, excluded] = await db.getAll(receiptRef, ...skillRefs);
  assert(receipt.exists && receipt.get("coachUid") === coachUid && receipt.get("practiceId") === practiceId,
    "Expected protected group receipt is absent");
  const observations = Object.fromEntries(receipt.get("observations").map(row => [row.athleteId, row.state]));
  assert.deepEqual(observations, Object.fromEntries(athleteIds.slice(0, 2).map((id, i) => [id, outcomes[i]])));
  assert([first, second].every((doc, i) => doc.get("state") === outcomes[i]
    && doc.get("groupConfirmationId") === receipt.id) && !excluded.exists,
    "Individual evidence or exclusion differs");
  writeFileSync("sprint3-practice-acceptance.json", JSON.stringify({
    status: "PASS", project, practiceId, groupReceipt: true, evidenceCount: 2, excludedPreserved: true,
    athleteRecordsUnchanged: true,
  }) + "\n");
}
await db.terminate();
