import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const read = path => readFileSync(path, "utf8");
const helper = await import("data:text/javascript;base64," +
  Buffer.from(read("public/athletes/arsenal/arsenal-access-retry.js")).toString("base64"));
const leaf = read("public/athletes/arsenal/arsenal.app.js");
const nav = read("public/assets/js/athlete-nav.js");
const html = read("public/athletes/arsenal/arsenal.html");
const fail = code => Object.assign(new Error(code), { code });
const owner = { athleteId: "CaseSensitiveSelf", athlete: { profileType: "teen" } };

async function leafProbe(sequence) {
  const requests = [], delays = [], redirects = [], cards = new Map();
  const nodes = Object.fromEntries(["arsenal-access-status", "arsenal-access-message", "arsenal-access-retry"].map(id =>
    [id, { hidden: true, textContent: "", addEventListener(type, fn) { this[type] = fn; } }]));
  for (const key of ["combat-card","strength-card","honor-card"]) nodes[key] = { id:key };
  const code = leaf.slice(leaf.indexOf("async function loadUnlocks()"),leaf.indexOf("    const urlDiscipline ="));
  assert.ok(code.includes("resolveArsenalAccess"));
  let reloads=0;
  await runInNewContext(code+"\n  } catch(error) { throw error; }\n}\nloadUnlocks();", {
    URLSearchParams,
    window: { location: { search: "?id=unverified&discipline=boxing", replace(path) { redirects.push(path); }, reload(){reloads++;} } },
    document:{getElementById: id=>nodes[id]},
    setLocked(card,title,message){cards.set(card.id,{title,message});},
    resolveArsenalAccess:(fn, options)=>helper.resolveArsenalAccess(fn,{ ...options, pause:async ms=>{delays.push(ms);} }),
    isArsenalAccessUnavailable:helper.isArsenalAccessUnavailable,
    resolveSignedInSelfAthlete(...args){
      requests.push(args);
      const result=sequence.shift();
      if(result instanceof Error) throw result;
      return result;
    },
    athleteArsenalPage:()=>"/athletes/arsenal/arsenal.html",
    canonicalAthleteHref:(p,id,sport)=>p+"?id="+id+"&discipline="+sport,
    console:{error(){}},
  });
  return { requests, delays, redirects, cards, nodes, reloads:()=>reloads };
}
test("healthy access stays immediate and uses only the verified ID",async()=>{
  const p=await leafProbe([owner]);
  assert.equal(p.requests.length,1);
  assert.deepEqual(p.delays,[]);
  assert.equal(p.redirects[0],"/athletes/arsenal/arsenal.html?id=CaseSensitiveSelf&discipline=boxing");
});
test("temporary outage retries the same lookup exactly once without passing an identity hint",async()=>{
  const p=await leafProbe([fail("unavailable"),owner]);
  assert.deepEqual(p.requests,[[],[]]);
  assert.deepEqual(p.delays,[300]);
  assert.match(p.redirects[0],/id=CaseSensitiveSelf/);
});
test("persistent outage clears the loading state for all three cards and offers one user retry",async()=>{
  const p=await leafProbe([fail("unavailable"),fail("firestore/unavailable")]);
  assert.equal(p.requests.length,2);
  assert.deepEqual(p.redirects,[]);
  assert.equal(p.nodes["arsenal-access-status"].hidden,false);
  assert.equal(p.nodes["arsenal-access-retry"].hidden,false);
  for(const card of p.cards.values()) assert.match(card.message,/temporarily unavailable/);
  p.nodes["arsenal-access-retry"].click();
  assert.equal(p.reloads(),1);
});
test("permission denial and unverified result do not retry, redirect, or unlock any cards",async()=>{
  for (const outcome of [fail("permission-denied"),{athleteId:"",athlete:null}]) {
    const p=await leafProbe([outcome]);
    assert.equal(p.requests.length,1);
    assert.deepEqual(p.delays,[]);
    assert.deepEqual(p.redirects,[]);
    assert.equal(p.nodes["arsenal-access-retry"].hidden,true);
    for(const card of p.cards.values()) assert.match(card.message,/Unable to verify/);
  }
});
test("only the Full Arsenal drawer uses the retry; other routes keep their resolver",()=>{
  assert.match(nav,/location\.pathname === "\/athletes\/arsenal\/arsenal\.html"\s*\? await .*resolveArsenalAccess\(resolveSignedInSelfAthlete\)\s*: await resolveSignedInSelfAthlete\(\)/);
  assert.match(html,/id="arsenal-access-message" role="status"/);
  assert.match(html,/id="arsenal-access-retry" type="button" hidden/);
});
