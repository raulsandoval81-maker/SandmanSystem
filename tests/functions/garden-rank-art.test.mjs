import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gardenArtForRecord, gardenRankArt, gardenTrack, parentGardenArt } from "../../public/assets/js/garden-rank-art.js";
import { resolveParentAthleteContext } from "../../public/assets/js/parent-athlete-context.js";
import { renderAthleteRankPortrait } from "../../public/assets/js/athlete-rank-portrait.js";

const youth = ["Shadow", "Prospect", "Competitor", "Contender", "Champion"];
const teen = ["Apprentice", "Warrior", "Hero", "Veteran", "Legend"];
test("four enrolled routes share higher ranks and resolve twelve transparent assets", () => {
  const sources = new Set();
  for (const [track, names] of [["youth", youth], ["teen", teen]]) {
    for (const [i, rank] of names.entries()) {
      const white = gardenRankArt({ track, rank, discipline: "wrestling" });
      const gray = gardenRankArt({ track, rank, discipline: "muay-thai" });
      assert.ok(i === 0 ? white !== gray : white === gray);
      assert.match(white, new RegExp(`/${track}-${rank.toLowerCase()}${i ? "" : "-white"}\\.png$`));
      assert.match(gray, new RegExp(`/${track}-${rank.toLowerCase()}${i ? "" : "-gray"}\\.png$`));
      for (const src of [white, gray]) {
        const png = readFileSync("public" + src);
        assert.equal(png.subarray(1, 4).toString(), "PNG");
        assert.equal(png.readUInt32BE(16), 342);
        assert.equal(png.readUInt32BE(20), 342);
        assert.equal(png[25], 6); // RGBA
        sources.add(src);
      }
    }
  }
  assert.equal(sources.size, 12);
});
test("sport switch uses existing selected record on both views, never another sport", () => {
  const athlete = { id: "F8_TEST", primaryDiscipline: "wrestling", disciplineIds: ["wrestling", "muay-thai", "boxing"],
    profileType: "youth", tier: "T0", rankName: "Shadow",
    disciplines: { wrestling: { tier: "T0", rankName: "Shadow" }, "muay-thai": { tier: "T2", rankName: "Competitor" } } };
  for (const [discipline, rank, suffix] of [["wrestling", "Shadow", "shadow-white"], ["muay-thai", "Competitor", "competitor"]]) {
    const ctx = resolveParentAthleteContext(athlete, { requestedDiscipline: discipline });
    const p = parentGardenArt(athlete, ctx, rank);
    const a = gardenArtForRecord({ track: gardenTrack(athlete, ctx.combat, ctx.athleteUid), discipline, combat: ctx.combat, displayRank: rank });
    assert.equal(p, `/assets/images/garden-ranks/youth-${suffix}.png`);
    assert.equal(p, a);
  }
  const boxing = resolveParentAthleteContext(athlete, { requestedDiscipline: "boxing" });
  assert.equal(parentGardenArt(athlete, boxing, "Shadow"), "");
  assert.equal(parentGardenArt(athlete, { ...boxing, disciplineIds: [] }, "Shadow"), "");
  const muayThai = resolveParentAthleteContext(athlete, { requestedDiscipline: "muay-thai" });
  assert.equal(parentGardenArt(athlete, muayThai, "Shadow"), "");
});
test("unknown ranks, conflicting tiers, unsupported sports and non-gym tracks stay out", () => {
  const a = { id: "F4_TEST", profileType: "teen" };
  assert.equal(gardenTrack(a, { journey: "Quest to Mastery" }, a.id), "");
  assert.equal(gardenTrack({ ...a, journey: "quest2mastery" }, {}, a.id), "");
  assert.equal(gardenTrack({ ...a, profileType: "adult" }, {}, a.id), "");
  for (const rank of ["Master", "Mastery", "__proto__", "Champion"]) {
    assert.equal(gardenRankArt({ track: "teen", rank, discipline: "wrestling" }), "");
  }
  assert.equal(gardenRankArt({ track: "teen", rank: "Legend", discipline: "mma" }), "");
  assert.equal(gardenRankArt({ track: "teen", rank: "Legend", discipline: "submission-grappling" }), "");
  assert.equal(gardenArtForRecord({ track: "youth", discipline: "boxing", displayRank: "Prospect", combat: { tier: "T1", rankName: "Shadow" } }), "");
  assert.equal(gardenArtForRecord({ track: "teen", discipline: "boxing", displayRank: "Hero", combat: { tier: "T2", rankName: "Champion" } }), "/assets/images/garden-ranks/teen-hero.png");
});
function node() {
  return {
    style: { setProperty() {} }, children: [], ownerDocument: { createElement: node },
    setAttribute() {}, querySelector() { return null; },
    replaceChildren() { this.children = []; }, append(...v) { this.children.push(...v); },
  };
}
test("portrait swaps only the decorative art and leaves Quest unchanged", () => {
  const root = node();
  const profile = {track:"youth", rank:"Prospect", beltClass:"belt-z2h-recruit", shirtColor:"#fff176", stripes:2, discipline:"wrestling"};
  renderAthleteRankPortrait(root, { ...profile, gardenSrc: "/assets/images/garden-ranks/youth-prospect.png" });
  const [art, caption] = root.children;
  assert.match(art.children[0].src, /prospect-yellow-v3\.png$/);
  assert.equal((art.children[1].innerHTML.match(/sm-stripe filled/g) || []).length, 2);
  assert.equal(caption.children[0].src, "/assets/images/garden-ranks/youth-prospect.png");
  renderAthleteRankPortrait(root, { track:"adult", rank:"Master", beltClass:"belt-q2m-master", stripes:2, discipline:"mma" });
  assert.match(root.children[1].children[0].src, /bonsai-portrait\/older-master\.webp$/);
});
