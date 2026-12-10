import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("Athlete Drawer exposes the guarded COMBAT_IQ route for both journeys", async () => {
  const nav = await read("public/assets/js/athlete-nav.js");
  assert.equal((nav.match(/\["COMBAT_IQ", "\/athletes\/combat-iq\/"\]/g) || []).length, 2);
  assert.match(nav, /resolveSignedInSelfAthlete/);
  assert.match(nav, /here\.startsWith\("\/athletes\/combat-iq\/"\)/);
});

test("route carries brand, modes, accessible feedback, responsive and Day/Night tokens", async () => {
  const [html, css, ui] = await Promise.all([
    read("public/athletes/combat-iq/index.html"), read("public/athletes/combat-iq/combat-iq.css"), read("public/assets/css/athlete-ui.css"),
  ]);
  assert.match(html, /COMBAT_IQ/); assert.match(html, /Know Your Sport\./); assert.match(html, /Powered by Sandman™/);
  assert.match(html, /data-mode="learn"/); assert.match(html, /data-mode="corner-challenge"/);
  assert.match(html, /aria-live="polite"/); assert.match(html, /Time remaining/);
  assert.match(css, /@media\(max-width:700px\)/); assert.match(css, /var\(--athlete-(?:bg|panel|ink|blue|gold)\)/);
  assert.match(ui, /data-athlete-theme="night"/);
});

test("V1 is session-only and contains no athlete XP ledger or Firebase write path", async () => {
  const sources = (await Promise.all([
    read("public/athletes/combat-iq/combat-iq.js"), read("public/assets/js/combat-iq/engine.js"), read("public/assets/js/combat-iq/question-bank.js"),
  ])).join("\n");
  assert.doesNotMatch(sources, /firebase|firestore|httpsCallable|setDoc|updateDoc|addDoc|xpAward|xpLedger|activeRank|lifetimeRank/i);
  assert.match(await read("public/athletes/combat-iq/index.html"), /session-only/);
});
