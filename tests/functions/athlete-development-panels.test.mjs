import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const read=(path)=>readFileSync(path,"utf8");
const files="public/athletes/profile/";
const {renderDevelopmentProgress}=await import("data:text/javascript;base64,"+Buffer.from(read(files+"development-progress.js")).toString("base64"));

for (const [page, source] of [["athlete-profile.html","profile.js"],["adult-profile.html","adult-profile.js"]]) {
  test(page + " keeps each PNG and XP unit behind its own chevron",()=>{
    const html=read(files+page);
    for (const lane of ["strength","honor"]) {
      const section=html.match(new RegExp('<section id="'+lane+'Lane"[\\s\\S]+?</section>'))?.[0];
      assert.ok(section);
      assert.match(section,new RegExp('aria-expanded="false" aria-controls="'+lane+'Body"'));
      const [header,body]=section.split(new RegExp('<div id="'+lane+'Body" class="drop-body collapsed development-pillar-body">'));
      assert.ok(body);
      assert.doesNotMatch(header,/<img|Decal/);
      assert.match(body,new RegExp('/'+lane+'-hero[^"]+\\.png'));
      assert.match(body,new RegExp('id="'+lane+'Decal"'));
      assert.match(body,new RegExp('id="'+lane+'MetaRight"'));
      assert.equal((html.match(new RegExp('id="'+lane+'Body"','g'))??[]).length,1);
      assert.doesNotMatch(body,new RegExp(lane==="strength"?"/honor-hero":"/strength-hero"));
    }
    assert.match(read(files+source),/if \(body && locked\) body\.classList\.add\("collapsed"\)/);
  });
  test(page + " does not show placeholder competition records",()=>{
    const html=read(files+page);
    const stats=html.match(/<section id="statsLane"[\s\S]+?<\/section>/)?.[0];
    assert.ok(stats);
    assert.match(stats,/No verified competition results to display here yet/);
    assert.doesNotMatch(stats,/8–3|0–0|W · W|Preview data|<strong>\d+<\/strong>/);
    const js=read(files+source);
    assert.match(js,/where\("athleteUid", "==", athleteId\)/);
  });
}

test("the ring has no stray fill at zero and accurately reads partial and complete XP",()=>{
  for (const [kind,xp,cap,percent] of [["strength",0,400,0],["honor",100,400,25],["strength",200,400,50],["honor",400,400,100],["strength",300,600,50]]) {
    const attrs={};
    const el={setAttribute:(key,value)=>attrs[key]=value};
    assert.equal(renderDevelopmentProgress(el,{kind,unitXP:xp,step:cap}),`${xp} / ${cap} XP`);
    assert.equal(attrs["aria-valuenow"],String(xp));
    assert.equal(attrs["aria-valuemax"],String(cap));
    assert.equal(attrs["aria-valuetext"],`${xp} of ${cap} XP (${percent}%)`);
    assert.match(el.innerHTML,new RegExp(percent+'%'));
    if (xp===0) assert.doesNotMatch(el.innerHTML,/development-progress__fill/);
    else assert.match(el.innerHTML,new RegExp('stroke-dasharray="'+percent+' 100"'));
  }
});

test("Collected Badges uses explicit high contrast in both themes",()=>{
  const css=read("public/assets/css/athlete-rank-portrait.css");
  assert.match(css,/\[data-collected-badges\] summary\{[^}]+color:#f6f8fc/);
  assert.match(css,/\.collected-badges__count\{[^}]+color:#e4edf9;background:#2a384b/);
});
