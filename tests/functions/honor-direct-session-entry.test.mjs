import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const read = p => readFileSync(new URL("../../public"+p, import.meta.url),"utf8");
const entry=read("/athletes/lanes/honor/index.html");
const js=read("/athletes/lanes/honor/honor.js");
const isolated=js.replace(/^import [\s\S]*?from "[^"]+";\n/gm,"").replace(/loadHonorSession\(\);\s*$/,"await loadHonorSession();");

test("Honor HTML loads the versioned, signed-in-self session module",()=>{
  assert.match(entry,/honor\.js\?v=signed-in-session-1/);
  assert.match(js,/const \{ athleteId, athlete \} = await resolveSignedInSelfAthlete\(\)/);
  assert.doesNotMatch(js,/Missing athlete id|params\.get\("id"\)/);
});

async function run(verified, search="") {
  const root={}, back={}, calls=[];
  await runInNewContext("(async()=>{"+isolated+"})()", {
    document:{getElementById:()=>root,querySelector:()=>back},
    location:{search}, URLSearchParams,
    resolveSignedInSelfAthlete:async()=>{calls.push("self");return verified;},
    getActiveVaultSession:async()=>{calls.push("lesson");throw Error("fixture stop before further I/O");},
    resolveF8RemoteAccess:()=>({honor:false}), console:{log(){},warn(){},error(){}},
  });
  return {root,back,calls};
}
test("direct URL needs no ID and a supplied ID never replaces the verified athlete",async()=>{
  for (const query of ["","?id=OTHER_FIXTURE"]) {
    const r=await run({athleteId:"F4_VERIFIED",athlete:{stripeCount:2}},query);
    assert.deepEqual(r.calls,["self","lesson"]);
    assert.match(r.back.href,/id=F4_VERIFIED$/);
  }
});
test("Honor still blocks anonymous and locked athletes before loading a session",async()=>{
  const signedOut=await run({}, "?id=OTHER_FIXTURE");
  assert.deepEqual(signedOut.calls,["self"]);
  assert.match(signedOut.root.textContent,/sign-in is required/);
  const locked=await run({athleteId:"F4_VERIFIED",athlete:{stripeCount:1}});
  assert.deepEqual(locked.calls,["self"]);
  assert.match(locked.root.innerHTML,/Earn Stripe 2/);
});
