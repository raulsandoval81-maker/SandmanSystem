import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const fixtures = {
  active: { parentUid: "guardian", name: "Primary", internalNotes: "private" },
  revoked: { parentUid: "guardian", name: "Revoked" },
  legacy: { parentUid: "guardian", name: "Legacy", age: 13 },
  step: { parentUid: "other", name: "Stepparent", birthDate: "2012-08-01",
    disciplines: { wrestling: { locationId: "north", note: "private" } } },
  pending: { parentUid: "guardian", name: "Pending" },
  other: { parentUid: "other", name: "Unrelated" },
};
const links = [
  { athleteUid: "active", parentUid: "guardian", status: "active" },
  { athleteUid: "revoked", parentUid: "guardian", status: "revoked" },
  { athleteUid: "pending", parentUid: "guardian", status: "pending" },
  { athleteUid: "step", parentUid: "guardian", status: "active" },
  { athleteUid: "step", parentUid: "other", status: "active" },
  { athleteUid: "step", parentUid: "guardian", status: "inactive", deactivationReason: "missing_athlete_repair_artifact" },
  { athleteUid: "revoked", parentUid: "guardian", status: "active" },
];
class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
function getFirestore() {
  const doc = (id, value) => ({ id, data: () => value });
  return {
    collection: (name) => ({
      where: (_, _op, uid) => () => ({
        docs: name === "athletes"
          ? Object.entries(fixtures).filter(([, row]) => row.parentUid === uid).map(([id, row]) => doc(id, row))
          : links.filter((row) => row.parentUid === uid).map((row, i) => doc(String(i), row)),
      }),
      doc: (id) => () => doc(id, fixtures[id]),
    }),
    runTransaction: (run, options) => {
      assert.equal(options.readOnly, true);
      return run({ get: async (read) => read() });
    },
  };
}

const exports = {};
const require = createRequire(new URL("../../functions/lib/modules/parent/getMyAthlete.js", import.meta.url));
const source = readFileSync(new URL("../../functions/lib/modules/parent/getMyAthlete.js", import.meta.url), "utf8");
new Function("exports", "require", source)(exports, (name) => {
  if (name === "firebase-functions/v2/https") return { HttpsError, onCall: (fn) => fn };
  if (name === "firebase-admin/firestore") return { getFirestore };
  if (name === "../../services/guardianRelationship") return require(name);
  throw new Error("Unexpected dependency");
});
const handler = exports.getMyAthlete;
const invoke = (uid, provider = "password") => handler({ auth: { uid, token: { firebase: { sign_in_provider: provider } } } });
test("rejects signed-out and anonymous sessions", async () => {
  await assert.rejects(handler({}), { code: "unauthenticated" });
  await assert.rejects(invoke("guardian", "anonymous"), { code: "unauthenticated" });
});
test("preserves active, additional and legacy-only relationships and excludes revoked and pending", async () => {
  const response = await invoke("guardian");
  assert.equal(response.athleteId, "active");
  assert.deepEqual(response.athletes.map(({ id }) => id), ["active", "step", "legacy"]);
  assert.equal(response.athletes.find(({ id }) => id === "legacy").age, 13);
  assert.equal((await invoke("unrelated")).linked, false);
  assert((await invoke("other")).athletes.some(({ id }) => id === "step"));
  fixtures.legacy.parentUid = "legacy-only";
  try {
    assert.equal((await invoke("legacy-only")).athleteId, "legacy");
  } finally {
    fixtures.legacy.parentUid = "guardian";
  }
});
test("returns a bounded response including schedule fields without raw notes or birth dates", async () => {
  const { athlete, athletes } = await invoke("guardian");
  assert.equal(athlete.internalNotes, undefined);
  assert.equal(athlete.parentUid, undefined);
  const step = athletes.find(({ id }) => id === "step");
  assert.equal(step.birthDate, undefined);
  assert.equal(typeof step.age, "number");
  assert.deepEqual(step.disciplines, { wrestling: { locationId: "north" } });
});
