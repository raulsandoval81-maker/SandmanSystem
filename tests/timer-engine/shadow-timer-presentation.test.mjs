import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const base = "public/lab/timer-engine/";
const paths = [
  "data/combat-training-policy.js", "data/combat-discipline-library.js",
  "engine/combat-training-preset-resolver.js", "engine/shadow-sequence-builder.js",
  "engine/shadow-training-engine.js", "ui/athlete/sandman-timer-mobile.js"
];
const script = paths.map(path => readFileSync(base + path, "utf8")
  .replace(/^import\s+\{[\s\S]*?\}\s+from\s+"[^"]+";\s*/gm, "")
  .replace(/^export /gm, "")).join("\n");
const html = readFileSync(base + "ui/athlete/sandman-timer-mobile.html", "utf8");
const css = readFileSync(base + "ui/athlete/sandman-timer-mobile.css", "utf8");

function setup(query = "", voice = false) {
  let now = 0;
  const speech = [];
  function element() {
    return { hidden: false, disabled: false, textContent: "", dataset: {}, buttons: {}, attrs: {},
      addEventListener(name, fn) { this.buttons[name] = fn; }, removeAttribute(name) { delete this.attrs[name]; },
      focus() { this.focused = true; } };
  }
  const ui = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(([_, id]) => [id, element()]));
  const stage = element(), nowLabel = element(), title = element(), nextLabel = element(), body = element();
  const document = {
    body,
    getElementById: key => ui[key],
    querySelector: key => ({".training-header h1":title, ".training-stage":stage, ".shadow-now":nowLabel,
      ".next-action span":nextLabel})[key],
    querySelectorAll: () => [],
    addEventListener() {}
  };
  stage.attrs["aria-live"] = "polite";
  ui.voiceToggle.checked = voice; ui.volume.value = "0.9";
  const context = vm.createContext({ document, URLSearchParams, performance: {now: () => now},
    SpeechSynthesisUtterance: class { constructor(message) { this.text = message; } },
    window: { location: {search: query}, addEventListener() {}, speechSynthesis: {
      speak: cue => speech.push(cue.text), cancel() {}
    } }, setInterval: () => 1, clearInterval() {} });
  vm.runInContext(script, context);
  return { ui, stage, body, title, nextLabel, speech,
    next() { now = vm.runInContext("engine.deadline", context); vm.runInContext("engine.tick(engine.token)", context); },
    state() { return vm.runInContext("engine.state", context); }
  };
}

test("pilot overview uses actual presets with sport-specific round themes", () => {
  const sports = [
    ["wrestling", /Level/], ["boxing", /Straight Shots/], ["muay-thai", /Close Range/], ["mma", /Entry/]
  ];
  const themes = [];
  for (const [sport, expected] of sports) {
    const v = setup("?discipline=" + sport + "&track=f4&tier=t0");
    assert.equal(v.body.dataset.shadowPolish, "true");
    assert.equal(v.stage.attrs["aria-live"], undefined);
    assert.equal(v.ui.briefDuration.textContent, "20:05");
    assert.equal(v.ui.briefRounds.textContent, 10);
    assert.equal(v.ui.briefRecovery.textContent, "01:00");
    assert.match(v.ui.briefFocus.textContent, expected);
    assert.equal(v.stage.hidden, true);
    assert.equal(v.ui.sessionBrief.hidden, false);
    assert.equal(v.nextLabel.textContent, "Up next");
    themes.push(v.ui.briefFocus.textContent);
  }
  assert.equal(new Set(themes).size, 4);
  assert.equal(setup("?discipline=boxing&track=f8&tier=t0").ui.briefDuration.textContent, "15:05");
});

test("mute and voice preview do not start training", () => {
  const muted = setup("?discipline=boxing");
  muted.ui.briefVoice.buttons.click();
  assert.match(muted.ui.briefVoiceStatus.textContent, /^Voice is muted/);
  assert.equal(muted.state(), "idle");
  const heard = setup("?discipline=muay-thai", true);
  heard.ui.briefVoice.buttons.click();
  assert.equal(heard.speech.length, 1);
  assert.equal(heard.state(), "idle");
  assert.equal(heard.ui.briefVoiceStatus.textContent, heard.speech[0]);
});

test("live stage, rest, pause and honest early finish keep original state signals", () => {
  const v = setup("?discipline=wrestling&track=f4&tier=t0");
  v.ui.startBtn.buttons.click();
  assert.equal(v.body.dataset.trainingState, "preparing");
  assert.equal(v.ui.sessionBrief.hidden, true);
  assert.equal(v.stage.hidden, false);
  v.next(); assert.equal(v.state(), "working");
  v.ui.pauseBtn.buttons.click(); assert.equal(v.state(), "paused");
  v.ui.pauseBtn.buttons.click(); assert.equal(v.state(), "working");
  for (let i = 0; v.state() !== "resting" && i < 30; ++i) v.next();
  assert.equal(v.body.dataset.trainingState, "resting");
  assert.match(v.ui.shadowPhaseAnnouncement.textContent, /^REST/);
  v.ui.stopBtn.buttons.click();
  assert.equal(v.ui.shadowFinishTitle.textContent, "Session ended.");
  assert.equal(v.ui.shadowRoundsDone.textContent, "1 / 10 rounds completed");
  v.ui.shadowOverview.buttons.click();
  assert.equal(v.state(), "idle");
  assert.equal(v.ui.startBtn.focused, true);
});

test("finish after all 10 real rounds; other sport UI remains legacy", () => {
  const v = setup("?discipline=muay-thai");
  v.ui.startBtn.buttons.click();
  for (let i = 0; v.state() !== "completed" && i < 300; ++i) v.next();
  assert.equal(v.state(), "completed");
  assert.equal(v.ui.shadowRoundsDone.textContent, "10 / 10 rounds completed");
  const legacy = setup("?discipline=submission-grappling");
  assert.equal(legacy.body.dataset.shadowPolish, undefined);
  assert.equal(legacy.stage.attrs["aria-live"], "polite");
  assert.equal(legacy.ui.startBtn.textContent, "Start");
});

test("MMA retains its own authored rounds and voice when the UI is polished", () => {
  const v = setup("?discipline=mma&track=f4&tier=t1", true);
  assert.equal(v.ui.briefDuration.textContent, "25:05");
  assert.equal(v.title.textContent, "Warrior MMA");
  v.ui.startBtn.buttons.click();
  v.next();
  assert.equal(v.state(), "working");
  assert.ok(v.speech.length > 0);
  for (let i = 0; v.state() !== "completed" && i < 300; ++i) v.next();
  assert.equal(v.state(), "completed");
  assert.equal(v.ui.shadowRoundsDone.textContent, "10 / 10 rounds completed");
});

test("no discipline picker, write path, or replacement rim", () => {
  assert.doesNotMatch(html, /<select/);
  assert.doesNotMatch(script, /\bfetch\(|\b(?:localStorage|sessionStorage|XMLHttpRequest)\b/);
  assert.match(css, /--state-rim:var\(--rim-(?:rest|work)\)/);
});
