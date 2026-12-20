import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const read=(path)=>readFileSync(path,"utf8");
const files="public/athletes/profile/";
const {renderDevelopmentProgress}=await import("data:text/javascript;base64,"+Buffer.from(read(files+"development-progress.js")).toString("base64"));

for (const [page, source] of [["athlete-profile.html","profile.js"],["adult-profile.html","adult-profile.js"]]) {
  test(page + " keeps both development panels visible and read-only",()=>{
    const html=read(files+page);
    for (const lane of ["strength","honor"]) {
      const section=html.match(new RegExp('<section id="'+lane+'Lane"[\\s\\S]+?</section>'))?.[0];
      assert.ok(section);
      assert.match(section,new RegExp('class="card progress-pillar" aria-labelledby="'+lane+'Title"'));
      assert.match(section,new RegExp('<h2 id="'+lane+'Title"'));
      assert.match(section,new RegExp('id="'+lane+'Body" class="development-pillar-body"'));
      if (lane === "strength") assert.match(section, /\/strength-hero[^"]+\.png/);
      else assert.match(section, /data-progress-banner="honor" hidden>/);
      assert.match(section,new RegExp('id="'+lane+'Decal"'));
      assert.match(section,new RegExp('id="'+lane+'MetaRight"'));
      assert.equal((html.match(new RegExp('id="'+lane+'Body"','g'))??[]).length,1);
      assert.doesNotMatch(section,/<button\b|<a\b|<details\b|data-block=|unlock-hint|lock-icon|\bcollapsed\b/);
      assert.doesNotMatch(section,new RegExp(lane==="strength"?"/honor-hero":"/strength-hero"));
    }
    // Legacy display-lock helpers don't select these static cards. Leave training logic untouched.
    assert.match(read(files+source),/querySelector\(\x60\.drop\[data-block=/);
  });

  test(page + " keeps only supporting rows as native, closed disclosures",()=>{
    const html=read(files+page);
    for (const id of ["skillsLane","statsLane","achievementLane","activityLane"]) {
      const section=html.match(new RegExp('<section id="'+id+'"[\\s\\S]+?</section>'))?.[0];
      assert.ok(section);
      assert.match(section,/<details class="profile-accordion(?: recent-feed-accordion)?"\s*>\s*<summary>/);
      assert.doesNotMatch(section,/<details[^>]*\sopen\b/);
    }
    assert.doesNotMatch(html,/content:\s*"[+＋−]"/);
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

test("the shared chevron points down closed and up open, with a visible focus ring",()=>{
  const css=read(files+"profile.css");
  assert.match(css,/\.profile-accordion > summary::after\{[^}]+rotate\(45deg\)/);
  assert.match(css,/\.profile-accordion\[open\] > summary::after\{[^}]+rotate\(225deg\)/);
  assert.match(css,/\.profile-accordion > summary:focus-visible\{[^}]+outline:/);
});

test("Strength and Honor use distinct names and art around the unchanged XP readout",()=>{
  for (const page of ["athlete-profile.html","adult-profile.html"]) {
    const html=read(files+page);
    assert.match(html,/id="strengthDecal"[\s\S]{0,110}Rings of Fire<span class="development-progress__unit">Current unit/);
    assert.match(html,/id="honorDecal"[\s\S]{0,110}Rings of Knowledge<span class="development-progress__unit">Current unit/);
  }
  const css=read(files+"profile.css");
  assert.match(css,/#strengthDecal \.development-progress__fill\{[^}]+drop-shadow/);
  assert.match(css,/#strengthDecal \.development-progress__fill\[stroke-dasharray="100 100"\]\{[^}]+stroke:#cbd8e6/);
  assert.match(css,/#honorDecal\{[^}]+radial-gradient/);
});
