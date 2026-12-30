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
