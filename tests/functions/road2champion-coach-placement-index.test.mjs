import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const counts = { T0: 14, T1: 14, T2: 23, T3: 26, T4: 30, CHAMPION_EXTENDED_DEVELOPMENT: 14 };
const disciplines = [
  { slug: "z2h-wrestling", manifest: "youth-wrestling-placement-manifest.json" },
  { slug: "z2h-boxing", manifest: "youth-boxing-placement-manifest.json" },
  { slug: "z2h-kickboxing", manifest: "youth-muay-thai-placement-manifest.json" },
];

test("Coach placement indexes use all manifest entries and original Coach Card URLs", () => {
  for (const discipline of disciplines) {
    const manifest = JSON.parse(readFileSync(`public/assets/data/${discipline.manifest}`, "utf8"));
    assert.deepEqual(manifest.approvedCounts, discipline.slug === "z2h-wrestling" ? { ...counts, T1: 17, T2: 20 } : counts);
    assert.equal(manifest.placements.length, 121);
    assert.equal(new Set(manifest.placements.map(({ cardId }) => cardId)).size, 121);
    for (const entry of manifest.placements) {
      assert.ok(entry.originalCardPath);
      assert.ok(existsSync(entry.originalCardPath), entry.originalCardPath);
      assert.match(readFileSync(entry.originalCardPath, "utf8"), new RegExp(`data-id=["']${entry.cardId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`));
    }
    const page = readFileSync(`public/coaches/cards/youth/${discipline.slug}/index.html`, "utf8");
    assert.match(page, new RegExp(`/assets/data/${discipline.manifest}`));
    assert.match(page, new RegExp(`data-legacy-base="/coaches/cards/youth/${discipline.slug}"`));
    for (let tier = 0; tier <= 7; tier += 1) {
      assert.ok(existsSync(`public/coaches/cards/youth/${discipline.slug}/t${tier}/index.html`));
    }
  }
});

test("shared Coach renderer is manifest-driven, read-only, and links preserved card paths", () => {
  const renderer = readFileSync("public/coaches/cards/youth/road2champion-placement-index.js", "utf8");
  assert.match(renderer, /entry\.originalCardPath/);
  assert.match(renderer, /manifest\.approvedCounts/);
  assert.match(renderer, /CHAMPION_EXTENDED_DEVELOPMENT/);
  assert.doesNotMatch(renderer, /updateDoc|setDoc|runTransaction|promoteTier|issueCertificate|executionMode\s*=/);
});

test("Youth and Master indexes link every approved discipline placement page", () => {
  const indexes = [
    readFileSync("public/coaches/cards/youth/index.html", "utf8"),
    readFileSync("public/coaches/cards/master/index.html", "utf8"),
  ];
  for (const source of indexes) for (const discipline of disciplines) {
    assert.match(source, new RegExp(`/coaches/cards/youth/${discipline.slug}/`));
  }
  assert.doesNotMatch(indexes.join("\n"), /Youth — Zero 2 Hero Kickboxing[\s\S]{0,200}Coming Soon/);
});

test("Coach curriculum uses three age tracks and separates support", () => {
  const hub = readFileSync("public/coaches/cards/index.html", "utf8");
  const tracks = hub.match(/<section class="grid" aria-label="Curriculum tracks">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(tracks);
  for (const age of ["youth","teen","adult"]) assert.match(tracks,new RegExp("/coaches/cards/"+age+"/index.html"));
  assert.doesNotMatch(tracks,/warmup|conditioning|games|mat-talk/);
  const support=hub.match(/<section class="grid" aria-label="Practice support">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(support);
  for (const p of ["warmup","conditioning","games","mat-talk"]) assert.match(support,new RegExp("/coaches/cards/"+p+"/index.html"));
  const teen=readFileSync("public/coaches/cards/teen/index.html","utf8");
  for(const slug of ["p2l-wrestling","p2l-boxing","p2l-kickboxing"]) {
    assert.match(teen,new RegExp("/coaches/cards/teen/"+slug+"/"));
    assert.ok(existsSync("public/coaches/cards/teen/"+slug+"/index.html"));
  }
  assert.match(teen,/>Muay Thai</);
  assert.match(readFileSync("public/coaches/cards/adult/index.html","utf8"),/\/coaches\/cards\/adult\/q2m-mma\//);
});

test("Youth index follows the revised manifest counts and keeps extensions separate", () => {
  const hub=readFileSync("public/coaches/cards/youth/index.html","utf8");
  assert.match(hub,/14 Shadow · 17 Prospect · 20 Competitor · 26 Contender · 30 Champion/);
  assert.equal((hub.match(/14 Shadow · 14 Prospect · 23 Competitor · 26 Contender · 30 Champion/g)||[]).length,2);
  for (const discipline of disciplines) {
    const page=readFileSync("public/coaches/cards/youth/"+discipline.slug+"/index.html","utf8");
    assert.match(page,/<details class="hero legacy-reference"><summary>Legacy curriculum reference/);
    assert.match(page,/These are not current athlete ranks/);
  }
  const render=readFileSync("public/coaches/cards/youth/road2champion-placement-index.js","utf8");
  assert.match(render,/createElement\("details"\)/);
  assert.match(render,/Coach reference ·/);
  const master=readFileSync("public/coaches/cards/master/index.html","utf8");
  assert.match(master,/Shadow 14 · Prospect 17 · Competitor 20 · Contender 26 · Champion 30/);
  assert.match(master,/<summary>Youth legacy curriculum reference<\/summary>/);
  assert.doesNotMatch(master,/data-journey="q2m"><h3>Champion<\/h3>/);
  assert.match(master,/normalizeMasterDiscipline\(filter\.discipline\) === normalizeMasterDiscipline\(discipline\)/);
  assert.match(master,/filter\.journey === journey/);
  for(const id of ["sessionTitle","sessionStatus","mixList"]) assert.ok(master.includes('id="'+id+'"'));
});
