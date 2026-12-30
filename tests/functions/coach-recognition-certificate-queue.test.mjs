import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { buildStageRecognitionQueue } = require("../../functions/lib/modules/testRecognitionQueue.js");
const { normalizeAthlete } = require("../../functions/lib/engines/athlete-engine/athleteNormalizer.js");
const { buildCertificatePayload } = require("../../functions/lib/engines/certificate-engine/certificatePayloadEngine.js");
function athlete(id, extra = {}) {
  return normalizeAthlete({
    uid: id, uidCode: id, publicName: id, fullName: id, track: "F4",
    tier: "T0", stripeCount: 1, xp: 250, xpCap: 1000, rosterStatus: "current",
    testing: { state:"ACTIVE" }, certificates: [], recognitionHistory: [], ...extra
  });
}
test("ready certificate joins its independent queue without modifying athlete or stage", () => {
  const a=athlete("F4_READY"), before=structuredClone(a);
  const q=buildStageRecognitionQueue([a]);
  assert.deepEqual(q.certificates.map(x=>x.decision),[{tier:0,stripe:1}]);
  assert.equal(q.stripeAwards.length,1);
  assert.deepEqual(a,before);
});
test("issued certificates and legacy placement are not advertised as ready", () => {
  const samples=[
    athlete("F4_ISSUED_HISTORY",{recognitionHistory:[{type:"STRIPE_AWARD",tier:0,stripe:1}]}),
    athlete("F4_ISSUED_CERT",{certificates:[{type:"STRIPE",tier:0,stripe:1}]}),
    athlete("F4_LEGACY",{legacyAthlete:true,legacyEntryTier:0,legacyEntryStripe:1}),
    athlete("F4_NOT_READY",{stripeCount:0,xp:0}),
  ];
  assert.equal(buildStageRecognitionQueue(samples).certificates.length,0);
  assert.ok(samples.every(a=>!buildCertificatePayload(a).printReady));
});
test("testing-stage certificate still appears, using exactly the generator-derived tier and stripe", () => {
  const a=athlete("F4_TESTING",{testing:{state:"ELIGIBLE"}});
  const p=buildCertificatePayload(a), q=buildStageRecognitionQueue([a]);
  assert.equal(q.testing.length,1);
  assert.deepEqual(q.certificates[0].decision,{tier:p.tier,stripe:p.stripe});
  assert.equal(q.certificates[0].stage,"TEST_ELIGIBLE");
});
test("existing stage routes not changed", () => {
  const a=athlete("F4_PROMO",{testing:{lastTestResult:"pass"}});
  const b=athlete("F4_TESTING",{testing:{state:"TESTING"}});
  const c=athlete("F4_STRIPE");
  const q=buildStageRecognitionQueue([a,b,c]);
  assert.deepEqual(q.promotions.map(x=>x.athleteUid),["F4_PROMO"]);
  assert.deepEqual(q.testing.map(x=>x.athleteUid),["F4_TESTING"]);
  assert.deepEqual(q.stripeAwards.map(x=>x.athleteUid),["F4_STRIPE"]);
});

test("earned fourth stripe remains ready in testing until issued for the same tier",()=>{
  const earned={stripeCount:4,xp:1000,testing:{state:"ELIGIBLE"}};
  const ready=athlete("F4_SYN_FOUR",earned);
  assert.deepEqual(buildStageRecognitionQueue([ready]).certificates.map(row=>row.decision),[{tier:0,stripe:4}]);
  for(const evidence of [
    {certificates:[{type:"STRIPE",tier:0,stripe:4}]},
    {recognitionHistory:[{type:"STRIPE_AWARD",tier:0,stripe:4}]}
  ]){
    const issued=athlete("F4_SYN_ISSUED",{...earned,...evidence});
    assert.equal(buildStageRecognitionQueue([issued]).certificates.length,0);
    assert.equal(buildCertificatePayload(issued).printReady,false);
  }
});
