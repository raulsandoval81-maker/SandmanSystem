const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const {initializeApp, deleteApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");
const {ceremonyCommand,nextCeremonyPlan,ceremonySchedule} = require("../lib/ceremonies/ceremonySchedule");
const project = "demo-testing-walkthrough";
const local = /^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "") && process.env.GCLOUD_PROJECT === project;
if (process.env.REQUIRE_TESTING_EMULATOR === "true" && !local) throw new Error("Isolated local test emulator is required");

const staff = {role:"management", staff:{locationIds:["santa-ynez-valley"]}};
const data = {action:"save",locationId:"santa-ynez-valley",year:2028,quarter:"Q1",track:"f4",date:"2028-02-29",time:"18:15",revision:0};

test("keys each ceremony by location, year, quarter and track",()=>{
  assert.equal(ceremonyCommand(data,staff).id,"santa-ynez-valley--2028--Q1--f4");
  assert.notEqual(ceremonyCommand({...data,track:"f8"},staff).id,ceremonyCommand(data,staff).id);
  assert.throws(()=>ceremonyCommand({...data,locationId:"lompoc"},staff),{code:"permission-denied"});
  assert.throws(()=>ceremonyCommand({...data,locationId:"../staff"},staff),{code:"invalid-argument"});
});
test("validates calendar date, Pacific time and the selected window",()=>{
  for (const variation of [{year:2027,date:"2027-02-29"},{date:"2028-04-01"},{time:"24:00"},{date:"2028-03-12",time:"02:30"},{date:"2028-11-05",quarter:"Q4",time:"01:15"},{track:"unknown"},{revision:-1}]) {
    assert.throws(()=>ceremonyCommand({...data,...variation},staff),{code:"invalid-argument"});
  }
  assert.equal(ceremonyCommand(data,staff).time,"18:15");
});
test("rejects stale competing saves and makes identical retries idempotent",()=>{
  const first=nextCeremonyPlan(null,data);
  assert.equal(first.revision,1);
  assert.equal(nextCeremonyPlan(first,data),first);
  assert.throws(()=>nextCeremonyPlan(first,{...data,time:"19:00"}),{code:"aborted"});
  assert.equal(nextCeremonyPlan(first,{...data,time:"19:00",revision:1}).revision,2);
});
test("authenticated planners share a durable staff-only schedule without changing progression",{skip:!local},async()=>{
  const app=initializeApp({projectId:project}), db=getFirestore(app), key=randomUUID();
  const locationId="fixture-"+key, one="management-"+key, two="second-management-"+key, admin="admin-"+key, coach="coach-"+key, outsider="outsider-"+key, inactive="inactive-"+key, parent="parent-"+key;
  const draft={...data,locationId};
  const ref=db.doc("coachCeremonySchedules/"+locationId+"--2028--Q1--f4");
  const athlete=db.doc("athletes/F4_TEST_"+key);
  const before={rankName:"Apprentice",xp:1000,xpLifetime:4321,testing:{state:"COOLDOWN"},certificate:{ready:true}};
  const run=(uid,payload)=>ceremonySchedule.run({...(uid?{auth:{uid}}:{}),data:payload});
  try {
    for (const [uid,role,status,loc] of [[one,"management","active",locationId],[two,"management","active",locationId],[admin,"admin","active",locationId],[coach,"coach","active",locationId],[outsider,"management","active","other"],[inactive,"management","inactive",locationId],[parent,"parent","active",locationId]]) {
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
    assert.deepEqual(created,{plan:{date:data.date,time:data.time,revision:1},timeZone:"America/Los_Angeles"});
    assert.deepEqual(await run(two,{...draft,action:"load"}),created);
    assert.deepEqual(await run(coach,{...draft,action:"load"}),created);
    await assert.rejects(run(admin,{...draft,revision:1,time:"20:00"}),{code:"permission-denied"});
    assert.deepEqual(await run(admin,{...draft,action:"load"}),created);
    assert.equal((await run(admin,{...draft,action:"load",locationId:"santa-ynez-valley"})).plan,null);
    await assert.rejects(run(coach,{...draft,revision:1,time:"20:00"}),{code:"permission-denied"});
    assert.equal((await run(two,{...draft,track:"f8",action:"load"})).plan,null);
    assert.equal((await run(two,{...draft,revision:1,time:"19:00"})).plan.revision,2);
    await assert.rejects(run(one,{...draft,time:"20:00"}),{code:"aborted"});
    const saved=(await ref.get()).data();
    assert.equal(saved.updatedBy,two);
    assert.equal(saved.createdBy,one);
    assert.deepEqual((await athlete.get()).data(),before);
    assert.equal((await athlete.collection("promotionHistory").get()).size,0);
    // An unauthenticated direct Firestore request is denied under the actual compiled rules.
    const direct=await fetch("http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/projects/"+project+"/databases/(default)/documents/"+ref.path);
    assert.equal(direct.status,403);
  } finally {
    await Promise.all([ref,athlete,...[one,two,admin,coach,outsider,inactive,parent].map(uid=>db.doc("staff/"+uid))].map(d=>d.delete()));
    await db.terminate(); await deleteApp(app);
  }
});
