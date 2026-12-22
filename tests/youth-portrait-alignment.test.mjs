import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {rankPortraitModel} from "../public/assets/js/athlete-rank-portrait.js";
const js=readFileSync(new URL("../public/athletes/profile/mini-profile.js",import.meta.url),"utf8");
const css=readFileSync(new URL("../public/athletes/profile/mini-profile.css",import.meta.url),"utf8");
const html=readFileSync(new URL("../public/athletes/profile/mini-profile.html",import.meta.url),"utf8");
const map=Function("return ("+js.match(/const colorMap = (\{[\s\S]*?\});/)[1]+")")();
test("Youth portrait uses compatible rank classes for each discipline and keeps earned stripes",()=>{
  for(const rank of ["Shadow","Prospect","Competitor","Contender","Champion"]){
    for(const discipline of ["wrestling","muay-thai"]){
      const model=rankPortraitModel({rank,shirtColor:"#f4f4f4",beltClass:map[rank],stripes:2,track:"youth",discipline});
      assert.ok(model,rank+" "+discipline);assert.equal(model.stripes,2);
      if(rank==="Shadow")assert.equal(model.beltClass,discipline==="wrestling"?"belt-z2h-shadow":"belt-z2h-shadow-gray");
    }
  }
  assert.match(js,/renderAthleteRankPortrait\(portraitRoot, \{\s*rank: rankName, shirtColor: rankColor, beltClass: mappedColor/);
  assert.match(js,/colorClass: youthCurrentBeltClass\(rankName, activeDiscipline\) \|\| mappedColor/);
});
test("Unverified ranks retain fallback; rendered portrait alone hides duplicate summary labels",()=>{
  assert.match(js,/current\.rankVerified \? renderAthleteRankPortrait/);
  assert.match(js,/if \(portraitArt && !portraitRoot\.hidden\)/);
  assert.match(css,/\[data-portrait-ready\] #stripeText/);
  assert.match(css,/\[data-portrait-ready\] #progressLabel\{display:none\}/);
  assert.match(html,/id="stripeText"/);
  assert.match(css,/profile-accordion > summary::after\{content:""/);
  assert.doesNotMatch(html,/\.skill-accordion summary::after/);
});
