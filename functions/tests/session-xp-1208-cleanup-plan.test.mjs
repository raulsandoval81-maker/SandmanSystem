import assert from "node:assert/strict";
import { test } from "node:test";
import { assertRelated, cleanupTargets, fingerprint, guardCleanup, interruptedRuns, runInterruptedCleanup } from "../scripts/session-xp-1208-cleanup-plan.mjs";

const flags = { TEST_PROJECT: "sandman-combat-staging", XP1208_CLEANUP_CONFIRMATION: "PREVIEW_XP1208_TWO_STAGING_RUNS" };
test("cleanup only accepts the two run IDs and distinct preview and delete confirmations", () => {
  assert.equal(new Set(interruptedRuns.flatMap(run => cleanupTargets(run).athletes)).size,24);
  assert.throws(() => cleanupTargets("1797460592512366049"));
  guardCleanup(flags,false);
  assert.throws(() => guardCleanup(flags,true));
  assert.throws(() => guardCleanup({...flags, TEST_PROJECT:"sandmandashboard"},false));
  assert.throws(() => guardCleanup({...flags, XP1208_CLEANUP_APPROVED_SHA256:"a".repeat(64)},false));
  guardCleanup({...flags, XP1208_CLEANUP_CONFIRMATION:"DELETE_XP1208_TWO_STAGING_RUNS", XP1208_CLEANUP_APPROVED_SHA256:"a".repeat(64)},true);
});
test("derived records need an exact UID and affirmative ownership; conflicting markers stop", () => {
  const run = interruptedRuns[0], uid = cleanupTargets(run).athletes[0];
  const snap = data => ({data:()=>data,get:k=>data[k]});
  assertRelated(snap({uid,synthetic:true,xp1208AcceptanceRun:run}),run,uid,false);
  assertRelated(snap({uid}),run,uid,true);
  assert.throws(() => assertRelated(snap({uid}),run,uid,false));
  assert.throws(() => assertRelated(snap({uid:"real"}),run,uid,true));
  assert.throws(() => assertRelated(snap({uid,synthetic:false}),run,uid,true));
  assert.throws(() => assertRelated(snap({uid,xp1208AcceptanceRun:interruptedRuns[1]}),run,uid,true));
});
test("approved hash binds exact paths, versions, account creation and checkout", () => {
  const doc = n => ({ref:{path:"athletes/fixture"},updateTime:{seconds:1,nanoseconds:n}});
  const user = creationTime => ({uid:"fixture-coach",metadata:{creationTime}});
  const base = fingerprint("reviewed",[doc(1)],[user("one")]);
  assert.notEqual(base,fingerprint("reviewed",[doc(2)],[user("one")]));
  assert.notEqual(base,fingerprint("reviewed",[doc(1)],[user("two")]));
  assert.notEqual(base,fingerprint("different",[doc(1)],[user("one")]));
});
test("empty preview is read-only; mismatched apply stops before any deletion", async () => {
  const absent = {exists:false}, empty = {docs:[]};
  const group = {get:async()=>empty,where:()=>({get:async()=>empty})};
  const ref = {get:async()=>absent,listCollections:async()=>[],collection:()=>group};
  const noWrite = () => assert.fail("Unexpected cloud write");
  const db = {doc:()=>ref,getAll:async()=>[absent,absent],collection:()=>group,batch:noWrite};
  const auth = {getUser:async()=>{throw Object.assign(new Error("missing"),{code:"auth/user-not-found"})},deleteUser:noWrite};
  const receipt = {};
  const args = {db,auth,checkout:"reviewed",verifyIdle:async()=>{},receipt,save:()=>{}};
  await runInterruptedCleanup(args);
  assert.equal(receipt.status,"PASS_STAGING_CLEANUP_PREVIEW_NO_WRITES");
  assert.deepEqual(receipt.documents,[]);
  await assert.rejects(runInterruptedCleanup({...args,approvedDigest:"a".repeat(64)}),/differs/);
});

test("approved apply deletes only a matched version and verifies it is gone", async t => {
  t.mock.method(Date,"now",()=>Date.parse("2026-12-17T00:00:00Z"));
  const run = interruptedRuns[0], staff = "staff/" + cleanupTargets(run).coach;
  const absent = {exists:false}, empty = {docs:[]};
  const group = {get:async()=>empty,where:()=>({get:async()=>empty})};
  const updateTime = {seconds:10,nanoseconds:1};
  let exists = true, seenDeletes = [];
  const refs = path => ({path, get:async()=>path === staff && exists ? {
    exists:true, ref:refs(path), updateTime,
    data:()=>({synthetic:true,xp1208AcceptanceRun:run}), get:k=>k === "role" ? "coach" : undefined,
  } : absent, listCollections:async()=>[],collection:()=>group});
  const db = {doc:refs,getAll:async()=>[absent,absent],collection:()=>group,batch:()=>({
    delete:(ref,condition)=>seenDeletes.push([ref.path,condition]),
    commit:async()=>{assert.deepEqual(seenDeletes,[[staff,{lastUpdateTime:updateTime}]]);exists=false;},
  })};
  const auth = {getUser:async()=>{throw Object.assign(new Error("missing"),{code:"auth/user-not-found"})},
    deleteUser:()=>assert.fail("Unexpected Auth delete")};
  const receipt = {}, args = {db,auth,checkout:"reviewed",verifyIdle:async()=>{},receipt,save:()=>{}};
  await runInterruptedCleanup(args);
  assert.deepEqual(receipt.documents,[staff]);
  await runInterruptedCleanup({...args,approvedDigest:receipt.digest});
  assert.equal(receipt.status,"PASS_STAGING_CLEANUP_VERIFIED");
  assert(!exists);
});
