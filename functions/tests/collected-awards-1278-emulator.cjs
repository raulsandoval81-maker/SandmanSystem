const assert = require("node:assert/strict");
const {initializeApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");
const projectId = "demo-sandman-awards-1278";
const authHost = "127.0.0.1:19099", dbHost = "127.0.0.1:18080";
assert.equal(process.env.GCLOUD_PROJECT,projectId);
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,authHost);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,dbHost);
const db = getFirestore(initializeApp({projectId}));
const athleteId = "F4_AWARD_FIXTURE";
async function user(name) {
  const r = await fetch("http://"+authHost+"/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key", {
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email:name+"@example.invalid",password:"Fixture-only-2026-password",returnSecureToken:true}),
  });
  const v = await r.json();
  assert.ok(r.ok && v.idToken && v.localId, "Fixture sign-in failed: "+name);
  return v;
}
async function call(account, data, deny) {
  const h = {"Content-Type":"application/json"};
  if (account) h.Authorization = "Bearer " + account.idToken;
  const r = await fetch("http://127.0.0.1:15001/"+projectId+"/us-central1/collectedAthleteAwards", {
    method:"POST",headers:h,body:JSON.stringify({data:{athleteId,...data}}),
  });
  const j = await r.json();
  if (deny) { assert.equal(j.error?.status,deny,JSON.stringify(j.error)); return; }
  assert.ok(r.ok && j.result,JSON.stringify(j.error)); return j.result;
}
(async () => {
  const [athlete,coach,outsider,guardian,unlinked] = await Promise.all(["athlete","coach","outsider","guardian","unlinked"].map(user));
  const fixture = {authUid:athlete.localId,parentUid:guardian.localId,locationId:"local-fixture",
    xp:123,tier:"T1",stripeCount:2,badges:[{tier:"T0",rankName:"Apprentice"}]};
  const root = db.doc("athletes/"+athleteId);
  await Promise.all([root.set(fixture),
    db.doc("staff/"+coach.localId).set({role:"coach",status:"active",locationId:"local-fixture"}),
    db.doc("staff/"+outsider.localId).set({role:"coach",status:"active",locationId:"unrelated-fixture"})]);
  const belt = {kind:"belt",track:"teen",sport:"wrestling",tier:"T0"};
  const badge = {...belt,kind:"badge"};
  const initial = await call(athlete,{action:"read"});
  assert.equal(initial.legacyBadges[0].sport,"");
  assert.equal(initial.records.length,0);
  await call(null,{action:"read"},"UNAUTHENTICATED");
  await call(unlinked,{action:"read"},"PERMISSION_DENIED");
  await call(outsider,{...belt,action:"earn"},"PERMISSION_DENIED");
  await call(athlete,{...belt,action:"earn"},"PERMISSION_DENIED");
  await call(coach,{...belt,action:"present"},"FAILED_PRECONDITION");
  await call(coach,{...badge,action:"earn"},"FAILED_PRECONDITION");
  assert.equal((await call(coach,{...badge,action:"earn",linkLegacy:true})).changed,true);
  assert.equal((await call(coach,{...badge,action:"earn",linkLegacy:true})).changed,false);
  const wins = await Promise.all([call(coach,{...belt,action:"earn"}),call(coach,{...belt,action:"earn"})]);
  assert.equal(wins.filter(x=>x.changed).length,1);
  const earned = await call(guardian,{action:"read"});
  assert.equal(earned.legacyBadges.length,0);
  assert.equal(earned.records.find(x=>x.kind==="belt")?.state,"earned");
  assert.equal((await call(coach,{...belt,action:"present"})).changed,true);
  assert.equal((await call(coach,{...belt,action:"present"})).changed,false);
  const result = await call(athlete,{action:"read"});
  assert.equal(result.records.filter(x=>x.kind==="belt").length,1);
  assert.equal(result.records.find(x=>x.kind==="belt")?.state,"presented");
  assert.equal(result.records.find(x=>x.kind==="badge")?.sport,"wrestling");
  assert.deepEqual((await root.get()).data(),fixture);
  console.log("PASS_EMULATOR collected-awards #1278: signed-in roles, legacy link, duplicate guard, presentation, unchanged progression");
})().catch((error) => { console.error(error); process.exitCode = 1; });
