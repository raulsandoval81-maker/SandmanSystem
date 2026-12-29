import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import {join} from "node:path";
const base=process.env.RECOGNITION_LIVE_BASE,candidate=process.env.RECOGNITION_LIVE_CANDIDATE;
assert.ok(base&&candidate&&process.env.GCLOUD_PROJECT==="demo-recognition-local"&&!process.env.GOOGLE_APPLICATION_CREDENTIALS);
const require=createRequire(import.meta.url);
const oldStaff=require(join(base,"lib/services/staffAuthorization.js"));
const staff=require(join(candidate,"lib/services/staffAuthorization.js"));
const {normalizeAthlete}=require(join(candidate,"lib/engines/athlete-engine/athleteNormalizer.js"));
const {resolveAthleteStage}=require(join(base,"lib/engines/recognition-engine/resolveAthleteStage.js"));
const {buildCertificatePayload}=require(join(candidate,"lib/engines/certificate-engine/certificatePayloadEngine.js"));
const {buildStageRecognitionQueue}=require(join(candidate,"lib/modules/testRecognitionQueue.js"));
function athlete(id,extra={}){return normalizeAthlete({uid:id,uidCode:id,fullName:id,publicName:id,track:"F4",tier:"T0",stripeCount:1,xp:250,xpCap:1000,rosterStatus:"current",certificates:[],recognitionHistory:[],testing:{state:"ACTIVE"},...extra})}
test("new certificate queue uses exact existing certificate engine and excludes already-issued or legacy entries",()=>{
 const a=[athlete("F4_SYN_READY"),athlete("F4_SYN_TEST",{testing:{state:"ELIGIBLE"}}),athlete("F4_SYN_ISSUED",{certificates:[{type:"STRIPE",tier:0,stripe:1}]}),athlete("F4_SYN_LEGACY",{legacyAthlete:true,legacyEntryTier:0,legacyEntryStripe:1}),athlete("F4_SYN_EMPTY",{stripeCount:0,xp:0})];
 const original=structuredClone(a),actual=buildStageRecognitionQueue(a);
 const expected=a.filter(x=>buildCertificatePayload(x).printReady===true&&buildCertificatePayload(x).ceremonyEligible===true);
 assert.deepEqual(actual.certificates.map(x=>x.athleteUid),expected.map(x=>x.uid));
 assert.ok(actual.certificates.some(x=>x.athleteUid==="F4_SYN_READY"));
 assert.ok(!actual.certificates.some(x=>["F4_SYN_ISSUED","F4_SYN_LEGACY","F4_SYN_EMPTY"].includes(x.athleteUid)));
 assert.deepEqual(a,original);
});
test("preserve actual live stage resolution for all other lanes",()=>{
 const rows=[athlete("F4_A"),athlete("F4_B",{testing:{state:"ELIGIBLE"}}),athlete("F4_C",{testing:{state:"TESTING"}}),athlete("F4_D",{testing:{lastTestResult:"pass"}}),athlete("F4_E",{stripeCount:0,xp:0})];
 const expected={stripeAwards:[],testing:[],promotions:[],ceremonies:[]};
 for(const a of rows){const stage=resolveAthleteStage(a);const k={STRIPE_PROGRESS:"stripeAwards",TEST_ELIGIBLE:"testing",TEST_SCHEDULED:"testing",TESTING:"testing",TEMPLE:"testing",PROMOTION:"promotions",CEREMONY:"ceremonies"}[stage];if(k)expected[k].push(a.uid)}
 const q=buildStageRecognitionQueue(rows);
 for(const [key,ids] of Object.entries(expected))assert.deepEqual(q[key].map(x=>x.athleteUid),ids);
});
test("existing live coach authorization behavior remains identical",()=>{
 const coach={uid:"synthetic-coach",role:"coach",staff:{locationIds:["santa-ynez-valley"]}};
 const cases=[[coach,{locationId:"santa-ynez-valley"}],[coach,{locationId:"lompoc",coachUid:coach.uid}],[coach,{locationId:"lompoc",coachUid:"different-coach"}],[{uid:"synthetic-athlete",role:"athlete",staff:{}},{locationId:"santa-ynez-valley"}]];
 function outcome(fn,actor,a){try{fn(actor,a);return "allow"}catch(e){return e.code}}
 for(const [actor,a] of cases){assert.equal(outcome(staff.requireCoachAthleteAccess,actor,a),outcome(oldStaff.requireCoachAthleteAccess,actor,a))}
 assert.equal(outcome(staff.requireCoachAthleteAccess,...cases[2]),"permission-denied");
 assert.equal(outcome(staff.requireCoachAthleteAccess,...cases[3]),"permission-denied");
});
