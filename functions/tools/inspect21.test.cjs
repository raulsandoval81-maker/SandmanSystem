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
