"use strict";
const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  vm = require("node:vm");
const [root, kit] = process.argv.slice(2);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8187");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const {
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
} = require("firebase/firestore");
const use = require("node:module").createRequire(root + "/index.cjs");
const projectId = "demo-bulletin-release";
use("firebase-admin/app").initializeApp({ projectId });
const db = use("firebase-admin/firestore").getFirestore();
const call = (fn, uid, data) =>
  fn.run({
    auth: { uid, token: { firebase: { sign_in_provider: "password" } } },
    data,
  });
const staff = {
  locationId: "west",
  academyId: "academy",
  role: "coach",
  status: "active",
};
const post = {
  locationId: "west",
  audienceType: "all",
  category: "Team Announcement",
  scope: "all",
  journey: "all",
  title: "Winter training",
  message: "Regular training on Friday.",
};
const coach = (fn, action, more = {}, uid = "coach") =>
  call(fn, uid, { role: "coach", action, ...post, ...more });
const snapshot = async () =>
  (await db.collection("paraAnnouncements").get()).docs.map((x) => [
    x.id,
    x.updateTime.toMillis(),
    x.data(),
  ]);

// Execute the historical module against the candidate imports and actual held reader.
// Only the identity, browser DOM and callable transport are synthetic.
async function cached(fn, hosting) {
  const feed = { parentElement: { querySelector: () => null } };
  const context = vm.createContext({
    document: { getElementById: () => feed },
    transport: async (data) => ({ data: await call(fn, "kidAccount", data) }),
  });
  const mocks = {
    "athlete-dashboard-data.js":
      'export const resolveSignedInSelfAthlete=async()=>({athleteId:"kid"})',
    "member-attention-badges.js": "export const publishAttention=()=>{}",
    "firebase-init-para.js":
      'export const db={},doc=null,onSnapshot=null,functions={},requireRealUser=async()=>({uid:"kidAccount"}),httpsCallable=()=>transport',
  };
  const modules = new Map();
  function load(path) {
    if (!modules.has(path)) {
      const source =
        mocks[path.split("/").pop()] ||
        fs.readFileSync(
          path === "/athletes/bulletin/archive.js"
            ? root + "/archive.js"
            : (fs.existsSync(hosting + "/public" + path)
                ? hosting + "/public"
                : "public") + path,
          "utf8",
        );
      modules.set(
        path,
        new vm.SourceTextModule(source, { context, identifier: path }),
      );
    }
    return modules.get(path);
  }
  const archive = load("/athletes/bulletin/archive.js");
  await archive.link((spec, ref) =>
    load(new URL(spec, "https://fixture.invalid" + ref.identifier).pathname),
  );
  await archive.evaluate();
  assert.match(feed.innerHTML, /Winter training/);
  assert.doesNotMatch(feed.innerHTML, /Foreign notice/);
}

async function run() {
  // Positive control for old clients. This separate emulator namespace
  // never receives the new scoped notice.
  const previous = await initializeTestEnvironment({
    projectId: "demo-legacy-publisher",
    firestore: {
      host: "127.0.0.1",
      port: 8187,
      rules: fs.readFileSync(
        "scripts/production/communications-1374/candidate.firestore.rules",
        "utf8",
      ),
    },
  });
  try {
    await previous.clearFirestore();
    await previous.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), "staff", "coach"), staff),
    );
    await assertSucceeds(
      setDoc(
        doc(
          previous.authenticatedContext("coach").firestore(),
          "paraAnnouncements",
          "legacy",
        ),
        {
          ...post,
          teamId: "law",
          from: "coach",
          fromName: "Staff",
          createdAt: serverTimestamp(),
        },
      ),
    );
  } finally {
    await previous.cleanup();
  }
  const env = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: "127.0.0.1",
      port: 8187,
      rules: fs.readFileSync(kit + "/firestore.rules", "utf8"),
    },
  });
  try {
    await env.clearFirestore();
    const seed = async (path, row) => db.doc(path).set(row);
    await Promise.all([
      seed("staff/coach", staff),
      seed("staff/admin", { ...staff, role: "admin" }),
      seed("staff/east", { ...staff, locationId: "east" }),
      seed("athletes/kid", {
        rosterStatus: "current",
        authUid: "kidAccount",
        parentUid: "parent",
        profileType: "youth",
        academyId: "academy",
        locationId: "west",
        disciplines: { wrestling: { journey: "r2c" } },
      }),
      seed("parentAthleteLinks/family", {
        parentUid: "parent",
        athleteUid: "kid",
        status: "active",
      }),
      ...["west", "east"].map((locationId) =>
        seed("paraAnnouncements/" + locationId, {
          ...post,
          locationId,
          title: locationId === "east" ? "Foreign notice" : post.title,
          academyId: "academy",
          teamId: "law",
          archived: true,
          createdAt: new Date(),
        }),
      ),
    ]);
    const before = await snapshot();
    for (const uid of ["admin", "coach"]) {
      const client = env.authenticatedContext(uid).firestore(),
        old = doc(client, "paraAnnouncements", "west");
      await assertFails(
        setDoc(doc(client, "paraAnnouncements", "legacy"), {
          ...post,
          teamId: "law",
          from: uid,
          fromName: "Staff",
          createdAt: serverTimestamp(),
        }),
      );
      await assertFails(updateDoc(old, { pinned: true }));
      await assertFails(deleteDoc(old));
      await (uid === "admin" ? assertSucceeds : assertFails)(getDoc(old));
    }
    const held = use("./held-bulletin/index.cjs").bulletin;
    const live = use("./bulletin/index.cjs").bulletin;
    const roster = use("./getMyAthlete/index.cjs").getMyAthlete;
    const deny = async (fn) => {
      for (const uid of ["coach", "admin"])
        for (const action of [
          "publish",
          "edit",
          "pin",
          "archive",
          "unarchive",
          "delete",
          "unknown",
        ])
          await assert.rejects(
            coach(
              fn,
              action,
              { id: "west", pinned: true, override: true },
              uid,
            ),
            { code: "unavailable" },
          );
    };
    await deny(held);
    assert.deepEqual(
      (await call(roster, "parent", {})).athletes.map((x) => x.id),
      ["kid"],
    );
    await cached(held, root);
    await cached(held, kit);
    await cached(live, kit);
    assert.deepEqual(await snapshot(), before);
    await assert.rejects(coach(live, "publish", {}, "east"), {
      code: "permission-denied",
    });
    const { id } = await coach(live, "publish", {
      journey: "road2champion",
      scope: "discipline",
      discipline: "wrestling",
    });
    assert.ok(id);
    const after = await snapshot();
    assert.equal(after.length, before.length + 1);
    // Roll back to held scoped code only. Never restore the older broad reader.
    await deny(held);
    await cached(held, root);
    assert.deepEqual(await snapshot(), after);
    console.log(
      "PASS restrictive Rules, held and normal revisions, roster, cached archive, scoped rollback",
    );
  } finally {
    await env.cleanup();
    await db.terminate();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
