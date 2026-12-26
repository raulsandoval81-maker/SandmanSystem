const assert = require("node:assert/strict");
const test = require("node:test");
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8187");
require("firebase-admin/app").initializeApp({
  projectId: "demo-school-bulletin",
});
const db = require("firebase-admin/firestore").getFirestore();
const { bulletin } = require("../lib/modules/parent/bulletin");
const call = (uid, data) => bulletin.run({ auth: { uid }, data });
const deny = (p) => assert.rejects(p, { code: "permission-denied" });
const coach = (action, props = {}, uid = "staff") =>
  call(uid, { role: "coach", action, ...props });
const family = (uid = "parent", props = {}) =>
  call(uid, { role: "parent", family: true, ...props });
const self = (athleteId, props = {}) =>
  call(athleteId + "Account", { role: "athlete", athleteId, ...props });
const west = { locationId: "west", academyId: "academy" };
const post = {
  locationId: "west",
  audienceType: "all",
  category: "Team Announcement",
  scope: "all",
  journey: "all",
  title: "Holiday schedule",
  message: "The academy will be closed on Friday. Training returns Monday.",
};
const staff = { ...west, status: "active", role: "coach" };
const set = (path, row) => db.doc(path).set(row);
const member = (id, profileType, disciplines, more = {}) =>
  set("athletes/" + id, {
    ...west,
    authUid: id + "Account",
    rosterStatus: "current",
    profileType,
    disciplines,
    ...more,
  });
const link = (id, status = "active") =>
  set("parentAthleteLinks/family" + id, {
    status,
    parentUid: "parent",
    athleteUid: id,
  });
const send = async (props) =>
  (await coach("publish", { ...post, ...props })).id;
const notice = (key, row) =>
  set("paraAnnouncements/" + key, {
    ...west,
    ...post,
    createdAt: new Date(),
    teamId: "law",
    ...row,
  });
const ids = (result) => result.items.map((n) => n.id).sort();
test("Bulletin audience, permissions and receipts", async (t) => {
  await Promise.all([
    set("staff/staff", staff),
    set("staff/east", { ...staff, locationId: "east" }),
    set("staff/foreign", { ...staff, academyId: "other" }),
    set("staff/inactive", { ...staff, status: "inactive" }),
    set("staff/manager", { ...staff, role: "manager" }),
    member(
      "Youth",
      "youth",
      { wrestling: { journey: "r2c" } },
      { parentUid: "parent", activeDiscipline: "boxing" },
    ),
    member(
      "Teen",
      "teen",
      {
        boxing: { journey: "p2l" },
        bjj: { programTrack: "quest2mastery", locationId: "east" },
      },
      { activeDiscipline: "bjj" },
    ),
    member("Adult", "adult", {
      boxing: { journey: "path2legend" },
      mma: { journey: "q2m" },
      kickboxing: { journey: "path2legend" },
      wrestling: { status: "inactive" },
    }),
    member(
      "Other",
      "teen",
      { boxing: { journey: "p2l" } },
      { academyId: "other" },
    ),
    link("Youth"),
    link("Teen"),
  ]);
  await t.test("reject non-authorities and forged targeting", async () => {
    for (const uid of ["east", "foreign", "inactive", "manager", "parent"])
      await deny(coach("publish", { ...post, academyId: "academy" }, uid));
    for (const bad of [
      { audienceType: "unknown" },
      { locationId: "" },
      { academyId: "other" },
      { journey: "teen" },
      { discipline: "mma" },
      { scope: "discipline", discipline: "unknown" },
      { kind: "lane" },
      { athleteId: "Youth" },
    ])
      await deny(send(bad));
    assert.equal((await db.collection("paraAnnouncements").get()).size, 0);
  });
  const all = await send({ authorUid: "fake" });
  assert.equal(
    (await db.doc("paraAnnouncements/" + all).get()).data().authorUid,
    "staff",
  );
  const sport = (discipline, journey, title, message) =>
    send({ scope: "discipline", discipline, journey, title, message });
  const wrest = await sport(
    "wrestling",
    "road2champion",
    "Youth practice reminder",
    "Bring your wrestling shoes and water. Warmups start at 5 PM.",
  );
  const box = await sport(
    "boxing",
    "path2legend",
    "Equipment check",
    "Pack gloves and clean wraps for the next session.",
  );
  const thai = await sport(
    "muay_thai",
    "path2legend",
    "Partner drills",
    "Bring shin guards.",
  );
  const quest = await send({
    journey: "quest2mastery",
    title: "Open mat",
    message: "Meet on the mats at 6 PM.",
  });
  await coach("pin", { id: all, pinned: true });
  await notice("eastBJJ", {
    title: "Grappling open mat",
    message: "Bring a clean training shirt for the East facility.",
    locationId: "east",
    scope: "discipline",
    discipline: "submission_grappling",
    journey: "quest2mastery",
  });
  await notice("wrong", {
    title: "Boxing workshop",
    message: "Register with your coach by Wednesday.",
    scope: "discipline",
    discipline: "boxing",
    journey: "quest2mastery",
  });
  await notice("unscoped", { locationId: null, academyId: null });
  await notice("lane", { kind: "lane", athleteId: "Youth" });
  await notice("private", {
    title: "Session reminder",
    message: "Please check in with your coach before practice.",
    athleteId: "Teen",
    audienceType: "athletes",
  });
  await notice("parentOnly", {
    title: "Family meeting",
    message: "Meet the coaching team after Saturday practice.",
    audienceType: "parents",
  });
  await t.test(
    "same enrollment supplies facility, discipline and journey",
    async () => {
      assert.deepEqual(ids(await self("Youth")), [all, wrest].sort());
      assert.deepEqual(
        ids(await self("Teen")),
        [all, box, "eastBJJ", "private"].sort(),
      );
      assert.deepEqual(
        ids(await self("Adult")),
        [all, box, thai, quest].sort(),
      );
      assert.deepEqual(ids(await self("Other")), []);
      await deny(self("Youth", { readId: "lane" }));
      await deny(self("Teen", { readId: "wrong" }));
      await deny(call("TeenAccount", { role: "athlete", athleteId: "Youth" }));
    },
  );
  await t.test(
    "union, revocations, shared notices and distinct identities",
    async () => {
      const expected = [all, wrest, box, "parentOnly", "eastBJJ"].sort();
      assert.deepEqual(ids(await family()), expected);
      await member("Sibling", "teen", { boxing: { journey: "path2legend" } });
      await link("Sibling");
      assert.deepEqual(ids(await family()), expected);
      assert.deepEqual(
        (await family("parent", { countOnly: true })).unreadIds.sort(),
        expected,
      );
      const receipts = await Promise.all(
        [1, 2].map(() => family("parent", { readId: all })),
      );
      assert.equal(receipts.filter((r) => r.changed).length, 1);
      assert.equal((await family()).unreadCount, expected.length - 1);
      assert.equal((await self("Youth")).unreadCount, 2);
      await link("Youth", "revoked");
      await deny(family("parent", { readId: wrest }));
      await link("Youth");
      await deny(family("unrelated"));
      await set("parentAthleteLinks/self", {
        parentUid: "TeenAccount",
        athleteUid: "Teen",
        status: "active",
      });
      await deny(family("TeenAccount"));
    },
  );
  await t.test(
    "moderation rechecks current authority and respects expiry",
    async () => {
      const id = await send({});
      for (const action of ["edit", "archive", "pin", "delete"]) {
        for (const uid of ["east", "foreign", "inactive", "manager"])
          await deny(coach(action, { id, pinned: true, ...post }, uid));
        await deny(coach(action, { id: "unscoped", pinned: true, ...post }));
      }
      await coach("edit", {
        id,
        title: "Changed",
        message: "Updated",
        locationId: "east",
      });
      assert.equal(
        (await db.doc("paraAnnouncements/" + id).get()).data().locationId,
        "west",
      );
      await coach("archive", { id });
      await deny(family("parent", { readId: id }));
      await coach("unarchive", { id });
      await coach("delete", { id });
      const createdAt = new Date(Date.now() - 15 * 86400000);
      await notice("old", { createdAt });
      await notice("pin", {
        title: "Mat room rules",
        message: "Leave outdoor shoes by the door.",
        createdAt,
        pinned: true,
      });
      await notice("expired", { pinned: true, expiresAt: new Date(0) });
      assert.deepEqual(ids(await family("parent", { archiveOnly: true })), [
        "expired",
        "old",
      ]);
      assert.ok(ids(await self("Youth")).includes("pin"));
      assert.ok(
        !ids(await call("staff", { role: "coach" })).includes("eastBJJ"),
      );
    },
  );
});

test("cross-city Bulletin follows approved practice scope for child and guardian", async () => {
  const id = "Visitor",
    home = "santa-ynez-valley",
    host = "lompoc";
  await member(
    id,
    "teen",
    { wrestling: { journey: "p2l" }, boxing: { journey: "p2l" } },
    {
      state: "CA",
      status: "Already Warrior",
      locationId: home,
      locations: [host, "other"],
      parentUid: "visitorParent",
    },
  );
  const read = (args = {}) => family("visitorParent", args);
  const assignment = {
    athleteId: id,
    homeLocationId: home,
    hostLocationId: host,
    disciplineIds: ["wrestling"],
    approvedBy: "staff",
    status: "active",
    activeFrom: new Date(0),
  };
  const assign = (props) =>
    set("athleteCrossTrainingAssignments/cross", { ...assignment, ...props });
  await notice("homeCity", { locationId: home });
  await notice("hostCity", {
    locationId: host,
    scope: "discipline",
    discipline: "wrestling",
    journey: "path2legend",
  });
  await notice("hostOther", {
    locationId: host,
    scope: "discipline",
    discipline: "boxing",
  });
  await notice("hostForeign", { locationId: host, academyId: "foreign" });
  assert.deepEqual(ids(await read()), ["homeCity"]);
  for (const props of [
    { approvedBy: "" },
    { athleteId: "Teen" },
    { homeLocationId: "other" },
    { activeTo: new Date(1) },
    { activeFrom: new Date("2100-01-01") },
    { activeTo: "bad" },
    { status: "inactive" },
    { academyId: "other" },
    { revokedAt: new Date() },
  ]) {
    await assign(props);
    await deny(self(id, { readId: "hostCity" }));
    await deny(read({ readId: "hostCity" }));
  }
  await assign({});
  assert.deepEqual(ids(await self(id)), ["homeCity", "hostCity"]);
  assert.deepEqual(ids(await read()), ["homeCity", "hostCity"]);
  assert.equal((await read()).unreadCount, 2);
  await read({ readId: "hostCity" });
  assert.equal((await read()).unreadCount, 1);
  assert.equal((await self(id)).unreadCount, 2);
  const athleteRef = db.doc("athletes/" + id);
  await athleteRef.update({ rosterStatus: "archived" });
  for (const load of [read, (args) => self(id, args)]) {
    assert.deepEqual(ids(await load()), []);
    await deny(load({ readId: "hostCity" }));
    await deny(load({ readId: "homeCity" }));
  }
  await athleteRef.update({ rosterStatus: "current" });
  assert.deepEqual(ids(await self(id)), ["homeCity", "hostCity"]);
  assert.deepEqual(ids(await read()), ["homeCity", "hostCity"]);
  assert.equal((await read()).unreadCount, 1);
  await assign({ status: "inactive" });
  assert.deepEqual(ids(await read()), ["homeCity"]);
  await set("parentAthleteLinks/visitor", {
    athleteUid: id,
    parentUid: "visitorParent",
    status: "inactive",
  });
  await deny(read());
  await db.doc("athletes/" + id).update({ rosterStatus: "inactive" });
  assert.deepEqual(ids(await self(id)), []);
  await deny(self(id, { readId: "hostCity" }));
  await member(
    "Unknown",
    "adult",
    { wrestling: {} },
    { rosterStatus: null, locationId: home },
  );
  await deny(self("Unknown", { readId: "homeCity" }));
});

test("protected projection verifies the same database and returns no identifiers", async () => {
  const { audit } = require("../../scripts/production/bulletin-1403/audit.cjs");
  const report = await audit(db);
  assert.equal(
    report.readScope,
    "projects/demo-school-bulletin/databases/(default)",
  );
  assert.match(report.version, /^[a-f0-9]{64}$/);
  assert.ok(report.counts["athletes.eligible"] > 0);
  assert.doesNotMatch(
    JSON.stringify(report),
    /Visitor|visitorParent|Already Warrior|santa-ynez|lompoc/,
  );
});

test("current label without placement denies direct and guardian delivery", async () => {
  const id = "Unplaced";
  await set("athletes/" + id, {
    rosterStatus: "current",
    discipline: "wrestling",
    authUid: id + "Account",
    profileType: "teen",
  });
  await set("parentAthleteLinks/unplaced", {
    athleteUid: id,
    parentUid: "unplacedParent",
    status: "active",
  });
  const parent = (args = {}) => family("unplacedParent", args);
  for (const read of [parent, (args) => self(id, args)]) {
    assert.deepEqual(ids(await read()), []);
    await deny(read({ readId: "homeCity" }));
  }
  const { audit } = require("../../scripts/production/bulletin-1403/audit.cjs");
  assert.equal((await audit(db)).counts["athletes.unplacedDenied"], 1);
});
