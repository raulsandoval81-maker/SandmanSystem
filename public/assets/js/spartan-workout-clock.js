import { mountWorkoutResults, repCount } from "./spartan-workout-results.js?v=coach-pass-1";

export const SPARTAN_CLOCK = `
  <section class="lesson-inset" data-spartan-clock hidden aria-label="Workout clock">
    <h3 data-clock-heading>Workout Setup</h3>
    <p class="spartan-clock-phase" data-clock-state-label>Ready</p>
    <p class="spartan-clock-round" data-clock-round></p>
    <p class="spartan-clock-sr" data-clock-phase role="status"></p>
    <div class="spartan-clock-rim">
    <p data-clock-time role="timer" aria-label="Time remaining"></p>
    </div>
    <p class="spartan-clock-move" data-clock-move></p>
    <p class="spartan-clock-next" data-clock-next></p>
    <div class="spartan-clock-controls">
    <button type="button" class="lesson-action" data-clock-start>Start Workout</button>
    <button type="button" class="lesson-action" data-clock-reset hidden disabled>Stop</button>
    <button type="button" class="lesson-action" data-clock-settings aria-expanded="false" aria-controls="spartan-clock-options">Settings</button>
    <a class="lesson-action spartan-gym-access" data-clock-gym hidden>Gym Access</a>
    <div class="spartan-clock-settings" id="spartan-clock-options" data-clock-options hidden>
    <button type="button" class="lesson-action" data-clock-sound aria-pressed="true">Audio cues on</button>
    <!-- Future music control belongs here, after its playback design is approved. -->
    <button type="button" class="lesson-action" data-clock-exit hidden>Back to lesson</button>
    </div>
    </div>
  </section>`;

export function mountSpartanClock(root, workout, resultOptions = null) {
  const host = root.querySelector("[data-spartan-clock]");
  const rounds = Number(workout.rounds);
  const work = Number(workout.interval?.workSec);
  const rest = Number(workout.interval?.restSec ?? NaN);
  const moves = Array.isArray(workout.sequence) ? workout.sequence.map(String) : [];
  if (!host || !Number.isInteger(rounds) || rounds < 1 || rounds > 100 ||
      !Number.isInteger(work) || work < 1 || work > 3600 ||
      !Number.isInteger(rest) || rest < 0 || rest > 3600 ||
      !moves.length || moves.length > 100 || moves.some(move => !move.trim())) return;

  const totalMoves = rounds * moves.length;
  const cycle = work + rest;
  const duration = (totalMoves * cycle - rest) * 1000;
  const label = host.querySelector("[data-clock-phase]");
  const clock = host.querySelector("[data-clock-time]");
  const heading = host.querySelector("[data-clock-heading]");
  const start = host.querySelector("[data-clock-start]");
  const reset = host.querySelector("[data-clock-reset]");
  let startedAt = null;
  let elapsed = 0;
  let job;
  let complete = false;
  let soundEnabled = true;
  let audio;
  let lastCue = "";
  const stateLabel = host.querySelector("[data-clock-state-label]");
  const roundLabel = host.querySelector("[data-clock-round]");
  const moveLabel = host.querySelector("[data-clock-move]");
  const nextLabel = host.querySelector("[data-clock-next]");
  const sound = host.querySelector("[data-clock-sound]");
  const exit = host.querySelector("[data-clock-exit]");
  const settings = host.querySelector("[data-clock-settings]");
  const options = host.querySelector("[data-clock-options]");
  const anchor = document.createComment("Spartan workout clock");
  host.before(anchor);
  const board = document.createElement("dialog");
  board.className = "spartan-clock-board";
  board.setAttribute("aria-label", "Spartan workout");
  let presented = false;
  let cueNode;
  const results = resultOptions && totalMoves <= 120
    ? mountWorkoutResults(root.querySelector("[data-spartan-results]"), moves, rounds, resultOptions)
    : null;
  let voiceEnabled = false; // actual on-device recognition readiness, not consent
  let voiceWanted = !!(results && resultOptions?.editable);
  const preferenceKey = resultOptions?.preferenceKey ? "sandman-spartan-voice-reps:" + resultOptions.preferenceKey : null;
  if (voiceWanted && preferenceKey) {
    try { voiceWanted = localStorage.getItem(preferenceKey) !== "off"; } catch (_) {}
  }
  let prepareEpoch = 0;
  let voicePrepared = false;
  let recognition = null;
  let voiceEpoch = 0;
  let voiceTimer;
  let cueTimer;
  let cueEpoch = 0;
  let voiceFor = "";
  let pendingRep = null;
  let repPanel, repInput, repListen, repConfirm, repSkip;
  let voiceButton;
  let setupStatus;
  let loggingPreference;
  let micStatus;
  const Speech = window.SpeechRecognition;
  const lang = "en-US";
  let review;
  if (results) {
    review = document.createElement("button");
    review.type = "button";
    review.className = "lesson-action";
    review.textContent = "Review workout";
    review.hidden = true;
    review.addEventListener("click", () => {
      returnToLesson();
      root.querySelector("[data-spartan-post]")?.removeAttribute("hidden");
      results.focus();
    });
    reset.after(review);
  }
  if (results && resultOptions.editable) {
    voiceButton = document.createElement("button");
    voiceButton.type = "button";
    voiceButton.className = "lesson-action";
    loggingPreference = document.createElement("p");
    loggingPreference.className = "spartan-logging-preference";
    setupStatus = document.createElement("p");
    setupStatus.className = "spartan-rep-preference";
    micStatus = document.createElement("p");
    micStatus.setAttribute("role", "status");
    micStatus.className = "spartan-mic-status";
    micStatus.hidden = true;
    repPanel = document.createElement("div");
    repPanel.className = "spartan-rep-panel";
    repPanel.hidden = true;
    repInput = document.createElement("input");
    repInput.type = "text";
    repInput.inputMode = "text";
    repInput.maxLength = 12;
    repInput.placeholder = "Reps";
    repInput.setAttribute("aria-label", "Reps for completed set");
    repListen = document.createElement("button");
    repConfirm = document.createElement("button");
    repSkip = document.createElement("button");
    for (const [button, caption] of [[repListen, "Speak reps"], [repConfirm, "Confirm reps"], [repSkip, "Skip"]]) {
      button.type = "button";
      button.className = "lesson-action";
      button.textContent = caption;
    }
    repPanel.append(repInput, repListen, repConfirm, repSkip);
    repListen.addEventListener("click", () => {
      stopVoice();
      if (pendingRep) {
        if (!voiceEnabled) repInput.focus();
        listenForReps(pendingRep.key, pendingRep.index);
      }
    });
    repConfirm.addEventListener("click", () => {
      const count = repCount(repInput.value);
      if (count === null) { micStatus.textContent = "Enter one number from 0 to 999."; return; }
      if (!pendingRep || !results.log(pendingRep.index, count)) {
        micStatus.textContent = "This set already has a count. You can edit it in the summary, or skip.";
        return;
      }
      finishRep();
    });
    repSkip.addEventListener("click", finishRep);
    options.prepend(loggingPreference, voiceButton);
    host.querySelector(".spartan-clock-controls").before(setupStatus, micStatus, repPanel);
    renderVoicePreference();
    voiceButton.addEventListener("click", () => {
      voiceWanted = !voiceWanted;
      if (preferenceKey) {
        try { localStorage.setItem(preferenceKey, voiceWanted ? "on" : "off"); } catch (_) {}
      }
      ++prepareEpoch;
      voicePrepared = false;
      voiceButton.disabled = false;
      setVoice(false);
      stopVoice();
      micStatus.hidden = !pendingRep;
      if (pendingRep) micStatus.textContent = "Enter your count or skip.";
      renderVoicePreference();
      if (voiceWanted) prepareVoice(true);
    });
  }

  function renderVoicePreference() {
    voiceButton?.setAttribute("aria-pressed", String(voiceWanted));
    if (voiceButton) voiceButton.textContent = voiceWanted ? "Voice reps: On" : "Voice reps: Off";
    if (loggingPreference) loggingPreference.textContent = !voiceWanted
      ? "Rep prompts off. Enter reps manually in the summary."
      : voiceEnabled
        ? "Voice reps on. Confirm each count before continuing. Audio is not saved or sent."
        : "Rep prompts on. Confirm or skip each count; use your keyboard if local speech is unavailable.";
    if (setupStatus) setupStatus.textContent = voiceWanted ? "Rep prompts on · microphone permission may be needed" : "Rep prompts off · manual entry";
  }

  function setVoice(value) {
    voiceEnabled = value;
    if (!value) stopListening();
    renderVoicePreference();
  }

  async function prepareVoice(allowInstall = false) {
    if (!voiceWanted || voicePrepared || !voiceButton) return;
    voicePrepared = true;
    const epoch = ++prepareEpoch;
    if (!Speech || !("processLocally" in Speech.prototype) || typeof Speech.available !== "function") {
      setVoice(false);
      return;
    }
    voiceButton.disabled = true;
    try {
      const request = { langs: [lang], processLocally: true };
      let state = await Speech.available(request);
      // The default checks an installed local recognizer. Download only on an explicit Settings toggle.
      if (allowInstall && voiceWanted && epoch === prepareEpoch && state === "downloadable" &&
          typeof Speech.install === "function" && await Speech.install(request)) {
        state = await Speech.available(request);
      }
      if (epoch !== prepareEpoch || !voiceWanted || !host.isConnected) return;
      setVoice(state === "available" && document.visibilityState !== "hidden");
    } catch (_) {
      if (epoch === prepareEpoch) setVoice(false);
    } finally {
      if (epoch === prepareEpoch) voiceButton.disabled = false;
    }
  }

  function stopListening() {
    ++voiceEpoch;
    clearTimeout(voiceTimer);
    const active = recognition;
    recognition = null;
    try { active?.abort(); } catch (_) {}
  }

  function showRepPanel() {
    if (!pendingRep || !presented) return;
    repPanel.hidden = false;
    micStatus.hidden = false;
    micStatus.textContent = "How many reps? Speak or enter a number, then confirm.";
    start.disabled = true;
    if (review) review.hidden = true;
  }

  function finishRep() {
    const item = pendingRep;
    if (!item) return;
    pendingRep = null;
    stopListening();
    stopVoice();
    repPanel.hidden = true;
    micStatus.hidden = true;
    repInput.value = "";
    if (item.final) {
      if (review) review.hidden = false;
      review?.click();
      return;
    }
    start.disabled = false;
    start.textContent = "Pause Workout";
    startedAt = performance.now();
    tick();
    if (!complete && startedAt !== null) job = setInterval(tick, 100);
  }

  function beginRep(key, index, final) {
    if (!voiceWanted || voiceFor === key || !presented) return false;
    voiceFor = key;
    stopListening();
    stopVoice();
    stopTone();
    // No work or rest time is consumed while confirming the completed set.
    elapsed = final ? duration : (index * cycle + work) * 1000;
    startedAt = null;
    clearInterval(job);
    pendingRep = { key, index, final };
    repInput.value = "";
    showRepPanel();
    label.textContent = final ? "Log your final set" : "Log reps before rest";
    stateLabel.textContent = "Log reps";
    const valid = () => pendingRep?.key === key && presented && document.visibilityState !== "hidden";
    if (soundEnabled && window.speechSynthesis && window.SpeechSynthesisUtterance) {
      speakPaced(final ? ["Workout complete", "How many reps in the last set?"] : ["Rest", "How many reps?"], valid,
        () => listenForReps(key, index));
    } else listenForReps(key, index);
    return true;
  }

  function listenForReps(key, index) {
    if (!pendingRep || pendingRep.key !== key || pendingRep.index !== index || !presented ||
        document.visibilityState === "hidden") return;
    stopListening();
    const epoch = voiceEpoch;
    const valid = () => epoch === voiceEpoch && presented && pendingRep?.key === key &&
      document.visibilityState !== "hidden";
    if (!voiceWanted || !voiceEnabled) {
      micStatus.textContent = "Enter your reps or use your keyboard microphone, then confirm.";
      return;
    }
    micStatus.textContent = "Listening… say one number. Confirm or try again when ready.";
    try {
      const input = new Speech();
      input.processLocally = true;
      if (input.processLocally !== true) throw new Error("Local-only recognition unavailable");
      input.lang = lang;
      input.continuous = false;
      input.interimResults = false;
      recognition = input;
      input.onresult = event => {
        if (!valid() || recognition !== input) return;
        const count = repCount(event.results?.[event.resultIndex || 0]?.[0]?.transcript);
        if (count !== null) repInput.value = String(count);
        micStatus.textContent = count !== null ? "Review the count, then confirm." : "No number recognized. Try again or enter it.";
        stopListening();
      };
      input.onerror = event => {
        if (!valid() || recognition !== input) return;
        if (["not-allowed","service-not-allowed","language-not-supported","audio-capture"].includes(event.error)) {
          setVoice(false);
          micStatus.textContent = "Microphone unavailable. Enter reps or use your keyboard microphone.";
        } else {
          stopListening();
          micStatus.textContent = "Try again or enter your reps.";
        }
      };
      input.onend = () => {
        if (!valid() || recognition !== input) return;
        stopListening();
        micStatus.textContent = "No number heard. Try again or enter it.";
      };
      voiceTimer = setTimeout(() => {
        if (!valid()) return;
        stopListening();
        micStatus.textContent = "Take your time. Tap Speak reps again or enter your number.";
      }, 30000);
      input.start();
    } catch (_) {
      setVoice(false);
      micStatus.textContent = "Use your keyboard microphone or enter reps manually.";
    }
  }

  function wakeAudio() {
    if (!soundEnabled) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (Audio) { audio ||= new Audio(); audio.resume().catch(() => {}); }
    } catch (_) {}
  }

  function stopVoice() {
    ++cueEpoch;
    clearTimeout(cueTimer);
    try { window.speechSynthesis?.cancel(); } catch (_) {}
  }

  // Voice pacing is presentation-only. Cancel stale phrases as phases change.
  // Spoken cues never alter the prescribed interval durations.
  function speakPaced(parts, valid, done = () => {}, lead = 250) {
    const epoch = cueEpoch;
    const active = () => epoch === cueEpoch && valid();
    const say = index => {
      if (!active()) return;
      if (index >= parts.length) { done(); return; }
      try {
        const utterance = new window.SpeechSynthesisUtterance(parts[index]);
        let ended = false;
        const next = () => {
          if (ended || !active()) return;
          ended = true;
          if (index + 1 >= parts.length) done();
          else cueTimer = setTimeout(() => say(index + 1), 500);
        };
        utterance.onend = next;
        utterance.onerror = next;
        window.speechSynthesis.speak(utterance);
      } catch (_) { if (active()) done(); }
    };
    if (lead > 0) cueTimer = setTimeout(() => say(0), lead);
    else say(0);
  }

  function stopTone() {
    try { cueNode?.stop(); } catch (_) {}
    cueNode = null;
  }

  function signal(key, phase, index, restLeft) {
    if (lastCue === key) return;
    stopListening();
    lastCue = key;
    const prompt = voiceWanted && (phase === "complete" || phase === "rest");
    if (prompt && beginRep(key, index, phase === "complete")) return;
    if (micStatus) micStatus.hidden = true;
    if (!soundEnabled) return;
    const parts = phase === "complete" ? ["Workout complete"] :
      phase === "rest" ? ["Rest", nextLabel.textContent] : ["Work", moveLabel.textContent];
    try {
      if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
        stopVoice();
        const active = () => soundEnabled && lastCue === key && host.dataset.phase === phase &&
          (phase === "complete" ? complete : startedAt !== null) && document.visibilityState !== "hidden";
        speakPaced(parts, active, undefined, 500);
      }
    } catch (_) { /* The visual cues always remain available. */ }
    if (!audio || audio.state !== "running") return;
    stopTone();
    try {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      const now = audio.currentTime;
      tone.frequency.value = phase === "rest" ? 440 : phase === "complete" ? 880 : 660;
      gain.gain.setValueAtTime(.12, now);
      gain.gain.exponentialRampToValueAtTime(.001, now + .19);
      tone.connect(gain).connect(audio.destination);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
      tone.start(now);
      tone.stop(now + .2);
      cueNode = tone;
    } catch (_) { /* Timing is independent of sound. */ }
  }

  function presentBoard() {
    if (presented) return;
    document.body.append(board);
    board.append(host);
    try { board.showModal(); }
    catch (_) { board.setAttribute("open", ""); }
    document.body.classList.add("spartan-clock-active");
    presented = true;
    heading.textContent = "Workout Clock";
    host.dataset.view = "workout";
    options.hidden = true;
    settings.setAttribute("aria-expanded", "false");
    exit.hidden = false;
    if (setupStatus) setupStatus.hidden = true;
    start.focus();
  }

  function pause() {
    if (startedAt === null) return;
    elapsed += performance.now() - startedAt;
    startedAt = null;
    clearInterval(job);
    start.textContent = "Resume Workout";
    stopTone();
    stopVoice();
    stopListening();
    tick();
    if (!complete) {
      host.dataset.phase = "paused";
      stateLabel.textContent = "Paused";
      label.textContent = "Paused · " + label.textContent;
    }
  }

  function returnToLesson() {
    if (!presented) return;
    pause();
    stopListening();
    stopVoice();
    anchor.after(host);
    if (board.open && typeof board.close === "function") board.close();
    board.removeAttribute("open");
    board.remove();
    document.body.classList.remove("spartan-clock-active");
    presented = false;
    heading.textContent = elapsed || complete ? "Workout Clock" : "Workout Setup";
    host.dataset.view = elapsed || complete ? "workout" : "setup";
    if (micStatus) micStatus.hidden = true;
    if (repPanel) repPanel.hidden = true;
    if (pendingRep) { start.disabled = false; start.textContent = "Resume Workout"; }
    exit.hidden = true;
    if (setupStatus) setupStatus.hidden = false;
    options.hidden = true;
    settings.setAttribute("aria-expanded", "false");
    start.focus();
  }

  function display(text, remaining, phase, round, move, next, progress) {
    host.dataset.phase = phase;
    host.style.setProperty("--spartan-progress", (Math.max(0, Math.min(1, progress)) * 100) + "%");
    const phaseText = {ready:"Get ready", work:"Work", rest:"Rest", complete:"Complete"}[phase];
    if (stateLabel.textContent !== phaseText) stateLabel.textContent = phaseText;
    const roundText = round ? "Round " + round + " of " + rounds : "";
    if (roundLabel.textContent !== roundText) roundLabel.textContent = roundText;
    if (moveLabel.textContent !== move) moveLabel.textContent = move;
    if (nextLabel.textContent !== next) nextLabel.textContent = next;
    if (label.textContent !== text) label.textContent = text;
    const value = String(Math.floor(remaining / 60)) + ":" + String(remaining % 60).padStart(2, "0");
    if (clock.textContent !== value) clock.textContent = value;
  }

  function tick() {
    if (!host.isConnected) { clearInterval(job); return; }
    if (pendingRep) return;
    const ms = elapsed + (startedAt === null ? 0 : performance.now() - startedAt);
    if (ms >= duration) {
      complete = true;
      startedAt = null;
      clearInterval(job);
      start.textContent = "Workout Complete";
      start.disabled = !!results;
      if (review) review.hidden = false;
      display("Workout complete", 0, "complete", rounds, "Workout complete", "Return to the lesson when ready.", 1);
      signal("complete", "complete", totalMoves - 1, 9);
      if (results && !pendingRep) setTimeout(()=>{if(complete && presented && host.isConnected && !pendingRep){returnToLesson();root.querySelector("[data-spartan-post]")?.removeAttribute("hidden");results.focus();}}, 500);
      return;
    }
    const index = Math.floor(ms / (cycle * 1000));
    const offset = ms - index * cycle * 1000;
    const working = offset < work * 1000;
    const current = working ? index : index + 1;
    const move = moves[current % moves.length];
    const round = 1 + Math.floor(current / moves.length);
    const text = (working ? "Work: " : "Rest · Next: ") + move + " · Round " + round + " of " + rounds;
    const phase = working ? "work" : "rest";
    const following = working && index + 1 < totalMoves ? "Next: " + moves[(index + 1) % moves.length] : "";
    display(text, Math.ceil(((working ? work : cycle) * 1000 - offset) / 1000),
      phase, round, working ? move : "Catch your breath", working ? following : "Next: " + move,
      working ? offset / (work * 1000) : (offset - work * 1000) / (rest * 1000));
    if (startedAt !== null) signal(phase + ":" + index, phase, index, Math.ceil((cycle * 1000 - offset) / 1000));
  }

  function idle() {
    clearInterval(job);
    startedAt = null;
    elapsed = 0;
    complete = false;
    lastCue = "";
    voiceFor = "";
    pendingRep = null;
    if (repPanel) repPanel.hidden = true;
    if (micStatus) micStatus.hidden = true;
    stopListening();
    if (review) review.hidden = true;
    stopTone();
    stopVoice();
    start.textContent = "Start Workout";
    start.disabled = false;
    reset.disabled = true;
    reset.hidden = true;
    heading.textContent = "Workout Setup";
    host.dataset.view = "setup";
    display("Ready: " + moves[0] + " · Round 1 of " + rounds, work, "ready", 1, moves[0], "", 0);
  }

  start.addEventListener("click", () => {
    if (startedAt !== null) { pause(); return; }
    if (pendingRep) { presentBoard(); showRepPanel(); return; }
    if (complete) { if (!results) idle(); else return; }
    presentBoard();
    prepareVoice();
    heading.textContent = "Workout Clock";
    host.dataset.view = "workout";
    wakeAudio();
    startedAt = performance.now();
    reset.disabled = false;
    reset.hidden = false;
    start.textContent = "Pause Workout";
    tick();
    if (!complete && startedAt !== null) job = setInterval(tick, 100);
  });
  reset.addEventListener("click", () => {
    idle();
    returnToLesson();
    results?.focus();
  });
  settings.addEventListener("click", () => {
    options.hidden = !options.hidden;
    settings.setAttribute("aria-expanded", String(!options.hidden));

  });
  exit.addEventListener("click", returnToLesson);
  board.addEventListener("cancel", event => {
    event.preventDefault();
    returnToLesson();
  });
  sound.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    sound.setAttribute("aria-pressed", String(soundEnabled));
    sound.textContent = soundEnabled ? "Audio cues on" : "Audio cues off";
    if (!soundEnabled) {
      stopTone(); stopVoice();
      if (pendingRep && !recognition) listenForReps(pendingRep.key, pendingRep.index);
      return;
    }
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error("Audio unavailable");
      audio ||= new Audio();
      audio.resume().catch(() => {});
    } catch (_) {
      soundEnabled = false;
      sound.setAttribute("aria-pressed", "false");
      sound.textContent = "Audio cues unavailable";
      sound.disabled = true;
    }
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { stopListening(); stopVoice(); } });
  window.addEventListener("pagehide", event => {
    stopListening();
    pause();
    stopTone();
    stopVoice();
    if (!event.persisted && audio) audio.close().catch(() => {});
  });
  idle();
  host.hidden = !!resultOptions?.historical;
  return results;
}

