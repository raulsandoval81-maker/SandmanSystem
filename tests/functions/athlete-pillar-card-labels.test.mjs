import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const open=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const {spartanCardLabel, characterCardLabel} = await import("data:text/javascript;base64,"+Buffer.from(open("public/assets/js/athlete-pillar-card-labels.js")).toString("base64"));
test('both cards use track then actual session',()=>{
  assert.equal(spartanCardLabel({level:1,nextSessionN:1,session:{level:1,sessionN:1}}),'Spartan · Level 1 · Session 1');
  assert.equal(characterCardLabel({segmentId:'segment1',missionN:1}),'Character 1 · Self · Session 1');
  assert.equal(characterCardLabel({segmentId:'segment6',missionN:7}),'Character 6 · Legacy · Session 7');
});
test('unknown or inconsistent records never claim a session',()=>{
  assert.equal(spartanCardLabel({level:1,nextSessionN:1}), 'Spartan');
  assert.equal(spartanCardLabel({level:2,nextSessionN:42,session:{level:2,sessionN:41}}), 'Spartan');
  assert.equal(spartanCardLabel({complete:true}), 'Spartan · Complete');
  assert.equal(characterCardLabel({segmentId:'segment2'}), 'Character 2 · Teammates');
  assert.equal(characterCardLabel({segmentId:'segment9',missionN:1}), 'Character');
});
test('Full Arsenal keeps both pillar titles and reads progress only from an open card',()=>{
  const html=open("public/athletes/arsenal/arsenal.html"), app=open("public/athletes/arsenal/arsenal.app.js");
  assert.match(html,/<h2>Strength /);
  assert.match(html,/<h2>Honor /);
  assert.match(app,/if \(strengthUnlocked\) \{[\s\S]*?fillOpenPillarSubtitle\(strengthCard[\s\S]*?spartanAction\("load", \{ athleteId \}\)\)\);\s*\} else/);
  assert.match(app,/if \(honorUnlocked\) \{[\s\S]*?fillOpenPillarSubtitle\(honorCard[\s\S]*?loadHonorCardContext\(\{ athleteId, athlete \}\)\)\);\s*\} else/);
});
