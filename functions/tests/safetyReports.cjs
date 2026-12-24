const test = require("node:test");
const assert = require("node:assert/strict");
const projectId = "demo-sandman-communications";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8187");
require("firebase-admin/app").initializeApp({ projectId });
const db = require("firebase-admin/firestore").getFirestore();
const { safetyReports } = require("../lib/safeguarding/safetyReports");
const { quickMessages } = require("../lib/modules/parent/quickMessages");
const run = (uid, action, data = {}) =>
  safetyReports.run({ auth: { uid, token: {} }, data: { action, ...data } });
const denied = (promise) =>
  assert.rejects(promise, { code: "permission-denied" });
const location = "lompoc",
  academyId = "test-academy";
const route = db.doc("safeguardingRoutes/" + location);
const people = [
  ["trainer", "Casey", ["sCoach"]],
  ["manager", "Morgan", ["sManager", "sManagerCoach"]],
  ["administrator", "Avery", ["sAdmin"]],
  ["other", "Alex", ["sOther"]],
  ["multiple", "Drew", ["sDouble"]],
].map(([personId, label, accountUids]) => ({ personId, label, accountUids }));
const initial = {
  enabled: true,
  reviewedUntil: new Date(Date.now() + 86400000),
  reviewId: "synthetic-review",
  academyId,
  managerUid: "sManager",
  adminUid: "sAdmin",
  people,
};
const selection = { location, subjectId: "trainer", conflict: false };
const preview = (input = {}, uid = "sYouth") =>
  run(uid, "preview", { ...selection, ...input });
const text = "Synthetic concern only";
const list = async (uid) => (await run(uid, "assigned")).cases;
const open = (uid, id) => run(uid, "open", { id });
const update = (uid, values) => db.doc("staff/" + uid).update(values);
const submit = async (input = {}, uid = "sYouth") => {
  const choice = await preview(input, uid);
  return run(uid, "submit", { ...selection, ...input, ...choice, body: text });
};

test("isolated safety route", async (t) => {
  const staff = {
    sCoach: "coach",
    sManager: "management",
    sManagerCoach: "coach",
    sAdmin: "admin",
    sOther: "admin",
    sDouble: "coach",
  };
  for (const person of people)
    for (const uid of person.accountUids) {
      await db
        .doc("staff/" + uid)
        .set({
          personId: person.personId,
          role: staff[uid],
          status: "active",
          locationIds: [location],
          academyId,
        });
    }
  await update("sDouble", { roles: ["coach", "location_manager"] });
  await t.test(
    "no config, signed-out, anonymous and wrong location fail closed",
    async () => {
      await denied(preview());
      await route.set(initial);
      await denied(
        safetyReports.run({ data: { action: "directory", location } }),
      );
      await denied(
        safetyReports.run({
          auth: {
            uid: "sYouth",
            token: { firebase: { sign_in_provider: "anonymous" } },
          },
          data: { action: "directory", location },
        }),
      );
      await denied(preview({ location: "elk-grove" }));
      await denied(preview({ subjectId: "unknown" }));
      const result = await run("sYouth", "directory", { location });
      assert.equal(result.people.length, 5);
      assert.deepEqual(Object.keys(result.people[0]).sort(), ["id", "label"]);
    },
  );
  let coachReport, managementReport;
  await t.test(
    "actual Teen quota exhaustion cannot block safety reporting or copy private history",
    async () => {
      await db
        .doc("athletes/sTeen")
        .set({
          dob: new Date().getUTCFullYear() - 16 + "-01-01",
          authUid: "sYouth",
          coachUid: "sCoach",
          locationId: location,
          academyId,
        });
      await db
        .doc("parentAthleteLinks/sGuardian_sTeen")
        .set({ athleteUid: "sTeen", parentUid: "sGuardian", status: "active" });
      const normal = (uid, data) =>
        quickMessages.run({
          auth: { uid, token: { email_verified: true } },
          data: { ...data, athleteId: "sTeen" },
        });
      await normal("sGuardian", { action: "consent", enabled: true });
      const routine = {
        action: "create",
        mode: "teen",
        subject: "Training",
        body: "Private history",
      };
      await normal("sYouth", routine);
      await assert.rejects(normal("sYouth", routine), {
        code: "resource-exhausted",
      });
      const counts = async () =>
        Promise.all(
          [
            "routineRequestDays",
            "parentInbox",
            "paraThreads",
            "mail",
            "memberAttention",
          ].map(async (path) => (await db.collection(path).get()).size),
        );
      const before = await counts();
      const choice = await preview();
      assert.equal(choice.role, "management");
      assert.deepEqual(
        await run("sYouth", "submit", {
          ...selection,
          ...choice,
          body: text,
          history: ["Private history"],
          recipientUid: "sCoach",
          cc: ["sCoach"],
        }),
        { submitted: true },
      );
      assert.deepEqual(await counts(), before);
      await assert.rejects(normal("sYouth", routine), {
        code: "resource-exhausted",
      });
      const cases = await list("sManager");
      assert.equal(cases.length, 1);
      coachReport = cases[0].id;
      assert.deepEqual(Object.keys(cases[0]).sort(), ["createdAt", "id"]);
      assert.equal((await open("sManager", coachReport)).body, text);
      const stored = (
        await db.doc("safetyReports/" + coachReport).get()
      ).data();
      assert.equal(stored.recipientUid, "sManager");
      assert.ok(!JSON.stringify(stored).includes("Private history"));
      assert.equal(stored.cc, undefined);
    },
  );
  await t.test(
    "a coach, other roles, aliases, reporter and guardian cannot read the assigned report",
    async () => {
      for (const uid of [
        "sCoach",
        "sManagerCoach",
        "sYouth",
        "sGuardian",
        "sAdmin",
        "sOther",
        "sDouble",
      ]) {
        await denied(open(uid, coachReport));
      }
      await denied(run("sCoach", "assigned"));
      assert.deepEqual(await list("sOther"), []);
      await denied(open("sManager", "../private"));
      await update("sCoach", { role: "admin" });
      await denied(open("sCoach", coachReport));
      assert.deepEqual(await list("sCoach"), []);
      await denied(open("sManager", coachReport));
      await update("sCoach", { role: "coach" });
    },
  );
  await t.test(
    "reported manager and their coach account are excluded, including after reassignment",
    async () => {
      const aboutManager = { subjectId: "manager" };
      assert.equal((await preview(aboutManager)).role, "admin");
      await submit(aboutManager);
      managementReport = (await list("sAdmin"))[0].id;
      assert.equal((await open("sAdmin", managementReport)).subject, "Morgan");
      for (const user of ["sManager", "sManagerCoach", "sOther", "sCoach"])
        await denied(open(user, managementReport));
      assert.deepEqual(
        (await list("sManager")).map((r) => r.id),
        [coachReport],
      );
      await route.update({ adminUid: "sOther" });
      await denied(open("sOther", managementReport));
      await denied(open("sAdmin", managementReport));
      await route.set(initial);
    },
  );
  await t.test(
    "multiple roles, declared Management conflicts and reporter conflicts escalate server-side",
    async () => {
      assert.equal((await preview({ subjectId: "multiple" })).role, "admin");
      assert.equal((await preview({ conflict: true })).role, "admin");
      assert.equal((await preview({}, "sManagerCoach")).role, "admin");
      await submit({ subjectId: "multiple" });
      const double = (await list("sAdmin")).find(
        (r) => r.id !== managementReport,
      );
      assert.equal((await open("sAdmin", double.id)).subject, "Drew");
      await denied(open("sDouble", double.id));
      await denied(submit({ subjectId: "administrator" }));
      await denied(preview({ subjectId: "manager" }, "sAdmin"));
      await denied(preview({ subjectId: "trainer" }, "sCoach"));
      await denied(
        run("sYouth", "submit", {
          ...selection,
          ...(await preview()),
          subjectId: "manager",
          body: text,
        }),
      );
    },
  );
  await t.test(
    "rejects stale preview, expired authorization, same-person Admin and unreviewed identities",
    async () => {
      const original = await preview();
      await route.update({ reviewId: "new-review" });
      await denied(
        run("sYouth", "submit", { ...selection, ...original, body: text }),
      );
      await route.update({ reviewedUntil: new Date(0) });
      await denied(preview());
      await denied(open("sManager", coachReport));
      await route.set(initial);
      await route.update({ adminUid: "sManagerCoach" });
      await update("sManagerCoach", { role: "admin" });
      await denied(preview({ conflict: true }));
      await denied(preview({ subjectId: "manager" }));
      await update("sManagerCoach", { role: "coach" });
      await route.set(initial);
      await update("sAdmin", { roles: { management: true, admin: true } });
      await denied(open("sAdmin", managementReport));
      await denied(preview({ subjectId: "manager" }));
      await update("sAdmin", { roles: ["admin"] });
      await update("sManager", { personId: "trainer" });
      await denied(open("sManager", coachReport));
      assert.deepEqual(await list("sManager"), []);
      await update("sManager", { personId: "manager", status: "inactive" });
      await denied(preview());
      await denied(open("sManager", coachReport));
      await update("sManager", {
        status: "active",
        locationIds: ["elk-grove"],
      });
      await denied(preview());
      await update("sManager", { locationIds: [location], academyId: "other" });
      await denied(open("sManager", coachReport));
      await update("sManager", { academyId });
      await db
        .doc("staff/extraAlias")
        .set({ personId: "trainer", role: "management", status: "active" });
      await denied(preview());
      await denied(open("sManager", coachReport));
      await denied(open("extraAlias", coachReport));
      assert.equal((await db.collection("safetyReports").get()).size, 3);
    },
  );
});
