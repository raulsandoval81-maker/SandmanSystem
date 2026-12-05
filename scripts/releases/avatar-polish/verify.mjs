import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const data=src=>'data:text/javascript;base64,'+Buffer.from(src).toString('base64');
const files=name=>readFileSync(new URL('../../../public/assets/js/'+name,import.meta.url),'utf8');
const style=await import(data(files('athlete-portrait-style.js')));
const portrait=await import(data(files('athlete-rank-portrait.js').replace('./digital-belt.js',data(files('digital-belt.js')))));
test('female avatar and hair are local cosmetics and old settings keep their look',()=>{
  assert.equal(style.normalizePortraitStyle({hair:'curls'}).avatar,'original');
  assert.equal(style.normalizePortraitStyle({avatar:'female',hair:'braid',rank:'Legend'}).hair,'braid');
  assert.equal(style.normalizePortraitStyle({avatar:'female'}).avatar,'female');
  assert.equal(style.normalizePortraitStyle({avatar:'<svg>',stripes:4}).avatar,'original');
  assert.equal(style.normalizePortraitStyle({avatar:'female',rank:'Legend',stripes:4}).rank,undefined);
  assert.equal(style.selfPortraitKey({uid:'owner'},{id:'f8',authUid:'another'}),'');
});
test('current helmet follows known rank and youth cannot switch into the MMA kit',()=>{
  const p=(track,discipline)=>portrait.rankPortraitModel({rank:'Hero',shirtColor:'#8d5ec9',beltClass:'belt-p2l-champion',stripes:2,track,discipline});
  assert.equal(p('adult','mma').sportKit,'mma');
  assert.equal(p('adult','mma').badgeFile,'hero-purple-v3.png');
  assert.equal(p('adult','wrestling').stripes,2);
  assert.equal(p('youth','mma').sportKit,'');
});
test('polish does not introduce progression writes, face photos, or House crest to competition gear',()=>{
  const sources=['athlete-rank-portrait.js','athlete-portrait-style.js','athlete-portrait-editor.js'].map(files).join('\n');
  assert.doesNotMatch(sources,/\b(?:setDoc|updateDoc|addDoc|firebase-init|photoUrl|house-badge|spartan-seal)\b/);
  assert.match(sources,/Collected Badges/);
  assert.match(sources,/img\.badge-history-small/);
});
