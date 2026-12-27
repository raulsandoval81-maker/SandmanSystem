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
  let voiceRetry;
  let promptWatchdog;
  let cueTimer;
  let cueEpoch = 0;
  let voiceFor = "";
  let repLoggedKey = "";
  let halfwayFor = "";
  let countdownFor = "";
  let countdownSecond = null;
  let voiceButton;
  let setupStatus;
  let loggingPreference;
  let micStatus;
  let lastRepStatus;
  let pendingAck = null;
  let voiceCheck = "unchecked";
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
    lastRepStatus = document.createElement("p");
    lastRepStatus.className = "spartan-mic-status spartan-last-rep";
    lastRepStatus.hidden = true;
    options.prepend(loggingPreference, voiceButton);
    host.querySelector(".spartan-clock-controls").before(setupStatus, micStatus, lastRepStatus);
    renderVoicePreference();
    voiceButton.addEventListener("click", () => {
      voiceWanted = !voiceWanted;
      if (preferenceKey) {
        try { localStorage.setItem(preferenceKey, voiceWanted ? "on" : "off"); } catch (_) {}
      }
      ++prepareEpoch;
      voicePrepared = false;
      voiceCheck = "unchecked";
      pendingAck = null;
      voiceButton.disabled = false;
      setVoice(false);
      stopVoice();
      micStatus.hidden = true;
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
        ? "Voice reps on. Say one number anytime during the rest break. Audio is not saved or sent."
        : "Rep prompts on. Local voice capture requires browser microphone permission and support; otherwise enter reps in the summary.";
    if (setupStatus) setupStatus.textContent = !voiceWanted ? "Voice reps off · manual entry" :
      voiceEnabled ? "On-device voice available · microphone permission may be needed" :
      voiceCheck === "checking" ? "Checking on-device voice…" :
      voiceCheck === "unavailable" ? "Microphone recognition unavailable · enter reps manually" :
      "Rep prompts on · checking microphone at Start";
  }

  function setVoice(value) {
    voiceEnabled = value;
    voiceCheck = value ? "available" : "unavailable";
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
    voiceCheck = "checking";
    renderVoicePreference();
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
    clearTimeout(voiceRetry);
    clearTimeout(promptWatchdog);
    const active = recognition;
    recognition = null;
    try { active?.abort(); } catch (_) {}
  }

  function listenForReps(key, index, restLeft, final = false) {
    if (!voiceWanted || voiceFor === key || restLeft <= 0 || document.visibilityState === "hidden") return;
    voiceFor = key;
    stopListening();
    const epoch = voiceEpoch;
    // Include the entire available rest interval, rather than an 8.5s cap.
    // Work/rest timing remains authoritative; the next work cue cancels capture.
    const deadline = performance.now() + Math.max(0, restLeft * 1000);
    const valid = () => epoch === voiceEpoch && presented &&
      (final ? complete && host.dataset.phase === "complete" : startedAt !== null && host.dataset.phase === "rest") &&
      lastCue === key && performance.now() < deadline &&
      document.visibilityState !== "hidden";
    micStatus.textContent = voiceEnabled ? "How many reps? Say one number during the break." : "How many reps? Enter the count in the summary.";
    const finish = () => {
      stopListening();
      micStatus.textContent = "Add any missing reps in the summary.";
    };
    let attempted = false;
    const listen = () => {
      if (!valid()) return;
      if (!voiceEnabled || !voiceWanted) { micStatus.textContent = "Enter your reps in the summary."; return; }
      try {
        const input = new Speech();
        input.processLocally = true;
        if (input.processLocally !== true) throw new Error("Local-only recognition unavailable");
        input.lang = lang;
        // Single-shot recognition finalizes one spoken number promptly, as in
        // the previously working release. Silence reopens it within this rest.
        input.continuous = false;
        input.interimResults = false;
        recognition = input;
        if (!attempted) {
          micStatus.textContent = "Opening microphone…";
          attempted = true;
        }
        const listening = () => {
          const message = final ? "Listening for your last set…" : "Listening until the break ends…";
          if (valid() && recognition === input && micStatus.textContent !== message) micStatus.textContent = message;
        };
        input.onstart = listening;
        input.onaudiostart = listening;
        const retry = () => {
          if (!valid() || recognition !== input) return;
          recognition = null;
          if (deadline - performance.now() > 300) {
            // Keep the existing listening status steady between short attempts.
            voiceRetry = setTimeout(listen, 250);
          }
        };
        input.onresult = event => {
          if (!valid() || recognition !== input) return;
          for (let i = event.resultIndex ?? 0; i < (event.results?.length ?? 0); i++) {
            if (event.results[i].isFinal === false) continue;
            const count = repCount(event.results[i]?.[0]?.transcript);
            if (count === null) continue;
            const saved = results.log(index, count);
            micStatus.textContent = saved ? count + " reps logged." : "Review your reps after the workout.";
            stopListening();
            if (saved) {
              repLoggedKey = key;
              lastRepStatus.textContent = moves[index % moves.length] + " · " + count + " reps logged ✓";
              lastRepStatus.hidden = false;
              if (soundEnabled && window.speechSynthesis && window.SpeechSynthesisUtterance) {
                const ack = { text: count + " logged" };
                pendingAck = ack;
                try {
                  const utterance = new window.SpeechSynthesisUtterance(ack.text);
                  utterance.onend = () => { if (pendingAck === ack) pendingAck = null; };
                  window.speechSynthesis.speak(utterance);
                } catch (_) { /* The confirmation remains visible. */ }
              }
            }
            return;
          }
          micStatus.textContent = "Say one number. Still listening…";
        };
        input.onerror = event => {
          if (!valid() || recognition !== input) return;
          if (["not-allowed","service-not-allowed","language-not-supported","audio-capture"].includes(event.error)) {
            setVoice(false);
            micStatus.textContent = "Microphone unavailable. Add your reps in the summary.";
          } else if (event.error === "no-speech") {
            // Some engines end immediately after no-speech, others do not.
            retry();
            try { input.abort(); } catch (_) {}
          } else {
            stopListening();
            micStatus.textContent = "No count heard. Add it in the summary.";
          }
        };
        input.onend = retry;
        input.start();
      } catch (_) {
        setVoice(false);
        micStatus.textContent = "On-device voice couldn’t start. Add your reps in the summary.";
      }
    };
    voiceTimer = setTimeout(() => {
      if (epoch === voiceEpoch) finish();
    }, Math.max(0, deadline - performance.now()));
    let promptFinished = false;
    const beginListening = (cancelPrompt = false) => {
      if (promptFinished || !valid()) return;
      promptFinished = true;
      clearTimeout(promptWatchdog);
      if (cancelPrompt) stopVoice();
      listen();
    };
    if (soundEnabled && window.speechSynthesis && window.SpeechSynthesisUtterance) {
      // Broken synthesis callbacks must not consume the entire rest.
      promptWatchdog = setTimeout(() => beginListening(true), Math.min(1800, restLeft * 1000 * .5));
      try {
        speakPaced(final ? ["Workout complete. Reps?"] : ["Rest. Reps?"], valid, () => beginListening(), 0);
        return;
      } catch (_) {}
    }
    beginListening();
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
  // The interval clock never waits for speech or recognition.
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
    const prompt = voiceWanted && (phase === "complete" || phase === "rest" && restLeft > 0);
    if (micStatus) micStatus.hidden = !prompt;
    if (prompt) {
      pendingAck = null;
      stopTone(); stopVoice(); listenForReps(key, index, restLeft, phase === "complete");
    }
    if (!soundEnabled || prompt) return;
    const ack = phase === "work" ? pendingAck : null;
    const parts = phase === "complete" ? ["Workout complete"] :
      phase === "rest" ? ["Rest", nextLabel.textContent] : ["Work", moveLabel.textContent];
    if (ack) parts.push(ack.text); // Replay an interrupted confirmation after the next work cue.
    try {
      if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
        stopVoice();
        const active = () => soundEnabled && lastCue === key && host.dataset.phase === phase &&
          (phase === "complete" ? complete : startedAt !== null) && document.visibilityState !== "hidden";
        speakPaced(parts, active, () => { if (ack && pendingAck === ack) pendingAck = null; }, 500);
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

  // Timing cues observe the same monotonic clock. They never change work/rest
  // length, and spoken countdown numbers may not be captured as athlete reps.
  function timingCues(key, phase, offset) {
    if (!presented || startedAt === null || document.visibilityState === "hidden") return;
    const canSpeak = soundEnabled && !!window.speechSynthesis && !!window.SpeechSynthesisUtterance;
    const active = () => soundEnabled && lastCue === key && host.dataset.phase === phase &&
      startedAt !== null && document.visibilityState !== "hidden";
    if (phase === "work") {
      if (offset < work * 500 || halfwayFor === key || work * 1000 - offset <= 1000) return;
      // Preserve an interrupted rep acknowledgement being replayed after Work.
      if (pendingAck) return;
      halfwayFor = key;
      if (canSpeak) {
        stopVoice();
        speakPaced(["Halfway"], active, undefined, 0);
      }
      return;
    }
    if (phase !== "rest") return;
    if (countdownFor !== key) { countdownFor = key; countdownSecond = null; }
    const remaining = Math.ceil((cycle * 1000 - offset) / 1000);
    if (remaining < 1 || remaining > 5 || countdownSecond === remaining) return;
    countdownSecond = remaining;
    // While voice reps may still capture an unresolved set, the numeric
    // clock is the countdown. An explicitly unavailable mic is safe to coach.
    // A just-recorded count also gets priority over a concurrent timing cue.
    if (!canSpeak || pendingAck || recognition || (voiceWanted && voiceCheck !== "unavailable" && repLoggedKey !== key)) return;
    stopVoice();
    speakPaced([String(remaining)], active, undefined, 0);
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
    if (lastRepStatus) lastRepStatus.hidden = !lastRepStatus.textContent;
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
    if (lastRepStatus) lastRepStatus.hidden = true;
    pendingAck = null;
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
    const ms = elapsed + (startedAt === null ? 0 : performance.now() - startedAt);
    if (ms >= duration) {
      complete = true;
      startedAt = null;
      clearInterval(job);
      start.textContent = "Workout Complete";
      start.disabled = !!results;
      if (review) review.hidden = false;
      display("Workout complete", 0, "complete", rounds, "Workout complete", "Return to the lesson when ready.", 1);
      signal("complete", "complete", totalMoves - 1, 30);
      if (results) setTimeout(()=>{if(complete && presented && host.isConnected){returnToLesson();root.querySelector("[data-spartan-post]")?.removeAttribute("hidden");results.focus();}}, voiceEnabled ? 30500 : voiceWanted ? 3500 : 500);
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
    if (startedAt !== null) {
      const key = phase + ":" + index;
      signal(key, phase, index, (cycle * 1000 - offset) / 1000);
      timingCues(key, phase, offset);
    }
  }

  function idle() {
    clearInterval(job);
    startedAt = null;
    elapsed = 0;
    complete = false;
    lastCue = "";
    voiceFor = "";
    repLoggedKey = "";
    halfwayFor = "";
    countdownFor = "";
    countdownSecond = null;
    pendingAck = null;
    if (lastRepStatus) { lastRepStatus.hidden = true; lastRepStatus.textContent = ""; }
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
    if (!complete) job = setInterval(tick, 100);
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
    if (!soundEnabled) { pendingAck = null; stopTone(); stopVoice(); return; }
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
  if (!host.hidden) prepareVoice(); // Availability check only; no audio capture or install.
  return results;
}

