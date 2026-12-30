const {test} = require("node:test");
const assert = require("node:assert/strict");
const {inspectOrRepair} = require("../lib/enrollment/recoverGuardianInvitation21");

function fixture() {
  const recipient = "guardian@example.test";
  const prospect = {parentEmail:recipient, parentName:"Fixture Parent"};
  const lockedSnapshot = {prospect:{...prospect}, athletes:[{name:"Fixture Child"}],
    pricing:{paymentArrangement:"prepaid_cash_check"}};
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
  const ref = path => ({path,collection:ref,doc:()=>ref("proposal"),limit(){return this},where(){return this}});
  const db = {doc:ref,collection:ref,async runTransaction(fn){
    for (;;) {
      const pending = [];
      const result = await fn({async get({path}) {
        const data = path.startsWith("staff/") ? state.staff : p;
        const updateTime = {seconds:state.version,nanoseconds:0};
        if (path==="intakeTokens") return {size:state.multiple?2:1,docs:[{data:()=>t,id:"fixture",ref:"fixture",updateTime}]};
        if (path==="history") return {docs:[]};
        return {data:()=>data,updateTime,empty:!state[path],exists:path==="proposal" || !!state[path]};
      },update:(...args)=>pending.push(args)});
      // Firestore discards a conflicted attempt and retries with current documents.
      if (pending.length && state.race) {
        t.twoCEmailStatus="SENDING"; state.race=false; continue;
      }
      state.writes.push(...pending);
      return result;
    }
  }};
  state.run = reviewedRevision=>inspectOrRepair(db,"staff",{confirmedRecipient:recipient,
    mode:reviewedRevision?"repair":"inspect",reviewedRevision});
  return state;
}

test("inspection isolates missing prefill and repair touches only invitation email and audit",async()=>{
  const s=fixture();
  const review=await s.run();
  assert.equal(review.eligible,true);
  assert.equal(review.prefillMatches,false);
  assert.equal(s.writes.length,0);
  assert.doesNotMatch(JSON.stringify(review),/@|fixture/i);
  await s.run(review.revision);
  assert.equal(s.writes.length,1);
  const [[ref,patch]]=s.writes;
  assert.equal(ref,"fixture");
  assert.deepEqual(Object.keys(patch),["prefill.email","guardianRecovery"]);
  assert.equal(patch["prefill.email"],s.p.prospect.parentEmail);
});

for (const [label,change] of Object.entries({
  guardian:s=>s.t.prefill.parentName="Different",
  conflicting:s=>s.t.prefill.email="different@example.test",
  matching:s=>s.t.prefill.email=s.p.prospect.parentEmail,
  locked:s=>s.p.lockedSnapshot.prospect.email="different@example.test",
  expired:s=>s.t.exp=1,used:s=>s.t.used=true,sent:s=>s.t.deliveryStatus="SENT",
  receipt:s=>s.delivery=true,submitted:s=>s.intakes=true,direct:s=>s["intakes/fixture"]=true,
  competing:s=>s.multiple=true,role:s=>s.staff.role="coach",inactive:s=>s.staff.status="inactive",
  location:s=>s.staff.locationId="b",payment:s=>s.p.cashPrepayment.amountCents=1,
  signature:s=>s.p.clientAcceptance.signedAt=null,changed:s=>s.version++,concurrent:s=>s.race=true
})) test("denies "+label,async()=>{
  const s=fixture();
  const {revision}=await s.run();
  change(s);
  await assert.rejects(s.run(revision),e=>["permission-denied","failed-precondition"].includes(e.code));
  assert.equal(s.writes.length,0);
});
