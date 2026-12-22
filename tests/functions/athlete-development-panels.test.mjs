import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import { renderDevelopmentProgress } from "../../public/athletes/profile/development-progress.js";

const read=(path)=>readFileSync(path,"utf8");
const files="public/athletes/profile/";

for (const [page, source] of [["athlete-profile.html","profile.js"],["adult-profile.html","profile.js"]]) {
  test(page + " loads the shared full profile renderer exactly once", () => {
    const html = read(files + page).replace(/<!--[\s\S]*?-->/g, "");
    const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => ({
      src: tag.match(/\bsrc=["']([^"']+)["']/i)?.[1]?.split(/[?#]/)[0],
      module: /\btype=["']module["']/i.test(tag),
    }));
    assert.deepEqual(scripts.filter(({src}) => /(?:^|\/)(?:adult-)?profile\.js$/.test(src)),
      [{src: "/athletes/profile/profile.js", module: true}]);
  });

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
      // The meter and XP live in the always-visible summary; only segments are disclosed.
      assert.equal((section.match(/<details\b/g)??[]).length,1);
      assert.doesNotMatch(section,/<details[^>]*\sopen\b/);
      const details=section.match(/<details class="development-unit-details" hidden>\s*<summary class="development-unit-summary">([\s\S]*?)<\/summary>\s*<div class="development-unit-segments" data-development-segments><\/div>\s*<\/details>/);
      assert.ok(details);
      assert.match(details[1],new RegExp('id="'+lane+'Decal"'));
      assert.match(details[1],new RegExp('id="'+lane+'MetaRight"'));
      assert.doesNotMatch(section,/<button\b|<a\b|data-block=|unlock-hint|lock-icon|\bcollapsed\b/);
      assert.doesNotMatch(section,new RegExp(lane==="strength"?"/honor-hero":"/strength-hero"));
    }
    // Legacy display-lock helpers don't select these static cards. Leave training logic untouched.
    assert.match(read(files+source),/querySelector\(\x60\.drop\[data-block=/);
  });

  test(page + " keeps supporting rows as native, closed disclosures",()=>{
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

test("each Rings summary becomes visible after rendering, with six segments based on existing XP",()=>{
  for (const [kind,unitXP,capXP,fill,complete] of [
    ["strength",60,60,[15,0,0,0,0,0],0],
    ["honor",50,450,[100,13,0,0,0,0],1],
  ]) {
    const ringAttrs={}, stripAttrs={};
    const strip={setAttribute:(key,value)=>stripAttrs[key]=value};
    const details={hidden:true,open:false,querySelector:selector=>{
      assert.equal(selector,"[data-development-segments]");
      return strip;
    }};
    const el={setAttribute:(key,value)=>ringAttrs[key]=value,closest:selector=>{
      assert.equal(selector,".development-unit-details");
      return details;
    }};
    assert.equal(renderDevelopmentProgress(el,{kind,unitXP,step:400,capXP,slots:6}),unitXP+" / 400 XP");
    assert.equal(details.hidden,false);
    assert.equal(details.open,false);
    assert.equal(ringAttrs["aria-valuenow"],String(unitXP));
    assert.equal(ringAttrs["aria-valuemax"],"400");
    assert.match(stripAttrs["aria-label"],new RegExp(complete+" of 6 units complete$"));
    assert.deepEqual([...strip.innerHTML.matchAll(/--unit-fill:(\d+)%/g)].map(match=>Number(match[1])),fill);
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
    for (const [lane, label] of [["strength","Rings of Fire"],["honor","Rings of Knowledge"]]) {
      const section=html.match(new RegExp('<section id="'+lane+'Lane"[\\s\\S]+?</section>'))?.[0];
      assert.ok(section);
      const summary=section.match(/<summary class="development-unit-summary">([\s\S]*?)<\/summary>/)?.[1];
      assert.ok(summary);
      assert.match(summary,new RegExp('<span class="development-progress__label">'+label+'</span>'));
      assert.match(summary,/<span class="development-progress__unit">Current unit<\/span>/);
    }
  }
  const css=read(files+"profile.css");
  assert.match(css,/#strengthDecal \.development-progress__fill\{[^}]+drop-shadow/);
  assert.match(css,/#strengthDecal \.development-progress__fill\[stroke-dasharray="100 100"\]\{[^}]+stroke:#cbd8e6/);
  assert.match(css,/#honorDecal\{[^}]+radial-gradient/);
});
