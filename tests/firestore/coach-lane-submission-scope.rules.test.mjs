import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteField, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (host !== "127.0.0.1:8081") throw new Error("Use the isolated Firestore emulator on port 8081.");

for (const [name, path] of [["root", "firestore.rules"], ["staging", "scripts/staging/p0-containment/firestore.rules"]]) {
  test(`${name}: lane submissions are readable by the assigned roster and listable by Admin only`, async t => {
    const env = await initializeTestEnvironment({
      projectId: `demo-lane-scope-${name}`,
      firestore: { host: "127.0.0.1", port: 8081, rules: readFileSync(path, "utf8") },
    });
    t.after(() => env.cleanup());
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      for (const [ref, data] of [
        ["athletes/owned", { authUid: "athlete", parentUid: "parent", locationId: "north", coachIds: [] }],
        ["athletes/direct", { authUid: "direct-athlete", locationId: "south", coachUid: "coach" }],
        ["athletes/team", { authUid: "team-athlete", locationId: "south", coachIds: ["coach"] }],
        ["athletes/other", { authUid: "other-athlete", locationId: "south", coachIds: [] }],
        ["staff/coach", { role: "coach", status: "active", locationIds: ["north"] }],
        ["staff/other-coach", { role: "coach", status: "active", locationIds: ["south"] }],
        ["staff/admin", { role: "admin", status: "active" }],
      ]) await setDoc(doc(db, ref), data);
      for (const id of ["other", "direct", "team"]) {
        await setDoc(doc(db, "laneSubmissions", id), { historical: { status: "closed" } });
      }
    });
    const db = uid => env.authenticatedContext(uid).firestore();
    const ref = (uid, id = "owned") => doc(db(uid), "laneSubmissions", id);

    await assertFails(setDoc(ref("athlete"), { conditioning_assignment: { status: "assigned" } }));
    await assertFails(setDoc(ref("athlete"), { spartan_assignment: { status: "assigned" } }));
    await assertFails(setDoc(ref("other-coach"), { spartan_assignment: { status: "assigned" } }));
    await assertSucceeds(setDoc(ref("coach"), { conditioning_assignment: { status: "assigned", assignedBy: "coach" },
      spartan_assignment: { status: "assigned" }, historical: { status: "closed" } }));
    await assertFails(updateDoc(ref("athlete"), { "conditioning_assignment.rewardXp": 10 }));
    await assertFails(updateDoc(ref("athlete"), { "conditioning_assignment.assignedBy": deleteField() }));
    await assertFails(updateDoc(ref("athlete"), {
      "conditioning_assignment.status": "completed",
      "conditioning_assignment.completedAt": serverTimestamp(),
      "conditioning_assignment.rewardXp": 10,
    }));
    await assertSucceeds(updateDoc(ref("athlete"), {
      "conditioning_assignment.status": "completed",
      "conditioning_assignment.completedAt": serverTimestamp(),
    }));
    await assertFails(updateDoc(ref("athlete"), { "spartan_assignment.status": "approved" }));
    await assertFails(updateDoc(ref("other-coach"), { "spartan_assignment.status": "approved" }));
    await assertSucceeds(updateDoc(ref("coach"), { "spartan_assignment.status": "approved" }));
    assert.equal((await assertSucceeds(getDoc(ref("athlete")))).data().historical.status, "closed");

    for (const uid of ["coach", "other-coach", "athlete", "parent", "other-athlete", "unrelated"]) {
      await assertFails(getDocs(collection(db(uid), "laneSubmissions")));
    }
    for (const uid of ["other-coach", "parent", "other-athlete", "unrelated"]) {
      await assertFails(getDoc(ref(uid)));
    }
    await assertFails(getDoc(ref("coach", "other")));
    for (const [field, op, value, expected] of [
      ["locationId", "==", "north", "owned"], ["coachUid", "==", "coach", "direct"],
      ["coachIds", "array-contains", "coach", "team"],
    ]) {
      const roster = await assertSucceeds(getDocs(query(collection(db("coach"), "athletes"), where(field, op, value))));
      assert.deepEqual(roster.docs.map(row => row.id), [expected]);
      await assertSucceeds(getDoc(ref("coach", expected)));
    }
    for (const uid of ["athlete", "coach", "other-coach", "admin", "parent"]) {
      const protectedSession = doc(db(uid), "laneSubmissions/owned/spartanSessions/1");
      await assertFails(getDoc(protectedSession));
      await assertFails(setDoc(protectedSession, { status: "approved" }));
      const challengeCompletion = doc(db(uid), "laneSubmissions/owned/challengeHonorCompletions/latest");
      await assertFails(getDoc(challengeCompletion));
      await assertFails(setDoc(challengeCompletion, { verifiedAt: serverTimestamp() }));
    }
    assert.equal((await assertSucceeds(getDocs(collection(db("admin"), "laneSubmissions")))).size, 4);
  });
}
