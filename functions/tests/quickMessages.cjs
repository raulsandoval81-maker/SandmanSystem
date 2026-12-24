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
    set("paraSchedule/west", {
      status: "published",
      locationId: "west",
      timezone: "America/Los_Angeles",
    }),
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
    const quota = (await db.collection("routineRequestDays").get()).docs[0];
    const local = require("../lib/modules/parent/academyDay").academyDay(
      quota.get("createdAt").toDate(),
      "lompoc",
      {},
    );
    assert.equal(quota.id, "a_" + local.day);
    assert.equal(quota.get("timeZone"), "America/Los_Angeles");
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

test("receipts are per account, independent of pin state and shared across sessions", async () => {
  const { bulletin } = require("../lib/modules/parent/bulletin");
  const session = (uid, role, athleteId) => (data) =>
    bulletin.run({ auth: { uid }, data: { role, athleteId, ...data } });
  const base = {
    teamId: "law",
    audienceType: "all",
    createdAt: new Date(),
    title: "Practice",
    message: "Gym B",
  };
  for (const [key, patch] of Object.entries({
    pinned: { pinned: true },
    regular: {},
    old: { archived: true },
    expired: { expiresAt: new Date(0) },
    targeted: { athleteId: "teen", audienceType: "athletes" },
    family: { audienceType: "parents" },
    elsewhere: { locationId: "east" },
    wrongSport: { scope: "discipline", discipline: "boxing" },
  }))
    await set("paraAnnouncements/" + key, { ...base, ...patch });
  for (const profileType of ["youth", "teen", "adult"]) {
    await set("athletes/" + profileType, {
      profileType,
      authUid: "user-" + profileType,
      locationId: "west",
      discipline: "wrestling",
      coachUid: "c",
    });
    const read = session("user-" + profileType, "athlete", profileType);
    assert.equal((await read()).unreadCount, profileType === "teen" ? 3 : 2);
    await deny(read({ readId: "family" }));
    await deny(read({ readId: "elsewhere" }));
    if (profileType !== "teen") await deny(read({ readId: "targeted" }));
    await read({ readId: "regular" });
    assert.equal(
      (await session("user-" + profileType, "athlete", profileType)())
        .unreadCount,
      profileType === "teen" ? 2 : 1,
    );
  }
  await deny(session("user-teen", "athlete", "adult")({ readId: "regular" }));
  await deny(session("user-teen", "coach")({ readId: "regular" }));
  await deny(session("stranger", "parent", "a")({ readId: "family" }));
  const phone = session("p", "parent", "a"),
    desktop = session("p", "parent", "a");
  assert.equal((await phone()).unreadCount, 3);
  await Promise.all([
    phone({ readId: "pinned" }),
    desktop({ readId: "pinned" }),
  ]);
  const saved = await desktop();
  assert.equal(saved.unreadCount, 2);
  assert.equal(saved.items.find((n) => n.id === "pinned").unread, false);
  assert.equal(saved.items.find((n) => n.id === "pinned").pinned, true);
  const receipt = db.doc("bulletinReaders/p/notices/pinned");
  const first = (await receipt.get()).updateTime;
  const signal = db.doc("memberAttention/p");
  const firstSignal = (await signal.get()).updateTime;
  assert.ok(firstSignal);
  await phone({ readId: "pinned" });
  assert.ok(first.isEqual((await receipt.get()).updateTime));
  assert.ok(firstSignal.isEqual((await signal.get()).updateTime));
  const coach = session("c", "coach");
  assert.equal(
    (await coach()).items.find((n) => n.id === "pinned").unread,
    true,
  );
  await coach({ readId: "pinned" });
  assert.equal(
    (await session("c", "coach")()).items.find((n) => n.id === "pinned").unread,
    false,
  );
  await set("parentAthleteLinks/p_a", { status: "inactive" });
  await deny(phone({ readId: "family" }));
});

test("updates paginate across timestamp ties, reconcile accessible counts and reject stale access", async () => {
  const { getParentInbox } = require("../lib/modules/parent/getParentInbox");
  const {
    markParentInboxRead,
  } = require("../lib/modules/parent/markParentInboxRead");
  const session = (uid) => ({
    page: (data = {}) => getParentInbox.run({ auth: { uid }, data }),
    read: (messageIds) =>
      markParentInboxRead.run({ auth: { uid }, data: { messageIds } }),
  });
  const phone = session("family"),
    desktop = session("family");
  const base = {
    parentUid: "family",
    athleteId: "teen",
    createdAt: new Date(),
    read: false,
  };
  await set("parentAthleteLinks/family_teen", {
    ...base,
    athleteUid: "teen",
    status: "active",
  });
  for (let i = 0; i < 26; i++)
    await set("parentInbox/page" + i, {
      ...base,
      type: i % 2 ? "COACH_NOTE" : "PROMOTED",
    });
  await set("parentInbox/removed", { ...base, athleteId: "adult" });
  await set("parentInbox/archived", { ...base, archived: true });
  const first = await phone.page();
  assert.equal(first.unreadCount, 26);
  assert.equal(first.items.length, 12);
  const second = await desktop.page({ after: first.next });
  const third = await phone.page({ after: second.next });
  assert.equal(
    new Set([...first.items, ...second.items, ...third.items].map((d) => d.id))
      .size,
    26,
  );
  assert.equal(third.next, null);
  await deny(phone.read(["removed"]));
  await deny(phone.read(["archived"]));
  const writes = await Promise.all([
    phone.read(["page1"]),
    desktop.read(["page1"]),
  ]);
  assert.equal(writes[0].changed + writes[1].changed, 1);
  assert.equal((await desktop.page({ countOnly: true })).unreadCount, 25);
  const bulk = await phone.page({ milestone: true, bulk: true });
  assert.equal(bulk.messageIds.length, 13);
  await desktop.read(bulk.messageIds);
  assert.equal((await phone.page()).unreadCount, 12);
  await set("parentAthleteLinks/family_teen", { revokedAt: new Date() });
  assert.equal((await desktop.page()).unreadCount, 0);
  await deny(phone.read(["page3"]));
});

test("academy-local midnight follows Pacific DST and the published zone", () => {
  const { academyDay } = require("../lib/modules/parent/academyDay");
  const key = (instant, zone = "America/Los_Angeles") =>
    academyDay(new Date(instant), "west", {
      status: "published",
      locationId: "west",
      timezone: zone,
    }).day;
  assert.equal(key("2026-03-08T07:59:59Z"), "2026-03-07");
  assert.equal(key("2026-03-08T08:00:00Z"), "2026-03-08");
  assert.equal(key("2026-03-09T06:59:59Z"), "2026-03-08");
  assert.equal(key("2026-03-09T07:00:00Z"), "2026-03-09");
  assert.equal(key("2026-11-01T08:30:00Z"), key("2026-11-01T09:30:00Z"));
  assert.equal(key("2026-11-02T07:59:59Z"), "2026-11-01");
  assert.equal(key("2026-11-02T08:00:00Z"), "2026-11-02");
  assert.equal(key("2026-11-02T06:00:00Z", "America/New_York"), "2026-11-02");
  assert.equal(
    academyDay(new Date("2026-03-08T04:00Z"), "lompoc", {}).day,
    "2026-03-07",
  );
  assert.throws(() => key("2026-03-08T08:00Z", "Bad/Timezone"), {
    code: "failed-precondition",
  });
});

test("notice pages bound receipt lookups, preserve pins and accept a single authorized open", async () => {
  const { bulletin } = require("../lib/modules/parent/bulletin");
  const session = (data = {}) =>
    bulletin.run({
      auth: { uid: "user-adult" },
      data: { role: "athlete", athleteId: "adult", ...data },
    });
  const batch = db.batch();
  for (let i = 0; i < 66; i++) {
    batch.set(db.doc("paraAnnouncements/test" + String(i).padStart(2, "0")), {
      teamId: "law",
      audienceType: "all",
      title: "Synthetic",
      message: "Training",
      createdAt: new Date("2090-01-01T00:00Z"),
      pinned: i === 0,
      archived: false,
    });
    batch.set(db.doc("bulletinReaders/user-adult/notices/irrelevant" + i), {
      readAt: new Date(),
    });
  }
  await batch.commit();
  const first = await session();
  assert.equal(first.items.length, 30);
  assert.equal(first.unreadCount, 30);
  assert.equal((await session({ readId: "test00" })).changed, true);
  assert.equal((await session({ readId: "test00" })).changed, false);
  await deny(session({ readId: "../test00" }));
  await deny(session({ readId: "old" }));
  const second = await session({ after: first.next });
  const third = await session({ after: second.next });
  const all = [...first.items, ...second.items, ...third.items].filter((n) =>
    n.id.startsWith("test"),
  );
  assert.equal(new Set(all.map((x) => x.id)).size, 66);
  assert.equal(all.filter((n) => n.unread).length, 65);
  assert.equal(third.next, null);
  const metadata = await session({ after: second.next, countOnly: true });
  assert.deepEqual(metadata.items, []);
  assert.equal(metadata.unreadCount, third.unreadCount);
  const pins = await session({
    after: second.next,
    countOnly: true,
    includePins: true,
  });
  assert.equal(pins.items.find((n) => n.id === "test00").unread, false);
});
