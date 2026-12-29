const assert = require("node:assert/strict");
const { test } = require("node:test");
const { recordedHonorReviewPlan, recordedHonorReviewRequest } = require("../lib/services/honorReviewReconciliationPolicy");
const uid = "F4_SYNTHETIC", key = "HON-003", receiptId = "already-recorded";
const submittedAt = {seconds:100,nanoseconds:1};
const data = {
  uid, key, receiptId, coachUid: "verified-coach", expectedSegment: "segment1", expectedSession: 3,
  submission: {lane:"honor", status:"pending", submittedAt, body:"synthetic response"},
  archive: {lane:"honor", status:"closed", segmentId:"segment1", sessionN:3, athleteId:uid,
    sourceAthleteId:uid, sourceKey:key, sourceCollection:"laneSubmissions", historyType:"submission",
    awardedXp:5, xpAwarded:5, submittedAt, body:"synthetic response"},
  receipt: {uid,kind:"HONOR",awardIdentity:"lane-submission:honor:"+key,createdAt:{seconds:101,nanoseconds:0},result:{delta:5}},
};
test("the close-only request rejects award amounts and arbitrary operation names", () => {
  const request = {action:"closeRecordedHonorReview",kind:"HONOR_RECONCILE_EXISTING",uid,key};
  assert.deepEqual(recordedHonorReviewRequest(request),{uid,key});
  for (const v of [{...request,amount:5},{...request,kind:"HONOR"},{...request,uid:"../../other"},{...request,action:"xp5"}])
    assert.throws(()=>recordedHonorReviewRequest(v));
});
test("a pending review with a matching recorded five returns only review metadata", () => {
  const before = structuredClone(data);
  assert.deepEqual(recordedHonorReviewPlan(data),{alreadyClosed:false,awardedAmount:5,
    changes:{status:"closed",reviewedBy:"verified-coach",awardReceiptId:receiptId,awardedXp:5}});
  assert.deepEqual(data,before);
});
test("missing award, wrong session, archive mismatch and changed reflection fail closed", () => {
  for (const x of [
    {receipt:null},{archive:null},{archive:{...data.archive,awardedXp:10}},
    {archive:{...data.archive,sourceKey:"HON-004"}},{archive:{...data.archive,sessionN:4}},
    {receipt:{...data.receipt,awardIdentity:"lane-submission:honor:HON-004"}},
    {receipt:{...data.receipt,createdAt:{seconds:99,nanoseconds:0}}},
    {submission:{...data.submission,body:"revised response"}},
    {submission:{...data.submission,submittedAt:{seconds:100,nanoseconds:2}}},
    {submission:{...data.submission,status:"needs_revision"}},
    {submission:{...data.submission,awardReceiptId:"another-receipt"}},
    {submission:{...data.submission,kind:"remote_hiit"}},
  ]) assert.throws(()=>recordedHonorReviewPlan({...data,...x}));
});
test("a matching closed record is a no-op, not a second award", () => {
  assert.deepEqual(recordedHonorReviewPlan({...data,submission:{...data.submission,status:"closed",awardedXp:5,awardReceiptId:receiptId}}),
    {alreadyClosed:true,awardedAmount:5});
  assert.throws(()=>recordedHonorReviewPlan({...data,submission:{...data.submission,status:"closed"}}));
});

function mockXpHttp({ deny = false, current = data.submission, archive = data.archive, receipt = data.receipt } = {}) {
  const { readFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { runInNewContext } = require("node:vm");
  const compiled=readFileSync(join(__dirname,"../lib/modules/xpHttp.js"),"utf8");
  const writes=[], events=[];
  const firestore={
    collection: name=>({doc:id=>({name,id})}),
    runTransaction: fn=>fn({
      getAll: async (...refs) => {
        assert.equal(refs.map(item=>item.name).join(","),"laneSubmissions,laneHistory,xpAwardReceipts");
        return [{data:()=>({[key]:current})},{data:()=>archive},{data:()=>receipt}];
      },
      update: (ref,patch)=>writes.push({ref,patch}),
    }),
  };
  const scopeError=Object.assign(new Error("no scope"),{code:"permission-denied"});
  const handlers={
    "firebase-admin/firestore": { getFirestore:()=>{events.push("firestore");return firestore;}, FieldValue:{serverTimestamp:()=>({sentinel:true})} },
    "firebase-functions/v2/https": { onRequest: handler=>handler },
    "cors": () => (_req,_res,next)=>next(),
    "../services/authoritativeXpService": {
      awardReceiptKey: (id,identity)=>{assert.equal(id,uid);assert.equal(identity,"lane-submission:honor:"+key);return receiptId;},
      dispatchAuthoritativeXp: async (_coach,payload)=>{events.push("award");return {ok:true,kind:payload.kind};},
    },
    "firebase-admin": { auth:()=>({verifyIdToken:async()=>({uid:"verified-coach"})}) },
    "../services/staffAuthorization": {
      COACH_STAFF_ROLES:["coach"],
      requireActiveStaff: async id=>{events.push("active");assert.equal(id,"verified-coach");return id;},
      requireCoachAthleteAccessById: async (_actor,id)=>{events.push("scope");assert.equal(id,uid);if(deny)throw scopeError;},
    },
    "../services/weekendClinicAccess": { listWeekendClinicRoster: async () => { throw new Error("Unexpected clinic roster call in Honor test"); } },
    "../services/honorSessionIdentity": require("../lib/services/honorSessionIdentity"),
    "../services/honorReviewReconciliationPolicy": require("../lib/services/honorReviewReconciliationPolicy"),
  };
  const exports={};
  runInNewContext(compiled,{exports,require:id=>{assert(Object.hasOwn(handlers,id),id);return handlers[id];}});
  const call=payload=>new Promise(resolve=>{
    const res={status(code){this.code=code;return this;},json(body){this.body=body;resolve(this);return this;}};
    exports.xpHttp({method:"POST",headers:{authorization:"Bearer test"},body:{data:payload}},res);
  });
  return {call,writes,events};
}
const special={uid,key,kind:"HONOR_RECONCILE_EXISTING",action:"closeRecordedHonorReview"};
test("the HTTP close-only route checks coach scope and writes only the existing submission",async()=>{
  const h=mockXpHttp();
  const r=await h.call(special);
  assert.equal(r.code,200);
  assert.equal(r.body.newXp,0);
  assert.equal(r.body.awardedAmount,5);
  assert.deepEqual(h.events,["active","scope","firestore"]);
  assert.equal(h.writes.length,1);
  assert.equal(h.writes[0].ref.name,"laneSubmissions");
  assert.equal(h.writes[0].patch[key+".reviewedBy"],"verified-coach");
  assert.deepEqual(Object.keys(h.writes[0].patch).sort(),["awardReceiptId","awardedXp","closedAt","reviewedAt","reviewedBy","status"].map(k=>key+"."+k).sort());
});
test("denied coach, conflicting archive and malformed close request never write or dispatch XP",async()=>{
  for (const [opts,payload,status] of [
    [{deny:true},special,403],[{archive:{...data.archive,awardedXp:10}},special,400],[{}, {...special,amount:5},400],
    [{current:{...data.submission,status:"needs_revision"}},special,400],
  ]) {
    const h=mockXpHttp(opts);
    assert.equal((await h.call(payload)).code,status);
    assert.equal(h.writes.length,0);
    assert(!h.events.includes("award"));
  }
});
test("the regular XP route still reaches the existing dispatcher",async()=>{
  const h=mockXpHttp();
  assert.equal((await h.call({uid,kind:"honor",amount:5})).body.kind,"HONOR");
  assert.deepEqual(h.events,["active","scope","award"]);
});
