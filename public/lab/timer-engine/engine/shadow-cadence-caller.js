// Coach review prototype. No rank, XP, eligibility, Firebase or persistence dependencies.
// These are provisional post-utterance gaps, not a prescription for athlete readiness.
export const CADENCE_MODES = Object.freeze([
  Object.freeze({ id: 1, label: "Controlled", gapMs: 1600 }),
  Object.freeze({ id: 2, label: "Training", gapMs: 1000 }),
  Object.freeze({ id: 3, label: "Pressure", gapMs: 500 }),
  Object.freeze({ id: 4, label: "Variable Cadence" })
]);
const SLOW = 1600, FAST = 500;
const PATTERNS = Object.freeze([
  Object.freeze([SLOW, SLOW, FAST, FAST]),
  Object.freeze([SLOW, FAST, FAST, FAST]),
  Object.freeze([SLOW, FAST, FAST, SLOW])
]);
export function cadenceGapMs(mode, roundIndex, cueIndex) {
  if (!Number.isInteger(mode) || mode < 1 || mode > 4 ||
      !Number.isInteger(roundIndex) || roundIndex < 0 ||
      !Number.isInteger(cueIndex) || cueIndex < 0) throw new RangeError("Invalid cadence request");
  if (mode !== 4) return CADENCE_MODES[mode - 1].gapMs;
  const pattern = PATTERNS[roundIndex % PATTERNS.length];
  return pattern[cueIndex % pattern.length];
}

// One cancellable caller per preview. The authored action window stays authoritative.
// A command is never queued while another is speaking, never carried into the next action,
// and never replayed to catch up after a tab is paused or hidden.
export class ShadowCadenceCaller {
  constructor({ speak, cancelSpeech = () => {}, now = () => performance.now(),
    schedule = (fn, ms) => setTimeout(fn, ms), unschedule = id => clearTimeout(id),
    available = () => true } = {}) {
    if (typeof speak !== "function") throw new TypeError("A speech adapter is required");
    Object.assign(this, { speak, cancelSpeech, now, schedule, unschedule, available });
    this.generation = 0;
    this.timer = null;
    this.roundIndex = -1;
    this.cueIndex = 0;
  }
  reset() {
    this.cancel();
    this.roundIndex = -1;
    this.cueIndex = 0;
  }
  cancel() {
    this.generation += 1;
    if (this.timer !== null) this.unschedule(this.timer);
    this.timer = null;
    this.cancelSpeech();
  }
  start({ mode, roundIndex, commands, windowMs, onComplete = () => {} }) {
    cadenceGapMs(mode, roundIndex, 0);
    if (!Array.isArray(commands) || !commands.every(command => typeof command === "string" && command.trim()) ||
        !Number.isFinite(windowMs) || windowMs < 0) throw new RangeError("Invalid cue window");
    this.cancel();
    if (roundIndex !== this.roundIndex) { this.roundIndex = roundIndex; this.cueIndex = 0; }
    const generation = this.generation;
    const deadline = this.now() + windowMs;
    const valid = () => generation === this.generation && this.available() && this.now() < deadline;
    const next = index => {
      if (!valid()) return;
      if (index >= commands.length) { onComplete(); return; }
      const gap = cadenceGapMs(mode, roundIndex, this.cueIndex);
      // Leave at least half a second in the existing action window before beginning speech.
      if (this.now() + gap + 500 >= deadline) { onComplete(); return; }
      this.timer = this.schedule(() => {
        this.timer = null;
        if (!valid() || this.now() + 500 >= deadline) return;
        this.cueIndex += 1;
        let ended = false;
        const done = () => {
          if (ended || !valid()) return;
          ended = true;
          next(index + 1);
        };
        // Also stop ongoing speech at the action boundary, even when the engine is delayed.
        this.timer = this.schedule(() => {
          this.timer = null;
          if (generation === this.generation) this.cancel();
        }, Math.max(0, deadline - this.now()));
        try {
          this.speak(commands[index], () => {
            if (generation !== this.generation || ended) return;
            if (this.timer !== null) this.unschedule(this.timer);
            this.timer = null;
            done();
          });
        } catch (_) { this.cancel(); }
      }, gap);
    };
    next(0);
  }
}
