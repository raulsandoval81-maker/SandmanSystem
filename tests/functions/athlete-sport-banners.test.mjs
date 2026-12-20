import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const moduleSource = readFileSync(new URL("../../public/athletes/profile/sport-banners.js", import.meta.url));
const { renderSportBanners } = await import("data:text/javascript;base64," + moduleSource.toString("base64"));

const pairs = {
  wrestling: ["combat-hero-en-v1.png", "honor-hero-en-v1.png"],
  boxing: ["combat-boxing-en-v1.png", "honor-boxing-en-v1.png"],
  "muay-thai": ["combat-muay-thai-en-v1.png", "honor-muay-thai-en-v1.png"],
  mma: ["combat-mma-en-v1.png", "honor-mma-en-v1.png"],
};

test("validated sport sets both banners and unsupported sport clears both", () => {
  const banners = Object.fromEntries(["combat", "honor"].map((kind) => {
    const img = { removeAttribute(name) { delete this[name]; } };
    return [`[data-progress-banner="${kind}"]`, { hidden: true, querySelector: () => img, img }];
  }));
  const doc = { querySelector: (selector) => banners[selector] };
  for (const sport of ["wrestling", "boxing", "wrestling", "muay-thai", "mma", "judo", "", "constructor"]) {
    renderSportBanners(doc, sport);
    const pair = Object.hasOwn(pairs, sport) ? pairs[sport] : null;
    const nodes = Object.values(banners);
    assert.deepEqual(nodes.map(({ hidden }) => hidden), [!pair, !pair]);
    assert.deepEqual(nodes.map(({ img }) => img.src), pair
      ? pair.map((file) => "/assets/img/pillars/" + file) : [undefined, undefined]);
  }
});

test("every mapped banner is a PNG and each full profile starts with its art hidden", () => {
  for (const pair of Object.values(pairs)) {
    for (const file of pair) {
      const png = readFileSync(new URL("../../public/assets/img/pillars/" + file, import.meta.url));
      assert.equal(png.readUInt32BE(0), 0x89504e47);
    }
  }
  for (const filename of ["athlete-profile.html", "adult-profile.html"]) {
    const html = readFileSync(new URL("../../public/athletes/profile/" + filename, import.meta.url), "utf8");
    for (const kind of ["combat", "honor"]) {
      assert.match(html, new RegExp(`data-progress-banner="${kind}" hidden>\\s*<img\\s+(?!src=)`));
    }
    assert.match(html, /src="\/assets\/img\/pillars\/strength-hero-en-v1.png"/);
  }
});
