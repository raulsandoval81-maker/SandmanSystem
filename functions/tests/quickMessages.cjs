const assert = require("node:assert/strict");
const test = require("node:test");
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8187");
const projectId = "demo-sandman-communications";
require("firebase-admin/app").initializeApp({ projectId });
const db = require("firebase-admin/firestore").getFirestore();
const { quickMessages } = require("../lib/modules/parent/quickMessages");
const call = (uid, action, data = {}) =>
  quickMessages.run({ auth: { uid }, data: { action, ...data } });
const set = (path, data) => db.doc(path).set(data, { merge: true });
const dob = (n) => new Date().getUTCFullYear() - n + "-01-01";
const create = (mode = "teen", uid = "kid", body = "Practice?") =>
  call(uid, "create", { mode, athleteId: "a", body, subject: "Schedule" });
const deny = (p) => assert.rejects(p, { code: "permission-denied" });
test("synthetic communications", async (t) => {
  const staff = { status: "active", locationId: "west", role: "coach" };
  await Promise.all([
    set("athletes/a", {
      locationId: "west",
      coachUid: "c",
      authUid: "kid",
      dob: dob(13),
    }),
    set("parentAthleteLinks/p_a", {
      parentUid: "p",
      athleteUid: "a",
      status: "active",
    }),
    set("staff/c", staff),
    set("staff/new", staff),
    set("staff/m", { ...staff, role: "management", communicationCC: true }),

    set("paraThreads/a", { parentUid: "p", athleteUid: "a" }),
  ]);
  await t.test("youth and private history", async () => {
    assert.deepEqual(await call("kid", "eligibility"), {});
    await deny(create());
    await deny(call("kid", "open", { id: "a" }));
    await call("p", "open", { id: "a" });
    await create("parent", "p");
  });
  await set("athletes/a", { dob: dob(14) });
  const consent = (enabled) =>
    quickMessages.run({
      auth: { uid: "p", token: { email_verified: true } },
      data: { action: "consent", athleteId: "a", enabled },
    });
  await deny(create());
  await deny(call("p", "consent", { athleteId: "a", enabled: true }));
  await consent(true);
  assert.equal((await call("kid", "eligibility")).mode, "teen");
  await t.test("atomic daily quota", async () => {
    const results = await Promise.allSettled([create(), create()]);
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(
      results.find((x) => x.reason).reason.code,
      "resource-exhausted",
    );
    assert.equal((await db.collection("parentInbox").get()).size, 1);
  });
  const { id } = (await call("kid", "list")).threads[0];
  const open = (uid) => call(uid, "open", { id });
  await t.test("guardian visibility and revocation", async () => {
    assert.equal((await open("p")).messages.length, 1);
    await consent(false);
    await deny(open("kid"));
    await deny(open("c"));
    await consent(true);
    await set("parentAthleteLinks/p_a", { status: "inactive" });
    await deny(open("p"));
    await deny(open("kid"));
    await set("parentAthleteLinks/p_a", { status: "active" });
  });
  await t.test("reassignment and cross-academy", async () => {
    await set("athletes/a", { coachUid: "new" });
    await deny(open("c"));
    await deny(open("new"));
    await set("athletes/a", { coachUid: "c" });
    await set("staff/c", { locationId: "east" });
    await deny(open("c"));
    await set("staff/c", { locationId: "west" });
  });
  await t.test("escalation and prospective CC", async () => {
    await deny(call("kid", "resolve", { id }));
    await deny(open("m"));
    await call("c", "cc", { id, managerUid: "m" });
    assert.equal((await open("m")).messages.length, 0);
    await assert.rejects(call("c", "send", { id, body: "x".repeat(501) }), {
      code: "invalid-argument",
    });
    for (let n = 0; n < 9; n++) await call("c", "send", { id, body: "Reply" });
    assert.equal((await open("c")).count, 10);
    await call("c", "extend", { id });
    assert.equal((await open("c")).promptAt, 20);
    await call("c", "email", { id });
    await deny(call("kid", "send", { id, body: "More" }));
  });
  await t.test("bulk read is atomic and parent scoped", async () => {
    const mark =
      require("../lib/modules/parent/markParentInboxRead").markParentInboxRead;
    const own = (await db.collection("parentInbox").get()).docs[0];
    await set("parentInbox/other", { parentUid: "another", read: false });
    const read = (messageIds) =>
      mark.run({ auth: { uid: "p" }, data: { messageIds } });
    await deny(read([own.id, "other"]));
    assert.equal((await own.ref.get()).get("read"), false);
    await read([own.id]);
    assert.equal((await own.ref.get()).get("read"), true);
  });
  await t.test("adult boundary", async () => {
    await set("athletes/a", { dob: dob(18) });
    await deny(open("kid"));
    await deny(open("p"));
    const adult = await create("adult");
    await deny(call("p", "open", adult));
    await deny(call("kid", "open", { id: "a" }));
  });
});
