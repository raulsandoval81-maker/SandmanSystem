const {test} = require("node:test");
const assert = require("node:assert/strict");
const {inspect} = require("./build/tools/inspect21");

function fixture() {
  const recipient = "guardian@example.test";
  const prospect = {parentEmail:recipient, parentName:"Fixture Parent"};
  const lockedSnapshot = {prospect:{...prospect}, athletes:[{name:"Fixture Child"}],
    pricing:{paymentArrangement:"prepaid_cash_check",prepaidTerms:{amountCents:96000}}};
  const p = {prospect, lockedSnapshot, locationId:"a", status:"PAID", paymentStatus:"paid", paidAt:1,
    clientAcceptance:{signedAt:1,signedSnapshot:structuredClone(lockedSnapshot)}, paymentMethod:"cash_prepaid",
    cashPrepayment:{amountCents:96000,membershipAmountCents:96000,paymentMethod:"check",
      annualEnrollmentFee:{paidWithPrepaymentCents:0,outstandingCents:0},membershipPaidInFull:true,
      receivedBy:"staff",receivedAt:1,paymentDate:"2026-01-01",membershipStartDate:"2026-01-01",
      membershipPaidThroughDate:"2026-12-31",nextBillingDate:"2027-01-01"}};
  const t = {proposalId:"P-000021",locationId:"a",mode:"new_athlete",source:"management_enrollment",
    intakeAudience:"parent_guardian",intakeRoute:"parent",used:false,status:"invited",exp:Date.now()+60000,
    prefill:{parentName:prospect.parentName,athleteName:"Fixture Child"}};
  const state = {t,p,staff:{role:"management",status:"active",locationId:"a"},writes:[],version:1};
  const ref = path => ({path,collection:ref,doc:()=>ref("proposals/P-000021"),select(){return this},limit(){return this},where(){return this}});
  const db = {doc:ref,collection:ref,async runTransaction(fn, options){
    assert.deepEqual(options,{readOnly:true});
    return fn({
      async getAll(doc){return [{exists:!!state[doc.path]}]},
      async get({path}) {
        if (path==="intakeTokens") return {size:state.multiple?2:1,docs:[{data:()=>t,id:"fixture"}]};
        if (path==="history") return {docs:[]};
        return {data:()=>p,empty:!state[path],exists:path==="proposals/P-000021"};
      }
    });
  }};
  state.run = ()=>inspect(db,recipient);
  return state;
}

test("missing address only, sanitized output",async()=>{
  const result=await fixture().run();
  assert.equal(result.eligible,true);
  assert.equal(result.emailMissing,true);
  assert.ok(Object.values(result).every(v=>typeof v==="boolean"));
});
for (const [label,change] of Object.entries({
  guardian:s=>s.t.prefill.parentName="Different",
  conflicting:s=>s.t.prefill.email="different@example.test",
  matching:s=>s.t.prefill.email=s.p.prospect.parentEmail,
  locked:s=>s.p.lockedSnapshot.prospect.email="different@example.test",
  expired:s=>s.t.exp=1,used:s=>s.t.used=true,sent:s=>s.t.deliveryStatus="SENT",
  receipt:s=>s.delivery=true,submitted:s=>s.intakes=true,direct:s=>s["intakes/fixture"]=true,
  competing:s=>s.multiple=true, location:s=>s.t.locationId="b",payment:s=>s.p.cashPrepayment.amountCents=1,
  signature:s=>s.p.clientAcceptance.signedAt=null,concurrent:s=>s.t.twoCEmailStatus="SENDING"
})) test("ineligible "+label,async()=>{
  const s=fixture();
  change(s);
  assert.equal((await s.run()).eligible,false);
});

test("discard arbitrary names, messages, codes and metadata", async () => {
  for (const [code, expected] of [[7,"7"],["private", "UNKNOWN"],[17,"UNKNOWN"]]) {
    const bad = Object.assign(new Error("private"), {code,name:"private",metadata:"private"});
    const db = {doc:()=>({}),runTransaction:fn=>fn({get(){throw bad}})};
    await assert.rejects(inspect(db,"guardian@example.test"), error=>{
      assert.deepEqual({...error},{phase:"proposal",errorClass:code===7?"GrpcError":"Error",code:expected});
      assert.doesNotMatch(String(error.stack),/private/);
      return true;
    });
  }
});

test("invalid confirmation stops before reading",async()=>{
  await assert.rejects(inspect({},"invalid"),{phase:"recipient",code:"INVALID"});
});

// Opt-in local staging only. Start an empty emulator on loopback using demo-inspect21.
if (process.env.TEST_INSPECT21_EMULATOR === "1") test("Firestore SDK read-only snapshot", async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:18121");
  const {Firestore} = require("@google-cloud/firestore");
  const db = new Firestore({projectId:"demo-inspect21",databaseId:"fixture-"+Date.now()});
  t.after(()=>db.terminate());
  const {p,t:invite}=fixture();
  const recipient="guardian@example.test";
  const proposal=db.doc("proposals/P-000021");
  const token=db.doc("intakeTokens/synthetic");
  await assert.rejects(inspect(db,recipient),{phase:"proposal",errorClass:"DataError",code:"NOT_FOUND"});
  await proposal.set(p);
  await token.set(invite);
  await proposal.collection("history").doc("event").set({event:"INTAKE_INVITE_CREATED",intakeTokenId:"synthetic"});
  const before=await token.get();
  assert.equal((await inspect(db,recipient)).eligible,true);
  assert.ok(before.updateTime.isEqual((await token.get()).updateTime));
  await db.doc("intakes/synthetic").set({submitted:true});
  await proposal.collection("delivery").doc("receipt").set({status:"SENDING"});
  const result=await inspect(db,recipient);
  assert.equal(result.submissionFound,true);
  assert.equal(result.noReceipt,false);
  assert.equal(result.eligible,false);
});

const {checkedReport,evidence}=require("./build/tools/inspect21.output");
const line=value=>JSON.stringify(value)+"\n";
const blocked={status:1,line:'{"phase":"runner","errorClass":"Error","code":"UNKNOWN"}'};
const diagnostic={phase:"proposal",errorClass:"GrpcError",code:"7"};

test("round trip eligible, ineligible and unknown invitation flags",async()=>{
  for (const change of [()=>{},s=>s.t.used=true,s=>s.multiple=true]) {
    const s=fixture();
    change(s);
    const flags=await s.run();
    assert.equal(Object.keys(flags).length,37);
    if(s.multiple) assert.equal(flags.emailMissing,null);
    const report=checkedReport(0,evidence(flags)+"\n");
    assert.equal(report.status,0);
    assert.deepEqual(JSON.parse(report.line),flags);
  }
});

test("reject missing or unexpected fields, nonflags and mixed output",async()=>{
  const flags=await fixture().run();
  for(const bad of [{...flags,extra:true},{...flags,address:"private"},{...flags,eligible:null},
    {...flags,used:1},{...flags,expired:"private"},{...flags,guardianAudience:{}},
    {...flags,sent:[]},{...flags,eligible:undefined}]) {
    assert.throws(()=>evidence(bad));
    assert.deepEqual(checkedReport(0,line(bad)),blocked);
  }
  for(const raw of ["","private",line(flags)+line(flags),"private\n"+line(flags),
      line(flags).replace("{",'{"eligible":"private",'),line(diagnostic)]) {
    assert.deepEqual(checkedReport(0,raw),blocked);
  }
  assert.deepEqual(checkedReport(1,line(flags)),blocked);
});

test("failure keeps only the exact sanitized diagnostic schema and fails closed",()=>{
  assert.deepEqual(checkedReport(1,line(diagnostic)),{status:1,line:JSON.stringify(diagnostic)});
  for(const key of ["phase","errorClass","code","message"]) {
    assert.deepEqual(checkedReport(1,line({...diagnostic,[key]:"private"})),blocked);
  }
  assert.deepEqual(checkedReport(null,line(diagnostic)),blocked);
});

test("workflow wrapper isolates synthetic child stdout and stderr",async t=>{
  const fs=require("node:fs");
  const path=require("node:path");
  const {spawnSync}=require("node:child_process");
  const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"inspect21-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const wrapper=path.join(dir,"inspect21.output.js");
  fs.copyFileSync(require.resolve("./build/tools/inspect21.output"),wrapper);
  fs.writeFileSync(path.join(dir,"inspect21.js"),
    'console.error("private");console.log(process.env.FIXTURE);process.exitCode=Number(process.env.STATUS);');
  const flags=await fixture().run();
  for (const [status,value,expected] of [[0,flags,flags],[1,diagnostic,diagnostic],
    [0,{...flags,unexpected:true},JSON.parse(blocked.line)],[1,{...diagnostic,message:"private"},JSON.parse(blocked.line)]]) {
    const child=spawnSync(process.execPath,[wrapper],{encoding:"utf8",
      env:{STATUS:String(status),FIXTURE:JSON.stringify(value)}});
    assert.equal(child.status,expected===flags?0:1);
    assert.equal(child.stderr,"");
    assert.equal(child.stdout,line(expected));
  }
});

function signedFixture(email) {
  const s=fixture();
  s.p.lockedSnapshot.prospect.parentEmail=email;
  s.p.clientAcceptance.signedSnapshot=structuredClone(s.p.lockedSnapshot);
  return s;
}

test("absent signed email with live receipt fallback remains ineligible",async()=>{
  const r=await signedFixture(undefined).run();
  assert.equal(r.signedEmailsAbsent,true);
  assert.equal(r.signedEmailConflict,false);
  assert.equal(r.signedEmailInvalid,false);
  assert.equal(r.receiptLiveProspectMatches,true);
  assert.equal(r.guardianPromptDefaultMatches,null);
  assert.equal(r.eligible,false);
  assert.equal(checkedReport(0,evidence(r)+"\n").status,0);
});

test("secondary signed conflict cannot hide behind a matching receipt",async()=>{
  const s=fixture();
  s.p.lockedSnapshot.parent={email:"other@example.test"};
  s.p.clientAcceptance.signedSnapshot=structuredClone(s.p.lockedSnapshot);
  const r=await s.run();
  assert.equal(r.signedEmailsAbsent,false);
  assert.equal(r.signedEmailConflict,true);
  assert.equal(r.receiptLockedProspectMatches,true);
  assert.equal(r.receiptRecipientMatches,true);
  assert.equal(r.eligible,false);
});

test("invalid signed values are never classified as absent",async()=>{
  for(const v of [" ", "bad", "placeholder@example.invalid", 42]){
    const r=await signedFixture(v).run();
    assert.equal(r.signedEmailsAbsent,false);
    assert.equal(r.signedEmailInvalid,true);
    assert.equal(r.eligible,false);
  }
});

test("unverified snapshot returns null for signed evidence",async()=>{
  const s=fixture();
  delete s.p.lockedSnapshot.prospect.parentEmail;
  const r=await s.run();
  for(const key of ["signedEmailsAbsent","signedEmailConflict","signedEmailInvalid"]) assert.equal(r[key],null);
});

test("guardian prompt and canonical receipt have separate precedence",async()=>{
  const s=fixture();
  s.p.lockedSnapshot.prospect.email="other@example.test";
  s.p.clientAcceptance.signedSnapshot=structuredClone(s.p.lockedSnapshot);
  const r=await s.run();
  assert.equal(r.guardianPromptDefaultMatches,true);
  assert.equal(r.receiptRecipientMatches,false);
  assert.equal(r.signedEmailConflict,true);
  assert.equal(r.eligible,false);
});

test("locked and live contact fallback identify only the winning selector",async()=>{
  for(const locked of [true,false]){
    const s=signedFixture(undefined);
    const address=s.p.prospect.parentEmail;
    delete s.p.prospect.parentEmail;
    s.p.contact={email:address};
    if(locked) s.p.lockedSnapshot.parent={parentEmail:address};
    s.p.clientAcceptance.signedSnapshot=structuredClone(s.p.lockedSnapshot);
    const r=await s.run();
    assert.equal(r.receiptLockedContactMatches,locked);
    assert.equal(r.receiptLiveContactMatches,!locked);
    assert.equal(r.eligible,locked);
    assert.deepEqual(checkedReport(0,line({...r,signedEmailConflict:address})),blocked);
  }
});
