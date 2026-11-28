import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync("public/assets/js/coach-lane-submissions.js", "utf8")
  .replace(/^import .*;\n/gm, "")
  .replace(/^export /gm, "");

function fixture({ admin = false, empty = false } = {}) {
  const reads = [];
  const listeners = new Map();
  const present = { id: "present", exists: () => true, data: () => ({ status: "pending" }) };
  const missing = { id: "missing", exists: () => false };
  const adminSnapshot = { docs: [present], size: 1, empty: false, forEach: fn => fn(present) };
  const api = vm.runInNewContext(source + "\n({loadCoachLaneSubmissions, observeCoachLaneSubmissions})", {
    requireCoach: async () => ({ uid: "coach", staff: { role: admin ? "admin" : "coach", scope: { locationIds: ["north"] } } }),
    db: {},
    collection: (_db, name) => name,
    doc: (name, id) => ({ name, id }),
    query: (name, filter) => ({ name, filter }),
    where: (...filter) => filter,
    getDocs: async ref => {
      reads.push(ref);
      return ref === "laneSubmissions" ? adminSnapshot : { docs: empty ? [] : [present, missing] };
    },
    getDoc: async ref => ref.id === present.id ? present : missing,
    onSnapshot: (ref, next, error) => {
      const key = ref.id ?? ref;
      listeners.set(key, { next, error });
      return () => listeners.delete(key);
    },
  });
  return { ...api, adminSnapshot, present, missing, listeners, reads };
}

function checkSnapshot(snapshot, expected) {
  assert.deepEqual(Array.from(snapshot.docs), expected);
  assert.equal(snapshot.empty, expected.length === 0);
  assert.equal(snapshot.size, expected.length);
  const context = { values: [] };
  snapshot.forEach(function (row) { this.values.push(row); }, context);
  assert.deepEqual(context.values, expected);
}

test("Coach results support dashboard and review snapshot operations without listing submissions", async () => {
  const f = fixture();
  checkSnapshot(await f.loadCoachLaneSubmissions(), [f.present]);
  assert.equal(f.reads.length, 3);
  assert.ok(f.reads.every(ref => ref.name === "athletes"));
  const empty = fixture({ empty: true });
  checkSnapshot(await empty.loadCoachLaneSubmissions(), []);
});

test("Coach observers emit compatible populated, empty and error snapshots", async () => {
  const f = fixture();
  const events = [];
  const errors = [];
  f.observeCoachLaneSubmissions(row => events.push(row), err => errors.push(err));
  await new Promise(resolve => setImmediate(resolve));
  f.listeners.get("missing").next(f.missing);
  assert.equal(events.length, 0);
  f.listeners.get("present").next(f.present);
  checkSnapshot(events.at(-1), [f.present]);
  f.listeners.get("present").next({ ...f.present, exists: () => false });
  checkSnapshot(events.at(-1), []);
  const error = new Error("permission-denied");
  f.listeners.get("present").error(error);
  checkSnapshot(events.at(-1), []);
  assert.deepEqual(errors, [error]);
  assert.equal(f.listeners.size, 0);

  const empty = fixture({ empty: true });
  const initial = await new Promise((resolve, reject) => empty.observeCoachLaneSubmissions(resolve, reject));
  checkSnapshot(initial, []);
});

test("Admin still receives the native Firestore result for load and observe", async () => {
  const f = fixture({ admin: true });
  assert.equal(await f.loadCoachLaneSubmissions(), f.adminSnapshot);
  const events = [];
  const stop = f.observeCoachLaneSubmissions(row => events.push(row), assert.fail);
  await new Promise(resolve => setImmediate(resolve));
  f.listeners.get("laneSubmissions").next(f.adminSnapshot);
  assert.equal(events[0], f.adminSnapshot);
  stop();
  assert.equal(f.listeners.size, 0);
});
