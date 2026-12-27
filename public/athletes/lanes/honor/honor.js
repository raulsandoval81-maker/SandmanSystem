import { spartanAction } from "/assets/js/spartan-session-client.js";
// /public/athletes/lanes/honor/honor.js

import {
  db,
  doc,
  getDoc,
} from "/assets/js/firebase-init.js";

import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { getActiveVaultSession } from "/vault/vault.js";
import { resolveF8RemoteAccess } from "/assets/js/f8-strength-honor-access.js";
import {
  honorContextTitle,
} from "/assets/js/athlete-lane-context.js";
import {
  formatLaneReleaseAt,
  resolveLaneRelease,
} from "/assets/js/lane-release-schedule.js";

const ACTIVE_LANE = "honor";

const container = document.getElementById("honor-session-container");
function esc(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isFoundry8(id = "") {
  return /^F8[_-]/i.test(id);
}

function parseScripture(s) {
  if (!s) return { text: "", ref: "" };

  if (typeof s === "object") {
    return {
      text: s.text || "",
      ref: s.ref || "",
    };
  }

  const parts = String(s).split("—");
  return {
    text: parts[0]?.trim() || "",
    ref: parts[1]?.trim() || "",
  };
}

function getSessionNumber(session) {
  return Number(session?.sessionN ?? session?.n ?? 1);
}

function getSessionList(active) {
  if (Array.isArray(active?.sessions) && active.sessions.length) return active.sessions;
  if (Array.isArray(active?.segment?.sessions) && active.segment.sessions.length) return active.segment.sessions;
  if (Array.isArray(active?.data?.sessions) && active.data.sessions.length) return active.data.sessions;
  return [];
}
// Explicit, local-only browser speech when supported. On iPhone and other
// unsupported browsers, the editable response supports the OS keyboard mic.
// Spoken text is never a submission; the athlete reviews it before Submit.
function mountHonorDictation(root) {
  const fields = Array.from(root.querySelectorAll(".honor-answer, #honor-response")).filter(field => !field.disabled);
  const buttons = [];
  let active = null;
  let epoch = 0;
  let timer;
  let locked = false;
  const Speech = window.SpeechRecognition;
  const request = { langs: ["en-US"], processLocally: true };
  const keyboard = "Tap your keyboard’s microphone to dictate, then review your response.";
  function stop(message = "Review your response before submitting.") {
    ++epoch;
    clearTimeout(timer);
    if (!active) return;
    const previous = active;
    active = null;
    try { previous.recognition?.abort(); } catch (_) {}
    previous.button.textContent = "Speak response";
    previous.status.textContent = message;
  }
  for (const field of fields) {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;flex-wrap:wrap;gap:.45rem;margin:.4rem 0;";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lesson-action";
    button.style.minHeight = "44px";
    button.textContent = "Speak response";
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    status.style.fontSize = ".85rem";
    row.append(button, status);
    field.after(row);
    buttons.push(button);
    button.addEventListener("click", async () => {
      if (locked || field.disabled) return;
      if (active?.field === field) {
        const current = active;
        if (!current.recognition || current.stopping) { stop(); field.focus(); return; }
        current.stopping = true;
        current.status.textContent = "Finishing dictation…";
        clearTimeout(timer);
        timer = setTimeout(() => { if (active === current) stop(); }, 5000);
        try { current.recognition.stop(); } catch (_) { stop(); }
        return;
      }
      stop();
      // Focusing directly from the tap opens the native keyboard on mobile.
      field.focus();
      if (!Speech || !("processLocally" in Speech.prototype) || typeof Speech.available !== "function") {
        status.textContent = keyboard;
        return;
      }
      const token = ++epoch;
      const state = { field, button, status, recognition: null };
      active = state;
      button.textContent = "Stop dictation";
      status.textContent = "Checking on-device microphone…";
      const valid = () => token === epoch && active === state && !locked && !field.disabled &&
        field.isConnected && document.visibilityState !== "hidden";
      timer = setTimeout(() => { if (valid()) stop(keyboard); }, 10000);
      try {
        const availability = await Speech.available(request);
        if (!valid()) return;
        clearTimeout(timer);
        if (availability !== "available") { stop(keyboard); return; }
        const input = new Speech();
        input.processLocally = true;
        if (input.processLocally !== true) { stop(keyboard); return; }
        input.lang = "en-US";
        input.continuous = true;
        input.interimResults = false;
        state.recognition = input;
        input.onresult = event => {
          if (!valid()) return;
          const chunks = [];
          for (let i = event.resultIndex ?? 0; i < event.results.length; i++) {
            if (event.results[i].isFinal) chunks.push(event.results[i][0].transcript.trim());
          }
          const spoken = chunks.filter(Boolean).join(" ");
          if (spoken) {
            field.value += (field.value && !/\s$/.test(field.value) ? " " : "") + spoken;
            field.dispatchEvent(new Event("input", { bubbles: true }));
            status.textContent = "Listening… stop when finished.";
          }
        };
        input.onerror = () => { if (valid()) stop(keyboard); };
        input.onend = () => { if (valid()) stop(); };
        timer = setTimeout(() => { if (valid()) stop("Review your text, or tap Speak response to continue."); }, 120000);
        input.start();
        status.textContent = "Listening… stop when finished.";
      } catch (_) {
        if (valid()) stop(keyboard);
      }
    });
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") stop(); });
  window.addEventListener("pagehide", () => stop());
  return {
    isActive: () => !!active,
    lock(value) { locked = value; if (value) stop(); buttons.forEach(button => { button.disabled = value; }); },
  };
}

async function loadHonorSession() {
  if (!container) return;
  try {
    // Direct Arsenal links have no ID. Resolve the signed-in athlete before using lane records.
    const { athleteId, athlete } = await resolveSignedInSelfAthlete();
    if (!athleteId || !athlete) {
      container.textContent = "Verified Athlete sign-in is required.";
      return;
    }
    const backLink = document.querySelector("a.btn-back");
    if (backLink) backLink.href = `/athletes/hub/index.html?id=${encodeURIComponent(athleteId)}`;
    const stripe = Number(athlete.stripeCount ?? athlete.stripesEarned ?? 0);

    const tierRaw =
  athlete.tier ??
  athlete.tierCode ??
  athlete.currentTier ??
  "T0";

const tierMatch = String(tierRaw).match(/T(\d+)/i);
const tierNum = tierMatch ? Number(tierMatch[1]) : 0;


const honorUnlocked = isFoundry8(athleteId)
  ? resolveF8RemoteAccess(athlete).honor
  : athlete?.unlocks?.honor === true;

if (isFoundry8(athleteId)) {

  if (!honorUnlocked) {
    container.innerHTML = `
      <div class="lane-card">
        Remote Honor is not available yet. Check your Arsenal eligibility.
      </div>
    `;
    return;
  }

} else {

  if (!honorUnlocked && stripe < 2) {
    container.innerHTML = `
      <div class="lane-card">
        Earn Stripe 2 to unlock Honor.
      </div>
    `;
    return;
  }

}

const active = await getActiveVaultSession(ACTIVE_LANE);
console.log("HONOR ACTIVE", active);

const meta = active?.meta || {};
const segmentId = meta.segmentId || "segment1";

// Always load the FULL segment session list for athlete progression
const full = await fetch(`/vault/honor/${segmentId}/sessions.json`, {
  cache: "no-store"
}).then((r) => r.json());

let allSessions = Array.isArray(full)
  ? full
  : (Array.isArray(full?.sessions) ? full.sessions : []);

if (!allSessions.length) {
  const fallback = await fetch("/assets/data/honor/segment.json").then((r) => r.json());
  allSessions = fallback.sessions || [];
  console.log("HONOR FALLBACK SESSIONS LOADED", allSessions.length, allSessions);
}

if (!allSessions.length) {
  container.innerHTML = `No session found.`;
  return;
}

const subSnap = await getDoc(doc(db, "laneSubmissions", athleteId));
const submissions = subSnap.exists() ? subSnap.data() || {} : {};

const calendar = await spartanAction("delivery-calendar", {athleteId});
let release = resolveLaneRelease({
  lane: ACTIVE_LANE,
  segmentId,
  sessions: allSessions,
  submissions, calendar,
});

const candidate = allSessions.find(session => getSessionNumber(session) === release.expectedSessionN);
let openedKey = null;
let submissionRevision = 0;
if (candidate) {
  const key = candidate.id || `${ACTIVE_LANE}_${segmentId}_session${getSessionNumber(candidate)}`;
  const opened = await spartanAction("honor-open", { athleteId, key });
  if (opened.state === "existing") {
    const activeSession = allSessions.find(session =>
      session.id === opened.key ||
      `${ACTIVE_LANE}_${segmentId}_session${getSessionNumber(session)}` === opened.key);
    if (!activeSession) throw new Error("An open Honor session requires its original Vault segment.");
    openedKey = opened.key;
    submissionRevision = opened.revision;
    release = { ...release, state: "active", activeSession, activeSessionN: getSessionNumber(activeSession) };
  } else if (opened.state === "scheduled") {
    release = { ...release, state: "waiting", nextReleaseAt: opened.opensAt };
  } else if (opened.state === "paused") {
    release = { ...release, state: "paused" };
  } else {
    container.textContent = "No Honor session is ready. Check with Coach if you expected a workout.";
    return;
  }
}
if (release.state === "paused") {
  container.textContent = "Future Honor sessions are paused by Coach.";
  return;
}

if (release.state === "waiting") {
  container.innerHTML = `
    <div class="lane-card">
      <strong>Next Honor session is scheduled.</strong>
      <div style="margin-top:.45rem;opacity:.8;">
        Session ${esc(release.expectedSessionN)} releases ${esc(formatLaneReleaseAt(release.nextReleaseAt))}.
      </div>
    </div>
  `;
  return;
}

if (release.state === "completion-time-missing") {
  container.innerHTML = `
    <div class="lane-card">
      Honor Session ${esc(release.expectedSessionN)} is waiting because the previous completion has no authoritative review timestamp.
    </div>
  `;
  return;
}

if (release.state === "content-missing") {
  container.innerHTML = `Honor ${esc(segmentId)} session ${esc(release.expectedSessionN)} is not available in the Vault. This segment is not complete.`;
  return;
}

    const session = release.activeSession;
    const sessionN = release.activeSessionN;
    const SESSION_KEY = openedKey || session.id || `${ACTIVE_LANE}_${segmentId}_session${sessionN}`;

    const contextualTitle = honorContextTitle(meta.category, sessionN);
    const pageHeading = document.querySelector(".athlete-lane-page .hero h1");
    if (pageHeading) pageHeading.textContent = contextualTitle;
    const characterLevel = /^segment([1-6])$/.exec(segmentId)?.[1];
    const eyebrow = document.querySelector(".athlete-lane-page .hero .lane-eyebrow");
    if (eyebrow && characterLevel) eyebrow.textContent = `Honor Pillar · Character ${characterLevel}`;
    document.title = `${contextualTitle} | Sandman System`;

    const existing = submissions?.[SESSION_KEY] || null;
    const existingBody = (existing?.body || "").trim();
    const statusValue = String(existing?.status || "").trim().toLowerCase();

    const isRevision = statusValue === "needs_revision";
    const isPending = statusValue === "pending";
    const isApproved = statusValue === "approved" || statusValue === "closed";
    const isEditable = !existing || isRevision;

    const scripture = parseScripture(session.scripture);

container.innerHTML = `
  <div class="lane-card">

    <div style="font-weight:900;font-size:1.1rem;">
      ${esc(session.title || `Session ${sessionN}`)}
    </div>

    <div style="opacity:.7;font-size:.9rem;margin-bottom:10px;">
      ${esc(meta.segmentTitle || segmentId)} · Session ${sessionN}
    </div>

    <div class="session-block">
      ${
        session.focusArea
          ? `<div class="section-block">
               <div style="font-weight:800;">Focus Area</div>
               <div>${esc(session.focusArea)}</div>

               ${
                 String(sessionN) === "1"
                   ? `<div class="lesson-inset">
                        <div style="font-weight:800;margin-bottom:.55rem;">Rate Yourself (1–10)</div>
                        <div class="lesson-rating-grid">
                          <label style="display:flex;flex-direction:column;gap:.35rem;font-weight:700;">
                            <span>Focus</span>
                            <input
                              type="number"
                              class="fear-rate"
                              data-rate="focus"
                              min="1"
                              max="10"
                              style="height:42px;padding:0 .75rem;border-radius:8px;border:1px solid #27304a;background:#111827;color:#e8eef7;"
                              ${!isEditable ? "disabled" : ""}
                            />
                          </label>

                          <label style="display:flex;flex-direction:column;gap:.35rem;font-weight:700;">
                            <span>Effort</span>
                            <input
                              type="number"
                              class="fear-rate"
                              data-rate="effort"
                              min="1"
                              max="10"
                              style="height:42px;padding:0 .75rem;border-radius:8px;border:1px solid #27304a;background:#111827;color:#e8eef7;"
                              ${!isEditable ? "disabled" : ""}
                            />
                          </label>

                          <label style="display:flex;flex-direction:column;gap:.35rem;font-weight:700;">
                            <span>Attitude</span>
                            <input
                              type="number"
                              class="fear-rate"
                              data-rate="attitude"
                              min="1"
                              max="10"
                              style="height:42px;padding:0 .75rem;border-radius:8px;border:1px solid #27304a;background:#111827;color:#e8eef7;"
                              ${!isEditable ? "disabled" : ""}
                            />
                          </label>

                          <label style="display:flex;flex-direction:column;gap:.35rem;font-weight:700;">
                            <span>Respect</span>
                            <input
                              type="number"
                              class="fear-rate"
                              data-rate="respect"
                              min="1"
                              max="10"
                              style="height:42px;padding:0 .75rem;border-radius:8px;border:1px solid #27304a;background:#111827;color:#e8eef7;"
                              ${!isEditable ? "disabled" : ""}
                            />
                          </label>
                        </div>
                      </div>`
                   : ""
               }
             </div>`
          : ""
      }

      ${
        session.principle
          ? `<div class="section-block" style="margin-top:.8rem;">
               <div style="font-weight:800;">Principle</div>
               <div style="white-space:pre-line;">${esc(session.principle)}</div>
             </div>`
          : ""
      }
    </div>

    ${
      session.houseStandard
        ? `<div class="session-block standard-block">
             <div style="font-weight:800;">House Standard</div>
             <div style="white-space:pre-line;">${esc(
               String(session.houseStandard)
                 .replace(/Say it out loud\.?\s*Twice\.?/gi, "(Say it out loud. Twice.)")
             )}</div>
           </div>`
        : ""
    }
    <div class="session-block">
      ${
        session.prompt
          ? `<div class="section-block">
               <div style="font-weight:800;">Prompt</div>
               <div style="white-space:pre-line;">${esc(session.prompt)}</div>
             </div>`
          : ""
      }


      ${
        Array.isArray(session.questions) && session.questions.length
          ? `
            <div class="section-block" style="margin-top:1rem;">
              <div style="font-weight:800;margin-bottom:.5rem;">Respond</div>
              <div style="display:grid;gap:.85rem;">
                ${session.questions.map((q, i) => `
                  <div class="lesson-inset">
                    <div style="font-weight:700;margin-bottom:.4rem;">${i + 1}. ${esc(q)}</div>
                    <textarea
                      class="honor-answer"
                      data-q="${i + 1}"
                      placeholder="Your response..."
                      style="width:100%;min-height:90px;padding:.65rem;border-radius:8px;border:1px solid #27304a;background:#111827;color:#e8eef7;"
                      ${!isEditable ? "disabled" : ""}
                    ></textarea>
                  </div>
                `).join("")}
              </div>

              ${
                isRevision && existing?.coachNote
                  ? `<div class="lesson-feedback">
                       <b>Coach Feedback:</b><br/>
                       ${esc(existing.coachNote)}
                     </div>`
                  : ""
              }

              <button
                id="honor-submit"
                class="lesson-action"
                ${!isEditable ? "disabled" : ""}
              >
                ${
                  isRevision
                    ? "Resubmit"
                    : isPending
                    ? "Submitted"
                    : isApproved
                    ? "Approved"
                    : "Submit"
                }
              </button>

              <div id="honor-status" style="margin-top:.5rem;font-size:.9rem;opacity:.7;">
                ${
                  isRevision
                    ? "Revision requested. Update and resubmit."
                    : isPending
                    ? "Submitted. Awaiting coach review."
                    : isApproved
                    ? Number(existing?.awardedXp) > 0 ? "XP earned." : "Approved."
                    : ""
                }
              </div>
            </div>
          `
          : `
            <div class="section-block" style="margin-top:1rem;">
              <textarea
                id="honor-response"
                placeholder="Write your response here..."
                style="width:100%;min-height:140px;padding:.75rem;border-radius:8px;border:1px solid #1f2937;background:#0b1017;color:#e8eef7;"
                ${!isEditable ? "disabled" : ""}
              >${esc(existingBody)}</textarea>

              ${
                isRevision && existing?.coachNote
                  ? `<div class="lesson-feedback">
                       <b>Coach Feedback:</b><br/>
                       ${esc(existing.coachNote)}
                     </div>`
                  : ""
              }

              <button
                id="honor-submit"
                class="lesson-action"
                ${!isEditable ? "disabled" : ""}
              >
                ${
                  isRevision
                    ? "Resubmit"
                    : isPending
                    ? "Submitted"
                    : isApproved
                    ? "Approved"
                    : "Submit"
                }
              </button>

              <div id="honor-status" style="margin-top:.5rem;font-size:.9rem;opacity:.7;">
                ${
                  isRevision
                    ? "Revision requested. Update and resubmit."
                    : isPending
                    ? "Submitted. Awaiting coach review."
                    : isApproved
                    ? Number(existing?.awardedXp) > 0 ? "XP earned." : "Approved."
                    : ""
                }
              </div>
            </div>
          `
      }
    </div>
    ${scripture.text ? `
      <section id="honor-closing" class="session-block" tabindex="-1" aria-labelledby="honor-closing-title"
        style="margin-top:1rem;padding:1rem;${isPending || isApproved ? "" : "display:none;"}">
        <div id="honor-closing-title" style="font-weight:800;">Closing Scripture</div>
        <div style="margin-top:.5rem;font-style:italic;">${esc(scripture.text)}</div>
        ${scripture.ref ? `<div style="margin-top:.25rem;font-size:.85rem;">${esc(scripture.ref)}</div>` : ""}
        <button type="button" class="lesson-action" id="honor-closing-continue">Back to Hub</button>
      </section>
    ` : ""}
  </div>
`;
    const closing = document.getElementById("honor-closing");
    const returnToHub = () => window.location.replace(`/athletes/hub/index.html?id=${encodeURIComponent(athleteId)}`);
    document.getElementById("honor-closing-continue")?.addEventListener("click", returnToHub);

    if (Array.isArray(session.questions) && session.questions.length && existingBody) {
      const chunks = String(existingBody)
        .split(/\n\s*\n/)
        .map((x) => x.trim())
        .filter(Boolean);

      const answerEls = document.querySelectorAll(".honor-answer");
      answerEls.forEach((el, idx) => {
        const raw = chunks[idx] || "";
        const cleaned = raw.replace(/^Q\d+:\s*/i, "").trim();
        el.value = cleaned;
      });
    }

    if (!isEditable) return;

    const btn = document.getElementById("honor-submit");
    const status = document.getElementById("honor-status");
    const singleResponseEl = document.getElementById("honor-response");
    const dictation = mountHonorDictation(container);

    btn.onclick = async () => {
      if (dictation.isActive()) { status.textContent = "Stop dictation and review your response before submitting."; return; }
      let body = "";

      const answerEls = Array.from(document.querySelectorAll(".honor-answer"));
      if (answerEls.length) {
        body = answerEls
          .map((el, idx) => {
            const value = String(el.value || "").trim();
            return value ? `Q${idx + 1}: ${value}` : "";
          })
          .filter(Boolean)
          .join("\n\n");
      } else {
        body = singleResponseEl?.value.trim() || "";
      }

      if (!body) {
        status.textContent = "Response required.";
        return;
      }

      btn.disabled = true;
      dictation.lock(true);
      status.textContent = "Submitting...";

      try {
        await spartanAction("honor-submit", {
          athleteId, key: SESSION_KEY, body, revision: submissionRevision,
        });

        if (answerEls.length) {
          answerEls.forEach((el) => {
            el.disabled = true;
          });
        } else if (singleResponseEl) {
          singleResponseEl.disabled = true;
        }

        status.textContent = "Submitted. Awaiting coach review.";
        btn.textContent = "Submitted";

        if (closing) {
          closing.style.removeProperty("display");
          closing.focus();
          closing.scrollIntoView({ block: "nearest" });
        } else {
          setTimeout(returnToHub, 500);
        }
      } catch (err) {
        console.error("Honor submit error:", err);
        status.textContent = "Error submitting (see console).";
        btn.disabled = false;
        dictation.lock(false);
      }
    };
  } catch (e) {
    console.error(e);
    container.innerHTML = `Error loading session.`;
  }
}

loadHonorSession();
