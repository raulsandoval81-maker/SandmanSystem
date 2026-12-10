import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("Athlete Drawer exposes the guarded Combat IQ route for both journeys", async () => {
  const nav = await read("public/assets/js/athlete-nav.js");
  assert.equal((nav.match(/\["Combat_IQ", "\/athletes\/combat-iq\/"\]/g) || []).length, 2);
  assert.match(nav, /resolveSignedInSelfAthlete/);
  assert.match(nav, /here\.startsWith\("\/athletes\/combat-iq\/"\)/);
  const controller = await read("public/athletes/combat-iq/combat-iq.js");
  assert.ok(controller.indexOf("await resolveSignedInSelfAthlete()") < controller.indexOf("await loadCombatIqCatalog()"));
  assert.match(controller, /Sign in with your Athlete account to play/);
});

test("route carries brand, modes, accessible feedback, responsive and Day/Night tokens", async () => {
  const [html, css, ui] = await Promise.all([
    read("public/athletes/combat-iq/index.html"), read("public/athletes/combat-iq/combat-iq.css"), read("public/assets/css/athlete-ui.css"),
  ]);
  assert.match(html, /COMBAT_IQ/); assert.match(html, /Know Your Sport\./); assert.match(html, /Powered by Sandman™/);
  assert.match(html, /data-mode="learn"/); assert.match(html, /data-mode="classic"/); assert.match(html, /data-mode="qualifying"/);
  assert.match(html, /IQ 3 Test Your Might/);
  assert.match(html, /aria-live="polite"/); assert.match(html, /Time remaining/);
  assert.match(css, /@media\(max-width:700px\)/); assert.match(css, /var\(--athlete-(?:bg|panel|ink|blue|gold)\)/);
  assert.match(ui, /data-athlete-theme="night"/);
});

test("Combat IQ progress is isolated and contains no athlete XP ledger or Firebase write path", async () => {
  const sources = (await Promise.all([
    read("public/athletes/combat-iq/combat-iq.js"), read("public/assets/js/combat-iq/engine.js"), read("public/assets/js/combat-iq/question-bank.js"),
  ])).join("\n");
  assert.doesNotMatch(sources, /firebase|firestore|httpsCallable|setDoc|updateDoc|addDoc|xpAward|xpLedger|activeRank|lifetimeRank/i);
  const html = await read("public/athletes/combat-iq/index.html");
  assert.match(html, /Once you know the rules, be the best at using them\./);
  assert.match(html, /<figcaption>Coach<\/figcaption>/);
  assert.doesNotMatch(html, /separate from Sandman ranks and athlete XP/);
});
