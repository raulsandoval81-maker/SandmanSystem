import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Regression: Spartan Training is a presentation replacement, not a new
// data authority, route or destructive migration of Conditioning history.
const read = (p) => readFileSync(p, "utf8");

test("Strength and both legacy athlete routes display Spartan Training", () => {
  for (const path of [
    "public/athletes/arsenal/strength/index.html",
    "public/athletes/lanes/f8-conditioning/index.html",
    "public/athletes/lanes/f4-conditioning/index.html",
  ]) {
    assert.match(read(path), /Spartan Training/, path);
  }
  const menu = read("public/athletes/arsenal/strength/strength.app.js");
  assert.match(menu, /Start with Spartan\./);
  assert.match(menu, /"Continue Spartan" : "Start Spartan"/);
  assert.match(menu, /\/athletes\/lanes\/f4-conditioning\//);
});

test("F4 and F8 retain existing verified curriculum and historical submission contracts", () => {
  for (const track of ["f4", "f8"]) {
    const script = read(`public/athletes/lanes/${track}-conditioning/${track}-conditioning.js`);
    assert.match(script, /const ACTIVE_LANE = "conditioning";/);
    assert.match(script, new RegExp(`/vault/conditioning/${track}/segment1/sessions\\.json`));
    assert.match(script, /conditioning_assignment/);
    assert.match(script, /conditioning_\$\{ACTIVE_TRACK\}/);
    assert.match(script, /Spartan Training · Session/);
  }
});
