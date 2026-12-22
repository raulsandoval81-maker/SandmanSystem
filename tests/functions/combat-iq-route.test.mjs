import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("Athlete Drawer exposes the guarded Combat IQ route for both journeys", async () => {
  const nav = await read("public/assets/js/athlete-nav.js");
  assert.equal((nav.match(/\["Combat_IQ", "\/athletes\/combat-iq\/"\]/g) || []).length, 2);
  assert.match(nav, /resolveSignedInSelfAthlete/);
  assert.match(nav, /combatIqAgeAccess\(resolved\.athlete\)\.allowed/);
  assert.match(nav, /here\.startsWith\("\/athletes\/combat-iq\/"\)/);
  const controller = await read("public/athletes/combat-iq/combat-iq.js");
  assert.ok(controller.indexOf("await resolveSignedInSelfAthlete()") < controller.indexOf("await loadCombatIqCatalog()"));
  assert.match(controller, /Sign in with your Athlete account to play/);
  assert.ok(controller.indexOf("if (!ageAccess.allowed)") < controller.indexOf("await loadCombatIqCatalog()"));
  assert.match(controller, /Combat IQ opens at age 9/);
});

test("route carries brand, modes, accessible feedback, responsive and Day/Night tokens", async () => {
  const [html, css, ui] = await Promise.all([
    read("public/athletes/combat-iq/index.html"), read("public/athletes/combat-iq/combat-iq.css"), read("public/assets/css/athlete-ui.css"),
  ]);
  assert.match(html, /COMBAT_IQ/); assert.match(html, /Know Your Sport\./); assert.match(html, /Powered by Sandman™/);
  assert.match(html, /data-mode="learn"/); assert.match(html, /data-mode="classic"/); assert.match(html, /data-mode="qualifying"/);
  assert.doesNotMatch(html, /V1 pilot|reserved and unavailable in this staging candidate/);
  assert.match(html, /Learn the rules at your own pace, then see what you know in Classic\./);
  const modePicker = html.match(/<section id="modePicker"[^>]*>[\s\S]*?<\/section>/)?.[0];
  const intro = html.match(/<section id="qualifyingIntro"[^>]*\bhidden\b[^>]*>[\s\S]*?<\/section>/)?.[0];
  assert.ok(modePicker && intro, "Mode picker and hidden qualifying intro exist");
  assert.doesNotMatch(modePicker, /85%/);
  assert.match(intro, /Score 85% or higher to qualify/);
  assert.match(intro, /id="startQualifying"/);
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

test("Combat IQ follows verified Foundry 4 appearance and both Skill Tree themes stay scoped", async () => {
 const [controller,html,css,tree]=await Promise.all([
  read("public/athletes/combat-iq/combat-iq.js"),read("public/athletes/combat-iq/index.html"),
  read("public/athletes/combat-iq/combat-iq.css"),read("public/assets/css/skilltree.css")]);
 assert.match(html,/f4-athlete\.css/);
 assert.match(controller,/athleteExperience\(self\.athlete, athleteId\)/);
 assert.match(controller,/classList\.toggle\("f4-athlete", experience === "full"\)/);
 assert.match(css,/body\.f4-athlete \.combat-iq-hero/);
 assert.match(tree,/body\.f4-athlete \.simplified-tree/);
 for (const sport of ["wrestling","boxing","kickboxing"]) {
   const page=await read("public/athletes/arsenal/combat/p2l/"+sport+"/study/skilltree.html");
   assert.match(page,/f4-athlete\.css/); assert.match(page,/athlete-skilltree-page f4-athlete/);
 }
 const youth=await read("public/athletes/arsenal/combat/z2h/wrestling/study/skilltree.html");
 assert.doesNotMatch(youth,/f4-athlete/);
});
