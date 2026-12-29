"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "") ||
    process.env.GCLOUD_PROJECT !== "demo-sandman-safety") {
  throw new Error("Safety access tests require the isolated loopback demo-sandman-safety emulator.");
}
const app = initializeApp({ projectId: "demo-sandman-safety" });
const db = getFirestore(app);
const { getCoachSafetyProfile } = require("../lib/modules/getCoachSafetyProfile");
const prefix = "synthetic_safety_";
const id = name => prefix + name;
const ref = (collection, name) => db.collection(collection).doc(id(name));
function call(actor, subject, extra = {}, provider = "password") {
  return getCoachSafetyProfile.run({ auth: actor ? { uid: id(actor), token: { firebase: { sign_in_provider: provider } } } : undefined,
    data: { athleteId: id(subject), ...extra } });
}
const approved = (athlete, extra = {}) => ({
  approvedUid: id(athlete), minted: true, status: "approved", used: true, approved: true,
  emergency: { name: "Synthetic Contact", phoneDigits: "5550101234" }, medical: "Synthetic allergy note",
  ownerUid: id("guardian"), privateWaiver: "NOT TO BE RETURNED", ...extra
});
const fixtures = [
  ["staff", "coach", { role: "coach", status: "active", locationIds: ["synthetic-sy"] }],
  ["staff", "both", { role: "coach", status: "active", locationIds: ["synthetic-sy", "synthetic-lompoc"] }],
  ["staff", "outside", { role: "coach", status: "active", locationIds: ["synthetic-outside"] }],
  ["staff", "direct", { role: "coach", status: "active", locationIds: [] }],
  ["staff", "inactive", { role: "coach", status: "inactive", locationIds: ["synthetic-sy"] }],
  ["staff", "management", { role: "management", status: "active", locationIds: ["synthetic-sy"] }],
  ["staff", "admin", { role: "admin", status: "active" }],
  ["athletes", "a", { locationId: "synthetic-sy", coachIds: [id("direct")], xp: 123, parentUid: id("guardian") }],
  ["athletes", "b", { locationId: "synthetic-lompoc", xp: 456 }],
  ["athletes", "existing", { locationId: "synthetic-sy", emergency: { name: "Updated contact", phoneDigits: "5550100000" }, medical: "None", xp: 1 }],
  ["athletes", "partial", { locationId: "synthetic-sy", emergency: { name: "Current partial contact" } }],
  ["athletes", "empty", { locationId: "synthetic-sy" }],
  ["athletes", "ambiguous", { locationId: "synthetic-sy" }],
  ["intakes", "a", approved("a")],
  ["intakes", "b", approved("b")],
  ["intakes", "existing", approved("existing")],
  ["intakes", "partial", approved("partial")],
  ["intakes", "unapproved", approved("empty", { approved: false })],
  ["intakes", "addsport", approved("empty", { minted: false, attachedSport: true, mode: "add_sport" })],
  ["intakes", "ambiguous1", approved("ambiguous")],
  ["intakes", "ambiguous2", approved("ambiguous")],
];
let before;
test.before(async () => {
  const batch = db.batch();
  fixtures.forEach(([c,n,v]) => batch.set(ref(c,n),v));
  await batch.commit();
  before = await Promise.all(fixtures.map(async ([c,n]) => (await ref(c,n).get()).data()));
});
test.after(async () => {
  try {
    const after = await Promise.all(fixtures.map(async ([c,n]) => (await ref(c,n).get()).data()));
    assert.deepEqual(after,before,"all safety, athlete and staff fixtures unchanged");
    for (const c of ["staff","athletes","intakes"]) assert.equal((await db.collection(c).get()).size,fixtures.filter(([col])=>col===c).length);
  } finally {
    const batch = db.batch(); fixtures.forEach(([c,n]) => batch.delete(ref(c,n))); await batch.commit();
    for (const c of ["staff","athletes","intakes"]) assert.equal((await db.collection(c).get()).size,0);
    await deleteApp(app);
  }
});
test("authorized Coach sees only safety subset from approved original intake",async()=>{
  assert.deepEqual(await call("coach","a"),{ athleteId:id("a"),emergency:{name:"Synthetic Contact",phone:"5550101234"}, emergencySource:"enrollment",medical:"Synthetic allergy note",medicalSource:"enrollment",enrollmentStatus:"matched" });
});
test("a Coach covering both cities and an Admin can read; a home-only Coach cannot read another city",async()=>{
  assert.equal((await call("both","b")).medicalSource,"enrollment");
  assert.equal((await call("admin","b")).medicalSource,"enrollment");
  await assert.rejects(call("coach","b"),{code:"permission-denied"});
});
test("direct athlete assignment is honored, not arbitrary location or intake supplied by caller",async()=>{
  assert.equal((await call("direct","a")).medicalSource,"enrollment");
  await assert.rejects(call("direct","b",{locationId:"synthetic-sy",intakeId:id("a")}),{code:"permission-denied"});
});
test("unrelated staff, inactive staff, parent, athlete, management, anonymous, unauthenticated denied",async()=>{
  for(const actor of ["outside","inactive","guardian","a","management"])
    await assert.rejects(call(actor,"a"),{code:"permission-denied"});
  await assert.rejects(call("coach","a",{},"anonymous"),{code:"unauthenticated"});
  await assert.rejects(call(null,"a"),{code:"unauthenticated"});
});
test("invalid and unknown athlete IDs cannot disclose enrollment information",async()=>{
  await assert.rejects(call("coach","a",{athleteId:"a/b"}),{code:"invalid-argument"});
  await assert.rejects(call("coach","does_not_exist"),{code:"permission-denied"});
});
test("canonical existing updated data wins including explicit no medical notes",async()=>{
  const result=await call("coach","existing",{intakeId:id("a")});
  assert.deepEqual(result.emergency,{name:"Updated contact",phone:"5550100000"});
  assert.equal(result.medical,"None");
  assert.equal(result.enrollmentStatus,"not-needed");
});
test("partial current contact never mixes with another source phone; medical can fall back",async()=>{
  const result=await call("coach","partial");
  assert.deepEqual(result.emergency,{name:"Current partial contact",phone:""});
  assert.equal(result.emergencySource,"athlete");
  assert.equal(result.medicalSource,"enrollment");
});
test("unapproved and add-sport records never supply safety information",async()=>{
  const result=await call("coach","empty");
  assert.equal(result.emergencySource,"missing");
  assert.equal(result.medicalSource,"missing");
  assert.equal(result.enrollmentStatus,"not-found");
});
test("ambiguous original enrollment fails closed without selecting either record",async()=>{
  const result=await call("coach","ambiguous");
  assert.equal(result.enrollmentStatus,"ambiguous");
  assert.equal(result.emergencySource,"missing");
  assert.equal(result.medicalSource,"missing");
});
