import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const style = await import("data:text/javascript;base64," + readFileSync("public/assets/js/athlete-portrait-style.js").toString("base64"));
const {selfPortraitKey, normalizePortraitStyle, portraitStyleSettings} = style;
test("only the profile owner has a style key; account and athlete IDs are isolated", () => {
  const u={uid:"alpha"}, a={id:"one",authUid:"alpha"};
  assert.ok(selfPortraitKey(u,a));
  assert.notEqual(selfPortraitKey(u,a),selfPortraitKey(u,{...a,id:"two"}));
  assert.equal(selfPortraitKey({uid:"bravo"},a),"");
  assert.equal(selfPortraitKey({...u,isAnonymous:true},a),"");
  assert.equal(selfPortraitKey(u,{id:"alpha",authUid:"bravo"}),"");
  assert.ok(selfPortraitKey(u,{id:"alpha"}));
});
test("only neutral cosmetics survive normalization; rank and invalid markup are discarded", () => {
  assert.deepEqual(normalizePortraitStyle({tone:"deep",hair:"curls",shirt:"raglan",rank:"Legend",stripes:4}),{avatar:"original",tone:"deep",hair:"curls",shirt:"raglan",pose:"ease"});
  assert.deepEqual(normalizePortraitStyle({tone:"<img>",hair:"__proto__",shirt:[],shirtColor:"#000"}),{avatar:"original",tone:"tan",hair:"short",shirt:"classic",pose:"ease"});
});
test("cosmetics persist to the owned key, don't follow the next athlete, fail safely if unavailable", () => {
  const data=new Map(), storage=()=>({setItem:(k,v)=>data.set(k,v),getItem:k=>data.get(k)});
  const a=portraitStyleSettings("alpha",storage), b=portraitStyleSettings("bravo",storage);
  assert.equal(a.save({tone:"light",rank:"Hero"}),true);
  assert.equal(a.load().tone,"light");
  assert.equal(b.load().tone,"tan");
  assert.equal(JSON.parse(data.get("alpha")).rank,undefined);
  assert.equal(portraitStyleSettings("",storage).save({}),false);
  const blocked=portraitStyleSettings("alpha",()=>{throw Error("blocked");});
  assert.equal(blocked.load().tone,"tan");
  assert.equal(blocked.save({tone:"deep"}),false);
});

test("pose is allowlisted and existing saved looks default to At Ease", () => {
  assert.equal(normalizePortraitStyle({hair:"curls"}).pose,"ease");
  for (const pose of ["ease","ready","victory","sport-stance"]) assert.equal(normalizePortraitStyle({pose}).pose,pose);
  assert.equal(normalizePortraitStyle({pose:"<svg>"}).pose,"ease");
  assert.equal(normalizePortraitStyle({pose:"hips"}).pose,"ease");
  const entries=new Map(),storage=()=>({getItem:k=>entries.get(k),setItem:(k,v)=>entries.set(k,v)});
  const settings=portraitStyleSettings("test-owner",storage);
  assert.equal(settings.save({pose:"ready",stripes:4}),true);
  assert.equal(settings.load().pose,"ready");
  assert.equal(JSON.parse(entries.get("test-owner")).stripes,undefined);
});
