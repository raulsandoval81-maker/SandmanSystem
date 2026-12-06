const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const {initializeApp, deleteApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");
const {ceremonyCommand,nextCeremonyPlan,nextCeremonySlots,ceremonySchedule} = require("../lib/ceremonies/ceremonySchedule");
const project = "demo-testing-walkthrough";
const local = /^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "") && process.env.GCLOUD_PROJECT === project;
if (process.env.REQUIRE_TESTING_EMULATOR === "true" && !local) throw new Error("Isolated local test emulator is required");

const staff = {role:"admin"};
const data = {action:"save",year:2028,quarter:"Q1",date:"2028-02-29",revision:0};

test("uses one global slot per year and quarter and only Admin can save",()=>{
  assert.equal(ceremonyCommand(data,staff).id,"global--2028--Q1");
  assert.throws(()=>ceremonyCommand({...data,track:"f8"},staff),{code:"invalid-argument"});
  assert.throws(()=>ceremonyCommand({...data,locationId:"lompoc"},staff),{code:"invalid-argument"});
  for (const role of ["coach","management","parent"]) {
    assert.throws(()=>ceremonyCommand(data,{role}),{code:"permission-denied"});
  }
  assert.equal(ceremonyCommand({...data,action:"load"},{role:"coach"}).id,"global--2028--Q1");
});
test("validates calendar date and the selected window",()=>{
  for (const variation of [{year:2027,date:"2027-02-29"},{date:"2028-04-01"},{time:"24:00"},{track:"unknown"},{revision:-1}]) {
    assert.throws(()=>ceremonyCommand({...data,...variation},staff),{code:"invalid-argument"});
  }
  assert.equal(ceremonyCommand(data,staff).date,"2028-02-29");
});
test("rejects stale competing saves and makes identical retries idempotent",()=>{
  const first=nextCeremonyPlan(null,data);
  assert.equal(first.revision,1);
  assert.equal(nextCeremonyPlan(first,data),first);
  assert.throws(()=>nextCeremonyPlan(first,{...data,date:"2028-03-05"}),{code:"aborted"});
  assert.equal(nextCeremonyPlan(first,{...data,date:"2028-03-05",revision:1}).revision,2);
});
test("finds the graduation quarter and the immediately following quarter",()=>{
  assert.deepEqual(nextCeremonySlots("2027-12-31").map(x=>x.id),["global--2027--Q4","global--2028--Q1"]);
  assert.deepEqual(nextCeremonySlots("2028-02-29").map(x=>x.id),["global--2028--Q1","global--2028--Q2"]);
  assert.throws(()=>nextCeremonySlots("2027-02-29"),{code:"invalid-argument"});
});
test("authenticated planners share a durable staff-only schedule without changing progression",{skip:!local},async()=>{
  const app=initializeApp({projectId:project}), db=getFirestore(app), key=randomUUID();
  const locationId="fixture-"+key, one="admin-"+key, two="second-admin-"+key, manager="management-"+key, coach="coach-"+key, outsider="outsider-"+key, inactive="inactive-"+key, parent="parent-"+key;
  const draft={...data};
  const ref=db.doc("coachCeremonySchedules/global--2028--Q1");
  const second=db.doc("coachCeremonySchedules/global--2028--Q2");
  const athlete=db.doc("athletes/F4_TEST_"+key);
  const before={rankName:"Apprentice",xp:1000,xpLifetime:4321,testing:{state:"COOLDOWN"},certificate:{ready:true}};
  const run=(uid,payload)=>ceremonySchedule.run({...(uid?{auth:{uid}}:{}),data:payload});
  try {
    for (const [uid,role,status,loc] of [[one,"admin","active",locationId],[two,"admin","active",locationId],[manager,"management","active","other"],[coach,"coach","active",locationId],[outsider,"athlete","active","other"],[inactive,"management","inactive",locationId],[parent,"parent","active",locationId]]) {
      await db.doc("staff/"+uid).set({role,status,locationIds:[loc]});
    }
    await athlete.set(before);
    assert.equal((await run(one,{...draft,action:"load"})).plan,null);
    for(const uid of [outsider,inactive,parent]) {
      await assert.rejects(run(uid,draft),{code:"permission-denied"});
      await assert.rejects(run(uid,{...draft,action:"load"}),{code:"permission-denied"});
    }
    await assert.rejects(run(null,draft),{code:"unauthenticated"});
    const created=await run(one,draft);
    assert.deepEqual(created,{plan:{date:data.date,revision:1}});
    assert.deepEqual(await run(two,{...draft,action:"load"}),created);
    assert.deepEqual(await run(coach,{...draft,action:"load"}),created);
    assert.deepEqual(await run(manager,{...draft,action:"load"}),created);
    for (const uid of [coach,manager]) {
      await assert.rejects(run(uid,{...draft,revision:1,date:"2028-03-07"}),{code:"permission-denied"});
    }
    assert.equal((await run(two,{action:"load",year:2028,quarter:"Q2"})).plan,null);
    assert.equal((await run(two,{...draft,revision:1,date:"2028-03-05"})).plan.revision,2);
    await assert.rejects(run(one,{...draft,date:"2028-03-07"}),{code:"aborted"});
    const next = afterDate => run(coach,{action:"next",afterDate});
    assert.equal((await next("2028-02-29")).plan.date,"2028-03-05");
    assert.deepEqual(await next("2028-03-05"),{plan:null,year:2028,quarter:"Q2"});
    await run(two,{...draft,quarter:"Q2",date:"2028-06-05"});
    assert.equal((await next("2028-03-05")).plan.date,"2028-06-05");
    assert.equal((await run(manager,{action:"next",afterDate:"2028-03-28"})).plan.date,"2028-06-05");
    await assert.rejects(run(parent,{action:"next",afterDate:"2028-03-05"}),{code:"permission-denied"});
    const saved=(await ref.get()).data();
    assert.equal(saved.updatedBy,two);
    assert.equal(saved.createdBy,one);
    assert.deepEqual((await athlete.get()).data(),before);
    assert.equal((await athlete.collection("promotionHistory").get()).size,0);
    // An unauthenticated direct Firestore request is denied under the actual compiled rules.
    const direct=await fetch("http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/projects/"+project+"/databases/(default)/documents/"+ref.path);
    assert.equal(direct.status,403);
  } finally {
    await Promise.all([ref,second,athlete,...[one,two,manager,coach,outsider,inactive,parent].map(uid=>db.doc("staff/"+uid))].map(d=>d.delete()));
    await db.terminate(); await deleteApp(app);
  }
});
