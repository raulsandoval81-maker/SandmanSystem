import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { placements, ranks } from "../../functions/lib/modules/youthPreview/placements.js";

test("V3 exact order, source identity, and prerequisites", () => {
  const json = readFileSync("public/assets/data/youth-instruction-v3.json", "utf8");
  assert.equal(createHash("sha256").update(json).digest("hex"), "7aebd874ed21bca1af75b3aa018268319b303b5b8fd346701a93f3c91e73c146");
  const order = JSON.parse(json);
  const originals = new Map(placements.map(row => [row.id, row]));
  const urls = new Set();
  for (const [sport, groups] of Object.entries(order)) {
    assert.deepEqual(Object.keys(groups), ranks);
    assert.deepEqual(Object.values(groups).map(ids => ids.length), [17,20,23,25,29,7]);
    const seen = new Set();
    let moved = 0;
    for (const [rank, ids] of Object.entries(groups)) for (const id of ids) {
      const row = originals.get(id);
      assert.equal(row.discipline, sport);
      assert.ok(row.prerequisites.every(ref => seen.has(ref)), id);
      assert.ok(!urls.has(row.url));
      urls.add(row.url);
      seen.add(id);
      const html = readFileSync("public" + row.url, "utf8");
      assert.ok(html.includes('data-id="' + id + '"'));
      const sections = Array.from(html.matchAll(/<h3>(.*?)<\/h3>/g), m => m[1]);
      assert.deepEqual(sections, ["Structure (A/B/C)", "Coaching Cues",
        ...id === "youth-t1-stance-motion-control" ? ["Goal"] : ["Common Mistakes","Drill Ideas","Progression"]]);
      if (rank !== row.rank) moved++;
    }
    assert.equal(moved, 21);
  }
  assert.equal(urls.size, 363);
});
