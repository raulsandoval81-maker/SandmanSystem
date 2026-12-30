// Exercise the packaged export in a fresh emulator, without a deployed endpoint.
const assert = require("node:assert/strict");
const {test} = require("node:test");
const {recoverGuardianInvitation21: callable} = require("./index.js");
const {getFirestore} = require("firebase-admin/firestore");
test("packaged callable denies wrong role and wrong site before inspection", async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18130");
  assert.equal(process.env.GCLOUD_PROJECT, "demo-recovery21");
  const data = {mode:"inspect", confirmedRecipient:"synthetic@example.test"};
  const call = uid => callable.run({data,auth:{uid}});
  await assert.rejects(call("missing"), {code:"permission-denied"});
  const db = getFirestore();
  t.after(() => db.terminate());
  assert.equal(db.projectId, "demo-recovery21");
  await db.doc("proposals/P-000021").create({locationId:"A"});
  for (const [uid,role,locationId] of [["coach","coach","A"],["other","management","B"]]) {
    await db.doc("staff/"+uid).create({role,locationId,status:"active"});
    await assert.rejects(call(uid), {code:"permission-denied"});
  }
});
