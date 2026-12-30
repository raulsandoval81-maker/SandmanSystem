const {test} = require("node:test");
const assert = require("node:assert/strict");
const {inspectOrRepair} = require("../lib/enrollment/recoverGuardianInvitation21");

function fixture() {
  const recipient = "guardian@example.test";
  const prospect = {parentEmail:recipient, parentName:"Fixture Parent"};
  const lockedSnapshot = {prospect:{parentName:prospect.parentName}, athletes:[{name:"Fixture Child"}],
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
  const ref = path => ({path,collection:ref,doc:()=>ref("proposal"),limit(){return this},where(){return this}});
  const db = {doc:ref,collection:ref,async runTransaction(fn){
    for (;;) {
      const pending = [];
      const result = await fn({async get({path}) {
        const data = path.startsWith("staff/") ? state.staff : p;
        const updateTime = {seconds:state.version,nanoseconds:0};
        if (path==="intakeTokens") return {size:state.multiple?2:1,docs:[{data:()=>t,id:"fixture",ref:"fixture",updateTime}]};
        if (path==="history") return {docs:state.history?[{data:()=>state.history}]:[]};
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
  state.run = reviewedRevision=>inspectOrRepair(db,"staff",{confirmedRecipient:state.confirmedRecipient ?? recipient,
    mode:reviewedRevision?"repair":"inspect",reviewedRevision});
  return state;
}

test("inspection isolates missing prefill and repair touches only invitation email and audit",async()=>{
  const s=fixture();
  const before=structuredClone([s.p,s.t]);
  const review=await s.run();
  assert.equal(review.signedEmailsAbsent,true);
  assert.equal(review.lockedContactMatches,false);
  assert.equal(review.liveProspectMatches,true);
  assert.equal(review.eligible,true);
  assert.equal(review.prefillMatches,false);
  assert.equal(s.writes.length,0);
  assert.doesNotMatch(JSON.stringify(review),/@|fixture/i);
  await s.run(review.revision);
  assert.equal(s.writes.length,1);
  const [[ref,patch]]=s.writes;
  assert.deepEqual([s.p,s.t],before);
  assert.equal(patch.guardianRecovery.by,"staff");
  assert.ok(patch.guardianRecovery.at);
  assert.equal(ref,"fixture");
  assert.deepEqual(Object.keys(patch),["prefill.email","guardianRecovery"]);
  assert.equal(patch["prefill.email"],s.p.prospect.parentEmail);
});

function resign(s){
  s.p.clientAcceptance.signedSnapshot=structuredClone(s.p.lockedSnapshot);
}

test("matching signed contact remains supported",async()=>{
  const s=fixture();
  s.p.lockedSnapshot.prospect.parentEmail=s.p.prospect.parentEmail;
  resign(s);
  const review=await s.run();
  assert.equal(review.signedEmailsAbsent,false);
  assert.equal(review.lockedContactMatches,true);
  assert.equal(review.eligible,true);
});

for(const value of ["other@example.test","bad"," ","test@example.invalid",false,42,{}]){
  test("reject signed secondary conflict or malformed field "+JSON.stringify(value),async()=>{
    const s=fixture();
    s.p.lockedSnapshot.contact={email:value};
    resign(s);
    const review=await s.run();
    assert.equal(review.flags.receiptRecipientMatches,true);
    assert.equal(review.flags.signedTermsMatch,true);
    assert.equal(review.signedEmailsAbsent,false);
    assert.equal(review.eligible,false);
    await assert.rejects(s.run(review.revision),{code:"failed-precondition"});
    assert.equal(s.writes.length,0);
  });
}

for (const [label,change] of Object.entries({
  signedAmount:s=>{s.p.lockedSnapshot.pricing.prepaidTerms.amountCents=95999; resign(s);},
  liveConflict:s=>s.p.contact={email:"other@example.test"},
  missingLive:s=>delete s.p.prospect.parentEmail,
  alternateSelector:s=>{s.p.contact={email:s.p.prospect.parentEmail};delete s.p.prospect.parentEmail;},
  wrongRecipient:s=>s.confirmedRecipient="other@example.test",
  ownership:s=>s.t.proposalId="different",
  audience:s=>s.t.intakeAudience="adult_athlete",
  route:s=>s.t.intakeRoute="athlete",
  source:s=>s.t.source="different",
  tokenLocation:s=>s.t.locationId="b",
  athlete:s=>s.t.prefill.athleteName="Different",
  signedGuardian:s=>{s.p.lockedSnapshot.prospect.parentName="Different"; resign(s);},
  previousRepair:s=>s.t.guardianRecovery={},
  previousAttempt:s=>s.t.combinedAttempt="attempt",
  sending:s=>s.t.twoCEmailStatus="SENDING",
  deliveryHistory:s=>s.history={event:"INTAKE_EMAIL_SENT"},
  competingHistory:s=>s.history={event:"INTAKE_INVITE_CREATED",intakeTokenId:"other"},
  invalidPrefill:s=>s.t.prefill.email=" ",
  stripe:s=>s.p.stripeCheckoutSessionId="other",
  unpaid:s=>s.p.cashPrepayment.membershipPaidInFull=false,
  wrongMethod:s=>s.p.cashPrepayment.paymentMethod="cash",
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

// Opt in only with a dedicated local emulator. No production project fallback.
if (process.env.TEST_RECOVERY21_EMULATOR === "1") test("legacy invitation patch and replay with Firestore SDK",async ctx=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:18130");
  const {Firestore}=require("firebase-admin/firestore");
  const db=new Firestore({projectId:"demo-recovery21",databaseId:"fixture-"+Date.now()});
  ctx.after(()=>db.terminate());
  const {p,t,staff}=fixture();
  const proposal=db.doc("proposals/P-000021");
  const invitation=db.doc("intakeTokens/synthetic");
  await Promise.all([proposal.create(p),invitation.create(t),db.doc("staff/staff").create(staff)]);
  const input={confirmedRecipient:p.prospect.parentEmail,mode:"inspect"};
  const review=await inspectOrRepair(db,"staff",input);
  assert.equal(review.eligible,true);
  const repair={...input,mode:"repair",reviewedRevision:review.revision};
  await inspectOrRepair(db,"staff",repair);
  const after=await invitation.get();
  const {guardianRecovery,...remaining}=after.data();
  assert.equal(guardianRecovery.by,"staff");
  assert.ok(guardianRecovery.at.toMillis()>0);
  assert.deepEqual(remaining,{...t,prefill:{...t.prefill,email:p.prospect.parentEmail}});
  assert.deepEqual((await proposal.get()).data(),p);
  await assert.rejects(inspectOrRepair(db,"staff",repair),{code:"failed-precondition"});
  assert.ok(after.updateTime.isEqual((await invitation.get()).updateTime));
});
