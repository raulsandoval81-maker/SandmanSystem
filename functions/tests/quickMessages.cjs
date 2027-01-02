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
      rosterStatus: "current", locationId: "west", discipline: "wrestling",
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
    assert.ok((await call("c","list",{unreadOnly:true})).threads.some(t=>t.id===id));
    await open("c");
    assert.ok(!(await call("c","list",{unreadOnly:true})).threads.some(t=>t.id===id));
    await call("c","send",{id,body:"Coach reply"});
    assert.ok((await call("kid","list",{unreadOnly:true})).threads.some(t=>t.id===id));
    assert.ok((await call("p","list",{unreadOnly:true})).threads.some(t=>t.id===id));
    await open("kid");
    assert.ok(!(await call("kid","list",{unreadOnly:true})).threads.some(t=>t.id===id));
    assert.ok((await call("p","list",{unreadOnly:true})).threads.some(t=>t.id===id));
    await call("kid","send",{id,body:"Athlete reply"});
    assert.ok((await call("c","list",{unreadOnly:true})).threads.some(t=>t.id===id));
    for (let n = 0; n < 7; n++) await call("c", "send", { id, body: "Reply" });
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

test("Coach initiation is scoped, private, and guardian-aware", async ()=>{
  const staff={status:"active",role:"coach",locationId:"init-west",academyId:"init-academy",disciplineIds:["wrestling"],programIds:["wrestling-youth"]};
  const athlete={rosterStatus:"current",locationId:"init-west",academyId:"init-academy",discipline:"wrestling",programId:"wrestling-youth",coachUid:"init-coach",authUid:"init-kid",fullName:"Synthetic Youth",dob:dob(12)};
  await Promise.all([
    set("staff/init-coach",staff),
    set("staff/init-other",staff),
    set("staff/init-manager",{...staff,role:"management"}),
    set("athletes/init-youth",athlete),
    set("athletes/init-denied",{...athlete,authUid:"init-denied-kid",locationId:"east"}),
    set("athletes/init-boxing",{...athlete,authUid:"init-boxing-kid",discipline:"boxing"}),
    set("athletes/init-program",{...athlete,authUid:"init-program-kid",programId:"boxing-youth"}),
    set("athletes/init-archived",{...athlete,authUid:"init-archived-kid",rosterStatus:"archived"}),
    set("athletes/init-assigned-other",{...athlete,coachUid:"init-other",coachIds:["init-coach"],authUid:"init-other-kid"}),
    set("parents/init-parent",{fullName:"Synthetic Guardian"}),
    set("parents/init-parent2",{fullName:"Second Guardian"}),
    set("parentAthleteLinks/init-guardian",{parentUid:"init-parent",athleteUid:"init-youth",status:"active"}),
    set("parentAthleteLinks/init-guardian2",{parentUid:"init-parent2",athleteUid:"init-youth",status:"active"}),
    set("parentAthleteLinks/init-revoked",{parentUid:"init-revoked",athleteUid:"init-youth",status:"inactive"}),
  ]);
  const coach=(action,data={})=>call("init-coach",action,data);
  const payload={athleteId:"init-youth",mode:"parent",guardianUid:"init-parent",subject:"Practice follow-up",body:"Synthetic fixture only."};
  assert.deepEqual((await coach("coachRoster")).athletes.map(a=>a.athleteId),["init-youth"]);
  await deny(call("init-manager","coachRoster"));
  await deny(call("init-kid","coachRoster"));
  for(const athleteId of ["init-denied","init-boxing","init-program","init-archived","init-assigned-other"]) {
    await deny(coach("coachRecipients",{athleteId}));
    await deny(coach("coachCreate",{...payload,athleteId}));
  }
  assert.deepEqual((await coach("coachRecipients",{athleteId:"init-youth"})).recipients.map(x=>x.guardianUid),["init-parent","init-parent2"]);
  await deny(coach("coachCreate",{...payload,guardianUid:"init-revoked"}));
  await deny(call("init-other","coachCreate",payload));
  await deny(call("init-parent","coachCreate",payload));
  await deny(coach("coachCreate",{...payload,mode:"teen"}));
  const {id:privateId}=await coach("coachCreate",payload);
  const {id:secondId}=await coach("coachCreate",{...payload,guardianUid:"init-parent2"});
  assert.notEqual(privateId,secondId);
  assert.equal((await call("init-parent","open",{id:privateId})).messages[0].from,"coach");
  await deny(call("init-parent2","open",{id:privateId}));
  await deny(call("init-kid","open",{id:privateId}));
  await deny(call("init-manager","open",{id:privateId}));
  const own=(await coach("list")).threads;
  assert.equal(own.find(t=>t.id===privateId).contactId,"init-parent");
  assert.equal(own.find(t=>t.id===secondId).contactId,"init-parent2");
  await set("parentAthleteLinks/init-guardian",{status:"inactive"});
  await deny(coach("coachCreate",payload));
  await deny(call("init-parent","open",{id:privateId}));
  await set("parentAthleteLinks/init-guardian",{status:"active"});
  await set("athletes/init-youth",{dob:dob(15)});
  await deny(coach("coachCreate",{...payload,mode:"teen"}));
  await quickMessages.run({auth:{uid:"init-parent",token:{email_verified:true}},data:{action:"consent",athleteId:"init-youth",enabled:true}});
  assert.ok((await coach("coachRecipients",{athleteId:"init-youth"})).recipients.some(r=>r.mode==="teen"));
  const {id:teenId}=await coach("coachCreate",{...payload,mode:"teen"});
  assert.equal((await call("init-kid","open",{id:teenId})).messages[0].from,"coach");
  assert.equal((await call("init-parent","open",{id:teenId})).messages.length,1);
  await deny(call("init-parent","send",{id:teenId,body:"Denied"}));
  const quotas=await db.collection("routineRequestDays").get();
  assert.ok(!quotas.docs.some(d=>d.id.startsWith("init-youth_")));
  const alert=await db.collection("parentInbox").where("athleteId","==","init-youth").get();
  assert.ok(alert.docs.some(d=>d.data().parentUid==="init-parent" && d.data().type==="TEEN_MESSAGE"));
  await quickMessages.run({auth:{uid:"init-parent",token:{email_verified:true}},data:{action:"consent",athleteId:"init-youth",enabled:false}});
  await deny(coach("coachCreate",{...payload,mode:"teen"}));
  await set("athletes/init-youth",{dob:dob(18)});
  const {id:adultId}=await coach("coachCreate",{...payload,mode:"adult"});
  await deny(call("init-parent","open",{id:adultId}));
  assert.equal((await call("init-kid","open",{id:adultId})).messages[0].from,"coach");
});

test("receipts are per account, independent of pin state and shared across sessions", async () => {
  const { bulletin } = require("../lib/modules/parent/bulletin");
  const session = (uid, role, athleteId) => (data) =>
    bulletin.run({ auth: { uid }, data: { role, athleteId, ...data } });
  const base = {
    teamId: "law", locationId: "west",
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
      rosterStatus: "current", authUid: "user-" + profileType,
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
      teamId: "law", locationId: "west",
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

test("notification policy retains records but excludes expired counts and separates schedule", async () => {
 const {getParentInbox}=require("../lib/modules/parent/getParentInbox");
 const {bulletinArchived,parentArchived}=require("../lib/modules/parent/notificationPolicy");
 const now=Date.now(),old=new Date(now-31*86400000);
 await set("athletes/polish",{authUid:"polish-kid",locationId:"polish-west",discipline:"wrestling",age:12});
 await set("parentAthleteLinks/polish_link",{parentUid:"polish-parent",athleteUid:"polish",status:"active"});
 const base={parentUid:"polish-parent",athleteId:"polish",read:false,createdAt:new Date()};
 for(const [id,patch] of Object.entries({stripe:{type:"XP_MILESTONE"},cooldown:{type:"COOLDOWN_STARTED"},old:{type:"COACH_NOTE",createdAt:old},pinned:{type:"PROMOTED",archived:true},schedule:{type:"TOURNAMENT_POSTED"}}))await set("parentInbox/polish_"+id,{...base,...patch});
 const call=data=>getParentInbox.run({auth:{uid:"polish-parent"},data});
 const active=await call({});
 assert.equal(active.unreadCount,2);assert.equal(active.scheduleUnreadCount,1);
 assert.equal((await call({surface:"schedule"})).items[0].id,"polish_schedule");
 const archive=await call({archive:true});assert.equal(archive.items.length,2);
 assert.ok(archive.items.every(x=>x.archived&&x.read));assert.equal((await db.doc("parentInbox/polish_old").get()).exists,true);
 assert.equal((await call({countOnly:true})).unreadCount,2);
 assert.ok(bulletinArchived({createdAt:new Date(now-15*86400000)},now));
 assert.equal(bulletinArchived({createdAt:old,pinned:true},now),false);
 assert.ok(bulletinArchived({createdAt:old,pinned:true,expiresAt:new Date(now-1)},now));
 assert.equal(parentArchived({createdAt:new Date(now-29*86400000)},now),false);
 await set("parentAthleteLinks/polish_link",{revokedAt:new Date()});
 assert.equal((await call({archive:true})).items.length,0);
});

test("schedule publisher emits only genuine relevant changes with one shared read receipt",async()=>{
 const {schedulePublicationDelta,scheduleNoticeForAthlete}=require("../lib/modules/parent/scheduleNoticePolicy");
 const {scheduleChangeNotices}=require("../lib/modules/parent/scheduleChangeNotices");
 const {bulletin}=require("../lib/modules/parent/bulletin");
 const id="polish-west";
 const row={title:"Youth Wrestling",day:"Monday",start:"18:00",end:"19:00",audience:"discipline",discipline:"wrestling",category:"combat"};
 const base={locationId:id,status:"published",locationName:"West",weekly:[row],events:[],banner:{active:false}};
 assert.equal(schedulePublicationDelta(id,base,{...base,publishedAt:new Date()}),null);
 const next={...base,weekly:[{...row,start:"18:30"}]};
 const delta=schedulePublicationDelta(id,base,next);assert.equal(delta.changes.length,2);
 assert.equal(scheduleNoticeForAthlete(delta,"x",{locationId:"east",age:12,discipline:"wrestling"},[]),null);
 assert.equal(scheduleNoticeForAthlete(delta,"x",{locationId:id,age:12,discipline:"boxing"},[]),null);
 assert.equal(scheduleNoticeForAthlete(delta,"x",{locationId:id,age:16,discipline:"wrestling"},[]),null);
 assert.ok(scheduleNoticeForAthlete(delta,"x",{locationId:id,age:12,discipline:"wrestling"},[]));
 const event={id:"synthetic-polish-1",time:new Date().toISOString(),params:{locationId:id},data:{before:{data:()=>base},after:{exists:true,data:()=>next}}};
 await scheduleChangeNotices.run(event);await scheduleChangeNotices.run(event);
 const docs=await db.collection("scheduleNotices").where("locationId","==",id).get();assert.equal(docs.size,1);
 const n=docs.docs[0].id;
 await set("athletes/polish-west-child",{locationId:id,age:12,discipline:"wrestling",authUid:"polish-west-kid"});
 await set("parentAthleteLinks/polish-west-parent",{parentUid:"polish-west-guardian",athleteUid:"polish-west-child",status:"active"});
 const call=(uid,data)=>bulletin.run({auth:{uid},data:{role:"parent",athleteId:"polish-west-child",...data}});
 const first=await call("polish-west-guardian",{surface:"schedule"});
 assert.equal(first.unreadCount,1);assert.match(first.items[0].message,/18:30/);
 assert.equal((await call("polish-west-guardian",{})).items.some(x=>x.id===n),false);
 await deny(call("stranger",{surface:"schedule",readId:n}));
 await call("polish-west-guardian",{surface:"schedule",readId:n});
 assert.equal((await call("polish-west-guardian",{surface:"schedule",countOnly:true})).unreadCount,0);
 const athlete=(uid,data)=>bulletin.run({auth:{uid},data:{role:"athlete",athleteId:"polish-west-child",surface:"schedule",...data}});
 assert.equal((await athlete("polish-west-kid",{})).unreadCount,1);
 await deny(athlete("stranger",{readId:n}));
 await athlete("polish-west-kid",{readId:n});
 assert.equal((await athlete("polish-west-kid",{countOnly:true})).unreadCount,0);
 await set("athletes/polish-west-child",{parentUid:"legacy-guardian"});
 assert.equal((await call("legacy-guardian",{surface:"schedule"})).unreadCount,1);
 await set("parentAthleteLinks/legacy-polish-revoked",{parentUid:"legacy-guardian",athleteUid:"polish-west-child",status:"inactive",revokedAt:new Date()});
 await deny(call("legacy-guardian",{surface:"schedule"}));
});

test("new family resources are explicitly scoped releases, not bulletin duplicates", async()=>{
 const {bulletin}=require("../lib/modules/parent/bulletin");
 await set("athletes/resource-child",{authUid:"resource-kid",locationId:"resource-west",age:12,discipline:"wrestling"});
 await set("parentAthleteLinks/resource-link",{parentUid:"resource-parent",athleteUid:"resource-child",status:"active"});
 const base={teamId:"law",category:"Family Resource",audienceType:"parents",locationId:"resource-west",createdAt:new Date(),title:"New guide",message:"Read the family guide",resourceUrl:"/parent/system/handouts/new-guide.html"};
 await set("paraAnnouncements/resource-new",base);
 await set("paraAnnouncements/resource-invalid",{...base,resourceUrl:"https://example.invalid"});
 const r=(uid,data)=>bulletin.run({auth:{uid},data:{role:"parent",athleteId:"resource-child",...data}});
 const pages=async(data={})=>{
   let after=null,items=[],unreadCount=0;
   do{const page=await r("resource-parent",{...data,after});items.push(...page.items);unreadCount+=page.unreadCount;after=page.next;}while(after);
   return {items,unreadCount};
 };
 const view=await pages({surface:"resources"});
 assert.equal(view.unreadCount,1);
 assert.equal(view.items[0].resourceUrl,base.resourceUrl);
 assert.equal((await pages({})).items.some(x=>x.id==="resource-new"),false);
 await deny(r("resource-parent",{readId:"resource-new"}));
 await deny(r("stranger",{surface:"resources",readId:"resource-new"}));
 await r("resource-parent",{surface:"resources",readId:"resource-new"});
 assert.equal((await pages({surface:"resources",countOnly:true})).unreadCount,0);
});

test("document-ID notice cursors work without timestamps and preserve guardian denials", async () => {
  const { bulletin } = require("../lib/modules/parent/bulletin");
  const { getMyAthlete } = require("../lib/modules/parent/getMyAthlete");
  const uid = "cursor-parent", locationId = "cursor-west";
  const ids = ["CursorChild", "cursorSibling"];
  for (const id of ids) {
    await set("athletes/" + id, { rosterStatus: "current", authUid: id + "-self", parentUid: uid, locationId, age: 12, discipline: "wrestling" });
    await set("parentAthleteLinks/" + id, { parentUid: uid, athleteUid: id, status: "active" });
  }
  const roster = await getMyAthlete.run({ auth: { uid, token: {} }, data: {} });
  assert.deepEqual(roster.athletes.map(a => a.id).sort(), [...ids].sort());
  const read = (surface, data = {}, athleteId = ids[0], caller = uid) =>
    bulletin.run({ auth: { uid: caller }, data: { role: "parent", athleteId, surface, ...data } });
  // Existing resource fixtures must not affect page-boundary counts.
  const prior = await db.collection("paraAnnouncements").where("category", "==", "Family Resource").get();
  for (const doc of prior.docs) await doc.ref.delete();
  for (const surface of ["schedule", "resources"]) {
    const collection = surface === "schedule" ? "scheduleNotices" : "paraAnnouncements";
    const base = surface === "schedule"
      ? { locationId, banner: { text: "Synthetic schedule change" } }
      : { locationId, teamId: "law", audienceType: "parents", category: "Family Resource", resourceUrl: "/parent/system/handouts/test.html" };
    let seeded = 0;
    for (const count of [30, 31, 61]) {
      const batch = db.batch();
      for (; seeded < count; seeded++) batch.set(db.doc(collection + "/" + surface + "-" + String(seeded).padStart(3, "0")), base);
      await batch.commit();
      for (const countOnly of [false, true]) {
        let after = null, pages = 0, unread = [];
        do {
          const page = await read(surface, { after, countOnly });
          pages++;
          assert.ok(page.items.length <= 30);
          assert.ok(page.unreadIds.length <= 30);
          unread.push(...page.unreadIds);
          after = page.next;
          if (after) assert.deepEqual(Object.keys(after), ["id"]);
          assert.ok(pages <= 3);
        } while (after);
        assert.equal(pages, Math.ceil(count / 30));
        assert.equal(unread.length, count);
        assert.equal(new Set(unread).size, count);
      }
    }
    const first = await read(surface);
    const noticeId = first.items[0].id;
    assert.equal((await read(surface, { readId: noticeId })).changed, true);
    assert.equal((await read(surface, {}, ids[1])).items.find(n => n.id === noticeId).unread, false);
    await deny(read(surface, { after: { id: "../bad" } }));
    await deny(read(surface, {}, ids[0], "cursor-stranger"));
    await deny(read(surface, {}, ids[0].toUpperCase()));
    await set("athletes/" + ids[0], { authUid: uid });
    await deny(read(surface));
    await set("athletes/" + ids[0], { authUid: ids[0] + "-self" });
    await set("parentAthleteLinks/" + ids[0], { status: "inactive" });
    await deny(read(surface));
    await set("parentAthleteLinks/" + ids[0], { status: "active", revokedAt: new Date() });
    await deny(read(surface));
    await db.doc("parentAthleteLinks/" + ids[0]).set({ parentUid: uid, athleteUid: ids[0], status: "active" });
  }
  await deny(read(undefined, { after: { id: "test00" } }));
});


test("Bulletin denial diagnostics log only fixed reasons and keep public errors generic", async (t) => {
  const { bulletin } = require("../lib/modules/parent/bulletin");
  const logger = require("firebase-functions/logger");
  const logs = [];
  t.mock.method(logger, "warn", (...args) => logs.push(args));
  const id = "diagnostic-child", uid = "diagnostic-parent";
  const call = (auth, data = {}) => bulletin.run({ auth, data: { role: "parent", athleteId: id, ...data } });
  const reject = async (invoke, reason) => {
    const before = logs.length;
    await assert.rejects(invoke(), e => e.code === "permission-denied" && e.message === "Notice unavailable" && e.details === undefined);
    assert.deepEqual(logs.slice(before), [["bulletin_denied", { reason }]]);
  };
  await reject(() => call(undefined), "auth_required");
  await reject(() => call({ uid, token: { firebase: { sign_in_provider: "anonymous" } } }), "anonymous_session");
  await reject(() => call({ uid }, { athleteId: "../invalid" }), "invalid_athlete_id");
  await reject(() => call({ uid }), "athlete_missing");
  await set("athletes/" + id, { authUid: "diagnostic-self", locationId: "diagnostic-west", age: 12, discipline: "wrestling" });
  await reject(() => call({ uid }), "guardian_not_authorized");
  await set("parentAthleteLinks/diagnostic-child", { parentUid: uid, athleteUid: id, status: "inactive" });
  await reject(() => call({ uid }), "guardian_explicit_denial");
  await set("parentAthleteLinks/diagnostic-child", { status: "active" });
  await set("athletes/" + id, { authUid: uid });
  await reject(() => call({ uid }), "parent_self_account");
});

test("Parent Bulletin uses the exact linked Youth ID and a separate account", async () => {
  const { bulletin } = require("../lib/modules/parent/bulletin");
  const { getMyAthlete } = require("../lib/modules/parent/getMyAthlete");
  const uid = "family-review", id = "YouthReview", locationId = "review-west";
  const auth = { uid, token: {} };
  await set("athletes/" + id, { rosterStatus: "current", authUid: "review-child", locationId, age: 12, discipline: "wrestling" });
  await set("parentAthleteLinks/review", { parentUid: uid, athleteUid: id, status: "active" });
  await set("paraAnnouncements/review", {
    locationId, teamId: "law", audienceType: "parents", createdAt: new Date(),
    title: "Practice", message: "Gym B",
  });
  const roster = await getMyAthlete.run({ auth, data: {} });
  assert.equal(roster.athlete.id, id);
  const load = (athleteId, after = null) => bulletin.run({ auth, data: { role: "parent", athleteId, after } });
  // Pagination fixtures may sort ahead of this notice.
  let page = await load(roster.athlete.id);
  while (page.next && !page.items.some(n => n.id === "review")) {
    page = await load(roster.athlete.id, page.next);
  }
  assert.equal(page.items.find(n => n.id === "review")?.message, "Gym B");
  await deny(load(id.toUpperCase()));
  await set("parentAthleteLinks/review", { status: "inactive" });
  await deny(load(id));
});

for (const mode of ["parent", "adult"]) {
  test(mode + " replies invalidate attention and clear once per recipient", async () => {
    const athleteId = mode + "-review", parent = athleteId + "-parent";
    const child = athleteId + "-self", coach = athleteId + "-coach";
    const sender = mode === "parent" ? parent : child;
    await set("staff/" + coach, { role: "coach", status: "active", locationId: "west" });
    await set("athletes/" + athleteId, {
      locationId: "west", authUid: child, coachUid: coach, dob: dob(mode === "parent" ? 12 : 21),
    });
    await set("parentAthleteLinks/" + athleteId, { parentUid: parent, athleteUid: athleteId, status: "active" });
    const { id } = await call(sender, "create", { mode, athleteId, subject: "Schedule", body: "Practice?" });
    await deny(call(mode === "parent" ? child : parent, "open", { id }));
    const unread = async uid => (await call(uid, "list", { unreadOnly: true })).threads.filter(t => t.id === id).length;
    const signal = async uid => (await db.doc("memberAttention/" + uid).get()).updateTime;
    for (const [from, to] of [[coach, sender], [sender, coach]]) {
      await call(from, "open", { id });
      const before = await signal(to);
      await call(from, "send", { id, body: "Reply" });
      assert.ok(!before.isEqual(await signal(to)));
      assert.equal(await unread(from), 0);
      assert.equal(await unread(to), 1);
      await call(to, "open", { id });
      assert.equal(await unread(to), 0);
      const cleared = await signal(to);
      await call(to, "open", { id });
      assert.ok(cleared.isEqual(await signal(to)));
    }
  });
}
