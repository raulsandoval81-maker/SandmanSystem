import assert from "node:assert/strict";
import { test } from "node:test";
import { guard, guardOwner, checkJob, checkAward } from "../scripts/session-xp-1208-live-acceptance.mjs";

const uri = "https://stagingsessionautoawards-kvzwhz57qq-uc.a.run.app";
const valid = {
  name: "projects/sandman-combat-staging/locations/us-central1/jobs/firebase-schedule-stagingSessionAutoAwards-us-central1",
  state: "PAUSED", schedule: "0 */4 * * *", timeZone: "Etc/UTC",
  httpTarget: { uri: uri + "/", httpMethod: "POST",
    oidcToken: { audience: uri, serviceAccountEmail: "991554514268-compute@developer.gserviceaccount.com" } },
};
const env = { GITHUB_REPOSITORY: "raulsandoval81-maker/SandmanSystem",
  GITHUB_WORKFLOW_REF: "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
  GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_RUN_ATTEMPT: "1",
  GITHUB_RUN_ID: "49902946767", TEST_PROJECT: "sandman-combat-staging", TEST_CONFIRMATION: "SESSION_XP_1208_SYNTHETIC_ONLY" };
test("only the explicit protected staging run is eligible", () => {
  guard(env);
  for (const [k,v] of Object.entries({ TEST_PROJECT:"sandmandashboard", GITHUB_REF:"refs/heads/side",
    GITHUB_RUN_ATTEMPT:"2", TEST_CONFIRMATION:"", FIRESTORE_EMULATOR_HOST:"127.0.0.1",
    GOOGLE_CLOUD_PROJECT:"sandmandashboard" })) assert.throws(() => guard({...env,[k]:v}));
});
test("paused exact job; trailing slash allowed only on the target", () => {
  checkJob(valid,uri);
  checkJob({...valid,httpTarget:{...valid.httpTarget,uri}},uri);
  for (const bad of [{...valid,state:"ENABLED"},{...valid,schedule:"0 * * * *"},
    {...valid,name:valid.name+"-copy"},{...valid,httpTarget:{...valid.httpTarget,uri:uri+"/other"}},
    {...valid,httpTarget:{...valid.httpTarget,oidcToken:{...valid.httpTarget.oidcToken,audience:uri+"/"}}}]) {
    assert.throws(() => checkJob(bad,uri));
  }
});
test("receipts enforce amounts, review timing and duplicate prevention", () => {
  const r = (delta,mode="automatic") => ({sessionAwardMode:mode,result:{delta}});
  for (const [lane,amount] of [["spartan",5],["iron",10],["honor",5]]) {
    checkAward("early",lane,[]); checkAward("hold",lane,[]); checkAward("due",lane,[r(amount)]);
    assert.throws(() => checkAward("due",lane,[r(amount),r(amount)]));
    assert.throws(() => checkAward("early",lane,[r(amount)]));
    assert.throws(() => checkAward("hold",lane,[r(amount)]));
    assert.throws(() => checkAward("due",lane,[r(amount+1)]));
    assert.throws(() => checkAward("immediate",lane,[r(amount)]));
    checkAward("immediate",lane,[r(lane==="spartan"?5:10,"coach")]);
  }
});

test("Cloud Shell owner mode rejects CI, wrong projects and credential overrides", () => {
  const env = { TEST_PROJECT: "sandman-combat-staging", TEST_CONFIRMATION: "SESSION_XP_1208_OWNER_SYNTHETIC_ONLY", XP1208_OWNER_REVIEWED_SHA: "a".repeat(40) };
  guardOwner(env);
  for (const [key, value] of Object.entries({
    TEST_PROJECT: "sandmandashboard", TEST_CONFIRMATION: "SESSION_XP_1208_SYNTHETIC_ONLY",
    GCLOUD_PROJECT: "sandmandashboard", FIREBASE_AUTH_EMULATOR_HOST: "localhost:9099",
    XP1208_OWNER_REVIEWED_SHA: "main", CI: "true", GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "49902946767",
    GH_TOKEN: "override", GH_HOST: "example.invalid", CLOUDSDK_CORE_ACCOUNT: "other@example.invalid",
    GOOGLE_APPLICATION_CREDENTIALS: "/test/credentials", CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT: "other@example.invalid",
  })) assert.throws(() => guardOwner({ ...env, [key]: value }));
  assert.throws(() => guard(env));
});
