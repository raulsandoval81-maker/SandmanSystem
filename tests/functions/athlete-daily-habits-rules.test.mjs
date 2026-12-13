import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const req=createRequire(process.env.HABITS_DEPS || new URL("../../package.json",import.meta.url));
const { initializeTestEnvironment, assertSucceeds, assertFails }=req("@firebase/rules-unit-testing");
const { collection,doc,setDoc,getDoc,getDocs,deleteDoc,serverTimestamp,query,where,limit }=req("firebase/firestore");
const rules=await readFile(new URL("../../firestore.rules",import.meta.url),"utf8");
const env=await initializeTestEnvironment({projectId:"demo-daily-habits",firestore:{rules}});
const col=(db,uid="owner",profile="F8_TEST")=>collection(db,"athleteDailyHabits",uid,"profiles",profile,"entries");
const entry=(db,uid,profile,id="one")=>doc(col(db,uid,profile),id);
const signed=(uid,provider="password")=>env.authenticatedContext(uid,{firebase:{sign_in_provider:provider}}).firestore();
const water=()=>({kind:"water",day:"2026-12-11",amount:8,createdAt:serverTimestamp()});
try {
  await env.withSecurityRulesDisabled(async c=>{
    const db=c.firestore();
    await setDoc(doc(db,"athletes","F8_TEST"),{authUid:"owner"});
    await setDoc(doc(db,"athletes","F4_OTHER"),{authUid:"other"});
    await setDoc(doc(db,"athletes","legacy"),{});
    await setDoc(doc(db,"athletes","anon"),{authUid:"anon"});
    await setDoc(doc(db,"staff","coach"),{role:"coach",status:"active"});
  });
  await test("athlete can add, fetch, list, and remove their own entries",async()=>{
    const own=signed("owner");
    const d=entry(own);
    await assertSucceeds(setDoc(d,water()));
    assert.equal((await assertSucceeds(getDoc(d))).data().amount,8);
    const result=await assertSucceeds(getDocs(query(col(own),where("day",">=","2026-12-05"),where("day","<=","2026-12-11"),limit(351))));
    assert.equal(result.size,1);
    await assertFails(getDocs(col(own)));
    await assertFails(setDoc(d,{...water(),amount:16}));
    await assertSucceeds(deleteDoc(d));
  });
  await test("unauthenticated, anonymous, other athlete, and coach do not gain access",async()=>{
    await assertSucceeds(setDoc(entry(signed("owner")),water()));
    for(const db of [env.unauthenticatedContext().firestore(),signed("other"),signed("coach"),signed("owner","anonymous")]){
      await assertFails(getDoc(entry(db)));
      await assertFails(getDocs(query(col(db),limit(7))));
      await assertFails(setDoc(entry(db,undefined,undefined,"new"),water()));
      await assertFails(deleteDoc(entry(db)));
    }
    await assertFails(setDoc(entry(signed("other"),"other","F8_TEST"),water()));
    await assertFails(setDoc(entry(signed("anon","anonymous"),"anon","anon"),water()));
    await assertSucceeds(setDoc(entry(signed("legacy"),"legacy","legacy"),water()));
  });
  await test("bounded input, no photos/XP or caller-created timestamps, and no access after athlete reassignment",async()=>{
    const own=signed("owner");
    const good={kind:"sleep",day:"2026-12-11",amount:435,createdAt:serverTimestamp()};
    await assertSucceeds(setDoc(entry(own,undefined,undefined,"sleep"),good));
    for(const [index,value] of [{...water(),photo:"private.jpg"},{...water(),xp:5},{...water(),amount:129},
      {...good,amount:431},{...water(),createdAt:new Date(0)},{...water(),day:"12-11-2026"},
      {kind:"food",day:"2026-12-11",meal:"Lunch",note:"x".repeat(101),createdAt:serverTimestamp()}].entries())
      await assertFails(setDoc(entry(own,undefined,undefined,"bad"+index),value));
    await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),"athletes","F8_TEST"),{authUid:"other"}));
    await assertFails(getDoc(entry(own)));
    await assertFails(getDoc(entry(signed("other"))));
    await assertSucceeds(setDoc(entry(signed("other"),"other","F8_TEST"),water()));
  });
} finally {await env.cleanup();}
