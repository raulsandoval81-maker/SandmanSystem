import fs from "node:fs";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import test, { after, before, beforeEach } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { addDoc, collection, doc, getDoc, getDocs, deleteDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";

const PROJECT_ID = "demo-sandman-communications";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { host: "127.0.0.1", port: process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:8187" ? 8187 : 8081, rules: fs.readFileSync("firestore.rules", "utf8") },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "staff", "coach-syv"), { role: "coach", status: "active", locationIds: ["santa-ynez-valley"] });
    await setDoc(doc(db, "staff", "coach-lompoc"), { role: "coach", status: "active", locationIds: ["lompoc"] });
    await setDoc(doc(db, "staff", "admin"), { role: "admin", status: "active" });
    await setDoc(doc(db, "athletes", "F8_1000"), { locationId: "santa-ynez-valley", coachIds: ["coach-syv"] });
    await setDoc(doc(db, "athletes", "F8_2000"), { locationId: "lompoc", coachIds: ["coach-lompoc"] });
    await setDoc(doc(db, "parentAthleteLinks", "parent-one_F8_1000"), {
      parentUid: "parent-one", athleteUid: "F8_1000", status: "active",
    });
    await setDoc(doc(db, "paraThreads", "F8_1000"), {
      athleteUid: "F8_1000", parentUid: "parent-one", athleteName: "One", status: "open",
    });
    await setDoc(doc(db, "paraThreads", "F8_1000", "messages", "parent-message"), {
      athleteUid: "F8_1000", from: "parent", fromUid: "parent-one", fromName: "Parent",
      body: "Hello", createdAt: new Date(), seenByCoach: false, seenByParent: true,
    });
    await setDoc(doc(db, "paraAnnouncements", "announcement"), {
      teamId: "law", category: "training", title: "Practice", message: "Tonight",
      audienceType: "all", from: "coach", fromName: "Coach", createdAt: new Date(), pinned: false,
    });
    await setDoc(doc(db, "paraParentInbox", "legacy"), { source: "system", status: "active" });
    await setDoc(doc(db, "paraVolunteerInbox", "volunteer"), {
      parentUid: "parent-one", parentEmail: "parent@example.com", parentName: "Parent",
      athlete: "One", subject: "Volunteer", status: "pending", source: "parent-volunteer-form",
      linkedVolunteerId: "", createdAt: new Date(), updatedAt: new Date(), coachHasUnread: true,
      parentHasUnread: false, seenByCoach: false, seenByParent: true,
    });
  });
});

after(async () => env?.cleanup());

const threadMessage = (from, fromUid) => ({
  athleteUid: "F8_1000", from, fromUid, fromName: from === "coach" ? "Coach" : "Parent",
  body: "Authorized reply", createdAt: serverTimestamp(), seenByCoach: from === "coach",
  seenByParent: from === "parent",
});

test("paraThreads requires the callable even for linked Parent and assigned Coach", async () => {
  const parentDb = env.authenticatedContext("parent-one").firestore();
  const coachDb = env.authenticatedContext("coach-syv").firestore();
  await assertFails(setDoc(doc(parentDb, "communicationGrants", "F8_1000"), {consent:true}));
  await assertFails(getDoc(doc(parentDb, "paraThreads", "F8_1000", "messages", "parent-message")));
  await assertFails(updateDoc(doc(coachDb, "athletes", "F8_1000"), {dob:"2000-01-01"}));
  await assertFails(getDoc(doc(parentDb, "paraThreads", "F8_1000")));
  await assertFails(updateDoc(doc(parentDb, "paraThreads", "F8_1000"), { lastBody: "Parent update" }));
  await assertFails(addDoc(collection(parentDb, "paraThreads", "F8_1000", "messages"), threadMessage("parent", "parent-one")));
  await assertFails(getDoc(doc(coachDb, "paraThreads", "F8_1000")));
  await assertFails(updateDoc(doc(coachDb, "paraThreads", "F8_1000"), { coachHasUnread: false }));
  await assertFails(addDoc(collection(coachDb, "paraThreads", "F8_1000", "messages"), threadMessage("coach", "coach-syv")));
});

test("paraThreads denies unrelated, arbitrary, anonymous, URL-swapped, and identity-escalation access", async () => {
  for (const context of [env.authenticatedContext("parent-two"), env.authenticatedContext("random"), env.unauthenticatedContext()]) {
    await assertFails(getDoc(doc(context.firestore(), "paraThreads", "F8_1000")));
  }
  await assertFails(getDoc(doc(env.authenticatedContext("coach-lompoc").firestore(), "paraThreads", "F8_1000")));
  await assertFails(getDoc(doc(env.authenticatedContext("parent-one").firestore(), "paraThreads", "F8_2000")));
  await assertFails(updateDoc(doc(env.authenticatedContext("parent-one").firestore(), "paraThreads", "F8_1000"), { parentUid: "parent-two" }));
  await assertFails(addDoc(collection(env.authenticatedContext("parent-one").firestore(), "paraThreads", "F8_1000", "messages"), threadMessage("parent", "parent-two")));
});

test("paraAnnouncements requires scoped callable reads for members", async () => {
  for (const uid of ["admin"]) {
    await assertSucceeds(getDoc(doc(env.authenticatedContext(uid).firestore(), "paraAnnouncements", "announcement")));
  }
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "paraAnnouncements", "announcement")));
  const payload = { teamId: "law", category: "training", title: "New", message: "Details", audienceType: "all", from: "coach", fromName: "Coach", createdAt: serverTimestamp() };
  await assertFails(getDocs(collection(env.authenticatedContext("coach-syv").firestore(),"paraAnnouncements")));
  await assertFails(setDoc(doc(env.authenticatedContext("coach-syv").firestore(), "paraAnnouncements", "coach-new"), payload));
  await assertFails(setDoc(doc(env.authenticatedContext("admin").firestore(), "paraAnnouncements", "admin-new"), payload));
  for (const uid of ["parent-one", "athlete", "random","coach-syv","coach-lompoc"]) {
    await assertFails(getDoc(doc(env.authenticatedContext(uid).firestore(), "paraAnnouncements", "announcement")));
    await assertFails(setDoc(doc(env.authenticatedContext(uid).firestore(), "bulletinReaders", uid, "notices", "announcement"), {read:true}));
    await assertFails(setDoc(doc(env.authenticatedContext(uid).firestore(), "paraAnnouncements", `${uid}-new`), payload));
    await assertFails(updateDoc(doc(env.authenticatedContext(uid).firestore(), "paraAnnouncements", "announcement"), { pinned: true }));
  }
  await assertFails(updateDoc(doc(env.authenticatedContext("coach-syv").firestore(), "paraAnnouncements", "announcement"), { pinned: true }));
  await assertFails(updateDoc(doc(env.authenticatedContext("coach-syv").firestore(), "paraAnnouncements", "announcement"), { from: "admin" }));
});

test("paraParentInbox is bounded to active Coach/Admin clients", async () => {
  for (const uid of ["coach-syv", "admin"]) {
    await assertSucceeds(getDoc(doc(env.authenticatedContext(uid).firestore(), "paraParentInbox", "legacy")));
  }
  for (const context of [env.authenticatedContext("parent-one"), env.authenticatedContext("random"), env.unauthenticatedContext()]) {
    await assertFails(getDoc(doc(context.firestore(), "paraParentInbox", "legacy")));
    await assertFails(setDoc(doc(context.firestore(), "paraParentInbox", "unauthorized"), { status: "active" }));
  }
});

test("paraVolunteerInbox allows owner and active Coach/Admin but denies others and owner mutation", async () => {
  for (const uid of ["parent-one", "coach-syv", "admin"]) {
    await assertSucceeds(getDoc(doc(env.authenticatedContext(uid).firestore(), "paraVolunteerInbox", "volunteer")));
  }
  for (const context of [env.authenticatedContext("parent-two"), env.authenticatedContext("random"), env.unauthenticatedContext()]) {
    await assertFails(getDoc(doc(context.firestore(), "paraVolunteerInbox", "volunteer")));
  }
  await assertSucceeds(updateDoc(doc(env.authenticatedContext("parent-one").firestore(), "paraVolunteerInbox", "volunteer"), { seenByParent: true }));
  await assertFails(updateDoc(doc(env.authenticatedContext("parent-one").firestore(), "paraVolunteerInbox", "volunteer"), { parentUid: "parent-two" }));
  await assertSucceeds(addDoc(collection(env.authenticatedContext("parent-one").firestore(), "paraVolunteerInbox", "volunteer", "thread"), {
    from: "parent", fromName: "Parent", body: "I can help", createdAt: serverTimestamp(), seenByCoach: false, seenByParent: true,
  }));
});

test("paraVolunteerInbox preserves both active Parent volunteer payload generations", async () => {
  const db = env.authenticatedContext("parent-one").firestore();
  await assertSucceeds(setDoc(doc(db, "paraVolunteerInbox", "current-shape"), {
    parentUid: "parent-one", parentEmail: "parent@example.com", parentName: "Parent",
    athlete: "One", subject: "Volunteer Interest", status: "pending", source: "parent-volunteer-form",
    linkedVolunteerId: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    coachHasUnread: true, parentHasUnread: false, seenByCoach: false, seenByParent: true,
  }));
  await assertSucceeds(setDoc(doc(db, "paraVolunteerInbox", "legacy-shape"), {
    parentUid: "parent-one", name: "Parent", email: "parent@example.com", athlete: "One",
    type: "Events", helpAreas: ["Events"], status: "open", source: "parent-volunteer-form",
    createdAt: serverTimestamp(),
  }));
});

test("only the owner can subscribe to an attention signal and no client can publish one",async()=>{
  const parent=env.authenticatedContext("parent-one").firestore();
  const signal=doc(parent,"memberAttention","parent-one");
  await assertSucceeds(getDoc(signal));
  await assertFails(setDoc(signal,{changedAt:serverTimestamp()}));
  await assertFails(getDoc(doc(parent,"memberAttention","coach-syv")));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),"memberAttention","parent-one")));
});

test("safety reports and recipient approvals have no direct client access, including Admin",async()=>{
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,"safetyReports","test-case"),{recipientUid:"admin",body:"Synthetic"});
    await setDoc(doc(db,"safeguardingRoutes","lompoc"),{adminUid:"admin",enabled:true});
    await setDoc(doc(db,"staff","manager"),{role:"management",status:"active"});
  });
  for(const uid of ["parent-one","coach-syv","manager","admin",null]){
    const db=(uid?env.authenticatedContext(uid):env.unauthenticatedContext()).firestore();
    for(const [name,id] of [["safetyReports","test-case"],["safeguardingRoutes","lompoc"]]){
      const ref=doc(db,name,id);
      await assertFails(getDoc(ref));
      await assertFails(getDocs(collection(db,name)));
      await assertFails(updateDoc(ref,{recipientUid:"coach-syv"}));
      await assertFails(addDoc(collection(db,name),{body:"Synthetic"}));
      await assertFails(deleteDoc(ref));
    }
  }
});

test("schedule change notices cannot be directly read or forged by any client",async()=>{
 await env.withSecurityRulesDisabled(async context=>{await setDoc(doc(context.firestore(),"scheduleNotices","sched_test"),{locationId:"santa-ynez-valley",createdAt:new Date()});});
 for(const uid of ["parent-one","coach-syv","admin",null]){
  const db=(uid?env.authenticatedContext(uid):env.unauthenticatedContext()).firestore();
  const ref=doc(db,"scheduleNotices","sched_test");
  await assertFails(getDoc(ref));await assertFails(getDocs(collection(db,"scheduleNotices")));await assertFails(setDoc(ref,{message:"Forged"}));await assertFails(deleteDoc(ref));
 }
});

const profilePassOnly = {skip:process.env.COMMUNICATIONS_OVERLAY_RUN === "1"};
const newsletter = (extra={}) => ({
  email:"subscriber@example.invalid", organization:"sandman-academy", source:"public-homepage",
  status:"ACTIVE", interests:["combat","fitness","community-events","promotions"], language:"en", consent:true,
  pagePath:"/", createdAt:serverTimestamp(), updatedAt:serverTimestamp(), ...extra
});
test("newsletter optional profile accepts legacy, selected interests, and empty preferences",profilePassOnly,async()=>{
  const db=env.authenticatedContext("subscriber").firestore();
  for(const [id,extra] of [
    ["legacy",{}],["profile",{firstName:"Alex",city:"Santa Maria",interests:["academy","combat","fitness"]}],["empty",{interests:[]}]
  ]) await assertSucceeds(setDoc(doc(db,"newsletter_subscribers",id),newsletter(extra)));
});
test("newsletter profile rejects invalid fields and unauthorized clients",profilePassOnly,async()=>{
  const db=env.authenticatedContext("subscriber").firestore();
  for(const [id,extra] of [
    ["long-name",{firstName:"x".repeat(81)}],["bad-name",{firstName:123}],
    ["long-city",{city:"x".repeat(121)}],["bad-city",{city:[]}],
    ["bad-interest",{interests:["boxing"]}],["too-many",{interests:Array(6).fill("academy")}],
    ["phone",{phone:"123"}],["no-consent",{consent:false}]
  ]) await assertFails(setDoc(doc(db,"newsletter_subscribers",id),newsletter(extra)));
  await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(),"newsletter_subscribers","unauth"),newsletter({firstName:"Alex"})));
  const ref=doc(db,"newsletter_subscribers","protected");
  await assertSucceeds(setDoc(ref,newsletter({firstName:"Alex",city:"Santa Maria",interests:["academy"]})));
  for(const uid of ["subscriber","random","admin","coach-syv"]){
    const context=env.authenticatedContext(uid).firestore();
    const d=doc(context,"newsletter_subscribers","protected");
    await assertFails(getDoc(d));
    await assertFails(getDocs(collection(context,"newsletter_subscribers")));
    await assertFails(updateDoc(d,{firstName:"Changed"}));
    await assertFails(deleteDoc(d));
  }
});

test("actual expansion form payload is accepted by Admin inbox Rules without new fields", async () => {
  const html = fs.readFileSync("public/index.html","utf8");
  const inline = html.match(/<script type="module">\s*([\s\S]*?)<\/script>/)[1]
    .replace(/^\s*import\s*\{[\s\S]*?\}\s*from\s*"[^"]+";\s*/,"");
  let submit, saved;
  const form={addEventListener:(_,fn)=>submit=fn,reportValidity:()=>true,reset:()=>{}};
  const nodes={academyExpansionForm:form,academyExpansionSubmit:{disabled:false},academyExpansionStatus:{},
    academyExpansionCity:{value:"Santa Maria"},academyExpansionCityDisplay:{value:"Santa Maria"},
    showAcademyExpansionForm:{addEventListener:()=>{}},showAcademyExpansionFormEs:{addEventListener:()=>{}}};
  const values={contactName:"Synthetic Tester",email:"fixture@example.invalid",phone:"",city:"Santa Maria",message:"",contactConsent:"yes"};
  const db=env.authenticatedContext("expansion-fixture").firestore();
  const ref=doc(db,"general_messages","expansion-fixture");
  class Data {get(k){return values[k];} getAll(){return ["academy","fitness"];}}
  runInNewContext(inline,{document:{documentElement:{lang:"en"},getElementById:id=>nodes[id]},window:{location:{pathname:"/"}},
    FormData:Data,db:null,collection:(_,name)=>name,serverTimestamp:()=>null,ensureSignedIn:async()=>{},
    addDoc:async(name,payload)=>{
      assert.equal(name,"general_messages");
      saved={...JSON.parse(JSON.stringify(payload)),createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
      await assertSucceeds(setDoc(ref,saved));
    },
    console:{error:()=>{}}
  });
  await submit({preventDefault:()=>{}});
  assert.match(nodes.academyExpansionStatus.textContent,/Received/);
  assert.equal(saved.routingStage,"ADMIN_REVIEW");
  assert.equal(saved.locationId,null);
  const admin=env.authenticatedContext("admin").firestore();
  const snapshot=await assertSucceeds(getDoc(doc(admin,"general_messages","expansion-fixture")));
  assert.match(snapshot.data().message,/Requested city: Santa Maria/);
  assert.match(snapshot.data().message,/Interests: Academy, Fitness/);
  assert.equal(snapshot.data().contactConsent,true);
});
