import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const interruptedRuns = Object.freeze(["1797460592512366048", "1797460688747195126"]);
const project = "sandman-combat-staging";
const lanes = ["spartan", "iron", "honor"];
const scenarios = ["early", "due", "hold", "race"];
const xpCollections = ["xpAwardReceipts", "xpLogs", "xp_logs", "xp_monthly"];
const receiptMonth = "2026-12";
const writesAfter = Date.parse("2026-12-16T23:50:00Z");

export function cleanupTargets(run) {
  assert(interruptedRuns.includes(run), "Unexpected cleanup run");
  const prefix = "staging-xp1208-" + run + "-";
  return { coach: prefix + "coach", athletes: lanes.flatMap(lane => scenarios.map(kind => prefix + lane + "-" + kind)) };
}

export function guardCleanup(env, apply) {
  assert.equal(env.TEST_PROJECT, project);
  assert.equal(env.XP1208_CLEANUP_CONFIRMATION, apply ? "DELETE_XP1208_TWO_STAGING_RUNS" : "PREVIEW_XP1208_TWO_STAGING_RUNS");
  if (apply) assert.match(env.XP1208_CLEANUP_APPROVED_SHA256 ?? "", /^[a-f0-9]{64}$/);
  else assert(!env.XP1208_CLEANUP_APPROVED_SHA256);
}

function marked(data, run) {
  return data?.synthetic === true && data.xp1208AcceptanceRun === run;
}

export function assertRelated(snap, run, uid, anchored) {
  assert.equal(snap.get("uid"), uid);
  assert(marked(snap.data(), run) || (anchored && snap.get("xp1208AcceptanceRun") === undefined &&
    snap.get("synthetic") === undefined), "Related record ownership is not proven");
}

function version(snap) {
  assert(snap.updateTime);
  return String(snap.updateTime.seconds) + ":" + String(snap.updateTime.nanoseconds);
}

export function fingerprint(checkout, docs, users) {
  const data = { project, checkout, runs: interruptedRuns,
    docs: docs.map(d => [d.ref.path, version(d)]).sort((a,b) => a[0].localeCompare(b[0])),
    users: users.map(u => [u.uid, u.metadata.creationTime]).sort((a,b) => a[0].localeCompare(b[0])),
  };
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

async function userFor(auth, run, uid) {
  try {
    const user = await auth.getUser(uid);
    assert.equal(user.uid, uid);
    assert.equal(user.email, uid + "@example.invalid");
    assert(marked(user.customClaims, run) && user.customClaims.environment === "staging");
    assert(user.metadata.creationTime, "Synthetic account creation time missing");
    return user;
  } catch (err) {
    if (err?.code === "auth/user-not-found") return null;
    throw err;
  }
}

async function collect(db, auth) {
  const docs = new Map();
  const users = [];
  function add(snap) {
    if (!snap.exists) return;
    assert(!docs.has(snap.ref.path), "Duplicate planned document");
    docs.set(snap.ref.path, snap);
  }
  async function children(ref, allowed = []) {
    const cols = await ref.listCollections();
    assert(cols.every(col => allowed.includes(col.id)), "Unexpected child collection");
  }
  for (const run of interruptedRuns) {
    const { coach, athletes } = cleanupTargets(run);
    const staffRef = db.doc("staff/" + coach);
    const staff = await staffRef.get();
    assert(!staff.exists || (marked(staff.data(), run) && staff.get("role") === "coach"));
    await children(staffRef);
    add(staff);
    const user = await userFor(auth, run, coach);
    if (user) users.push({ run, uid: user.uid, metadata: user.metadata });

    for (const uid of athletes) {
      const aRef = db.doc("athletes/" + uid), lRef = db.doc("laneSubmissions/" + uid);
      const [a,l] = await db.getAll(aRef,lRef);
      assert(!a.exists || (marked(a.data(), run) && a.get("authUid") === uid && a.get("coachUid") === coach));
      assert(!l.exists || marked(l.data(), run));
      await Promise.all([children(aRef), children(lRef, ["spartanSessions"])]);
      add(a); add(l);
      const anchored = a.exists && l.exists;
      const months = new Set([receiptMonth]);
      const lists = await Promise.all(xpCollections.map(coll => db.collection(coll).where("uid","==",uid).get()));
      for (const list of lists) for (const doc of list.docs) {
        assertRelated(doc, run, uid, anchored);
        const month = doc.get("result.monthKey") ?? doc.get("monthKey") ?? doc.get("month");
        if (month !== undefined) {
          assert.match(month, /^\d{4}-(0[1-9]|1[0-2])$/);
          months.add(month);
        }
        await children(doc.ref);
        add(doc);
      }
      const scopes = ["lifetime/summary", ...[...months].map(m => "months/" + m)];
      for (const scope of scopes) {
        const entries = await db.collection("leaderboards/foundry4/" + scope + "/entries").where("uid","==",uid).get();
        for (const doc of entries.docs) {
          assertRelated(doc, run, uid, anchored);
          await children(doc.ref);
          add(doc);
        }
      }
      const sessions = await lRef.collection("spartanSessions").get();
      for (const doc of sessions.docs) {
        assert(uid.includes("-spartan-") && ["1", "progress"].includes(doc.id));
        assert(marked(doc.data(),run) || (doc.id === "progress" && anchored && doc.get("xp1208AcceptanceRun") === undefined &&
          doc.get("synthetic") === undefined), "Unexpected synthetic session ownership");
        await children(doc.ref);
        add(doc);
      }
    }
  }
  assert(docs.size <= 200, "Cleanup scope exceeded");
  return { docs: [...docs.values()], users };
}

export async function runInterruptedCleanup({ db, auth, checkout, verifyIdle, approvedDigest, receipt, save }) {
  await verifyIdle();
  const plan = await collect(db, auth);
  receipt.digest = fingerprint(checkout, plan.docs, plan.users);
  receipt.documents = plan.docs.map(s => s.ref.path).sort();
  receipt.authUsers = plan.users.map(u => u.uid).sort();
  if (!approvedDigest) {
    receipt.status = "PASS_STAGING_CLEANUP_PREVIEW_NO_WRITES";
    save();
    return;
  }
  assert.equal(receipt.digest, approvedDigest, "Live inventory differs from separately reviewed preview");
  assert(Date.now() >= writesAfter, "Allow outstanding scheduler requests to expire before cleanup");
  receipt.status = "STOP_RECONCILE_CLEANUP";
  save();
  await verifyIdle();

  // Auth has no cross-service transaction. Recheck each exact synthetic account
  // before deleting it. If anything then fails, the receipt remains STOP.
  for (const target of plan.users) {
    const user = await userFor(auth, target.run, target.uid);
    assert(user && user.metadata.creationTime === target.metadata.creationTime);
    await auth.deleteUser(target.uid);
    assert.equal(await userFor(auth, target.run, target.uid), null);
  }
  await verifyIdle();
  if (plan.docs.length) {
    const batch = db.batch();
    for (const snap of plan.docs) batch.delete(snap.ref, { lastUpdateTime: snap.updateTime });
    await batch.commit();
  }
  await verifyIdle();
  const remaining = await collect(db, auth);
  assert(!remaining.docs.length && !remaining.users.length, "Cleanup readback is not empty");
  receipt.status = "PASS_STAGING_CLEANUP_VERIFIED";
  save();
}
