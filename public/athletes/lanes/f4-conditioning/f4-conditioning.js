import { SPARTAN_CLOCK, mountSpartanClock } from "/assets/js/spartan-workout-clock.js?v=training-polish-1";
import { splitSpartanEvidence } from "/assets/js/spartan-workout-results.js?v=coach-pass-1";
import { canPreviewFirstSpartan, isUnstartedSpartan, loadFirstSpartanWorkout } from "/assets/js/spartan-first-session.js";
import { athleteArsenalPage } from "/assets/js/athlete-journey-routes.js?v=presentation-1";
import { loadAssignedSpartanWorkout, spartanAction } from "/assets/js/spartan-session-client.js?v=spartan-revision-1";
import { ironWorkPhase } from "/assets/js/athlete-cleanup-copy.js";
import { readCoachedStrengthPhase, resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import {
  db,
  ensureSignedIn,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "/assets/js/firebase-init.js";

await ensureSignedIn();

const container = document.getElementById("lane-root");
const params = new URLSearchParams(window.location.search);
const assignedSpartan = params.get("spartan") === "assigned";
const previewSpartan = params.get("spartan") === "preview";
const self = assignedSpartan || previewSpartan ? await resolveSignedInSelfAthlete() : null;
const athleteId = assignedSpartan || previewSpartan
  ? self.athleteId
  : (params.get("id") || "").trim().toUpperCase();

const ACTIVE_LANE = "conditioning";
const ACTIVE_TRACK = "f4";
const ACTIVE_SEGMENT_ID = "segment1";
const VAULT_PATH = "/vault/conditioning/f4/segment1/sessions.json";
const PRESETS_PATH = "/vault/strength/remote-hiit/presets.json";

function esc(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fatalMissingId() {
  document.body.innerHTML = `
    <main style="max-width:900px;margin:40px auto;padding:16px;font-family:system-ui;color:#e8eef7">
      <h1 style="color:#ffd633;margin:0 0 10px">Missing athlete id</h1>
      <p style="margin:0 0 14px;color:#9ca3af">This page needs <code>?id=F4_0001</code>.</p>
    </main>
  `;
  throw new Error("Missing athlete id");
}

function isFoundry4(id = "") {
  return /^F4[_-]/i.test(id);
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Fetch failed: ${res.status} ${res.statusText} @ ${url}`);
  }
  return res.json();
}

function getCompletedConditioningSubmissions(submissionsObj = {}) {
  return Object.values(submissionsObj)
    .filter((row) => {
      const lane = String(row?.lane || "").toLowerCase();
      const track = String(row?.track || "").toLowerCase();
      const status = String(row?.status || "").toLowerCase();
      return (
        lane === ACTIVE_LANE &&
        track === ACTIVE_TRACK &&
        (status === "closed" || status === "approved")
      );
    })
    .sort((a, b) => Number(b.sessionN || 0) - Number(a.sessionN || 0));
}

function buildCombinedBody(questions = []) {
  const answerEls = Array.from(document.querySelectorAll(".cond-answer[data-q]"));
  if (!answerEls.length) return "";

  return answerEls
    .map((el, idx) => {
      const q = questions[idx] || `Question ${idx + 1}`;
      const value = String(el.value || "").trim();
      return value ? `Q${idx + 1}: ${q}\nA: ${value}` : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

function normalizeAssignedSession({ assignment, preset }) {
  if (!assignment || !preset) return null;

  const levelMap = {
    NOVICE: { workSec: 30, restSec: 30, rounds: 3, movesPerCycle: 4 },
    BEGINNER: { workSec: 40, restSec: 20, rounds: 3, movesPerCycle: 5 },
    INTERMEDIATE: { workSec: 45, restSec: 15, rounds: 4, movesPerCycle: 6 },
    ADVANCED: { workSec: 50, restSec: 10, rounds: 5, movesPerCycle: 7 },
    ELITE: { workSec: 60, restSec: 0, rounds: 6, movesPerCycle: 8 },
  };

  const defaults = levelMap[String(preset.levelId || "").trim().toUpperCase()] || {};

  return {
    n: Number(assignment?.sourceSessionN || 1),
    title: preset.label || "Assigned Spartan Training",
    level: String(preset.levelId || "").trim().toUpperCase(),
    interval: {
      workSec: Number(defaults.workSec || 40),
      restSec: Number(defaults.restSec ?? 20),
    },
    rounds: Number(preset.rounds || defaults.rounds || 3),
    movesPerCycle: Number(
      Array.isArray(preset.movements) ? preset.movements.length : (defaults.movesPerCycle || 0)
    ),
    sequence: Array.isArray(preset.movements) ? preset.movements : [],
    prompt: assignment?.note || preset.notes || "Complete the assigned conditioning workout.",
    questions: [
      "Did you complete all assigned rounds?",
      "What was the hardest movement?",
    ],
    assigned: true,
    assignedPresetId: preset.id || "",
    sourceSessionN: Number(assignment?.sourceSessionN || 1),
  };
}

async function loadConditioningSession() {
  if (!container) return;
  if (!athleteId) fatalMissingId();

  if (!assignedSpartan && !isFoundry4(athleteId)) {
    container.innerHTML = `
      <div class="lane-card">
        This page is for Foundry 4 athletes only.
      </div>
    `;
    return;
  }

  try {
    const athleteSnap = await getDoc(doc(db, "athletes", athleteId));

    const backBtn = document.getElementById("backBtn");

backBtn?.addEventListener("click", () => {
  window.location.href = `/athletes/hub/?id=${athleteId}`;
});


    if (!athleteSnap.exists()) {
      container.innerHTML = `<div class="lane-card">Athlete not found.</div>`;
      return;
    }

    const athlete = athleteSnap.data() || {};

    const spartan = assignedSpartan ? await loadAssignedSpartanWorkout(athleteId, ACTIVE_TRACK) : null;
    if (spartan && !spartan.workout) {
      const level = spartan.state.level;
      container.textContent = spartan.state.complete ? "Spartan Levels 1–3 complete."
        : `Spartan Level ${level} · Session ${spartan.state.nextSessionN}. Waiting for your Coach's assignment.`;
      return;
    }
    const [vaultData, presetsData, subSnap] = spartan ? [null, null, null] : await Promise.all([
      fetchJson(VAULT_PATH),
      fetchJson(PRESETS_PATH).catch(() => ({ presets: [] })),
      getDoc(doc(db, "laneSubmissions", athleteId)),
    ]);

    const sessions = Array.isArray(vaultData?.sessions) ? vaultData.sessions : [];
    const submissions = subSnap?.exists() ? subSnap.data() || {} : {};

    const assignment = submissions?.conditioning_assignment || null;
    const assignmentStatus = String(assignment?.status || "").toLowerCase();
    const assignedPresetId = String(assignment?.presetId || "").trim();

    const presets = Array.isArray(presetsData?.presets) ? presetsData.presets : [];
    const assignedPreset =
      assignmentStatus === "assigned" && assignedPresetId
        ? presets.find((p) => String(p?.id || "").trim() === assignedPresetId) || null
        : null;

    let session = null;
    let sessionN = 1;
    let sessionKey = "";

    if (spartan) {
      const workout = spartan.workout;
      session = { ...workout.original, interval: workout.interval };
      sessionN = workout.sessionN;
    } else if (assignmentStatus === "assigned" && assignedPreset) {
      session = normalizeAssignedSession({ assignment, preset: assignedPreset });
      sessionN = Number(session?.n || assignment?.sourceSessionN || 1);
      sessionKey = `conditioning_${ACTIVE_TRACK}_${ACTIVE_SEGMENT_ID}_session${sessionN}`;
    } else {
      if (!sessions.length) {
        container.innerHTML = `<div class="lane-card">No conditioning session found.</div>`;
        return;
      }

      const completed = getCompletedConditioningSubmissions(submissions);
      const nextSessionN = completed.length ? Number(completed[0].sessionN) + 1 : 1;

      session =
        sessions.find((s) => Number(s?.n) === nextSessionN) ||
        sessions.find((s) => Number(s?.n) === 1) ||
        null;

      if (!session) {
        container.innerHTML = `<div class="lane-card">No session found.</div>`;
        return;
      }

      sessionN = Number(session?.n || 1);
      sessionKey = `conditioning_${ACTIVE_TRACK}_${ACTIVE_SEGMENT_ID}_session${sessionN}`;
    }

    if (spartan) showSpartanLessonHeader(spartan.state.level, sessionN, session.title);

    const existing = spartan
      ? (spartan.state.session.status === "assigned" ? null : {
          ...spartan.state.session, body: spartan.state.session.evidence,
          coachNote: spartan.state.session.feedback,
          status: spartan.state.session.status === "submitted" ? "pending" : spartan.state.session.status,
        })
      : submissions?.[sessionKey] || null;
    const resultsEvidence = spartan ? splitSpartanEvidence(existing?.body) : null;
    let existingBody = resultsEvidence?.response ?? String(existing?.body || "").trim();
    const noteMatch = spartan ? /(?:^|\n\n)Additional notes:\n([\s\S]*)$/.exec(resultsEvidence.response) : null;
    const workoutNote = noteMatch?.[1] ?? (spartan && !session.questions?.length ? resultsEvidence.response : "");
    if (noteMatch) {
      existingBody = resultsEvidence.response.slice(0, noteMatch.index);
    }
    const statusValue = String(existing?.status || "").trim().toLowerCase();

    const isRevision = statusValue === "needs_revision";
    const isPending = statusValue === "pending";
    const isApproved = statusValue === "approved" || statusValue === "closed";
    const isEditable = !existing || isRevision;
    const submitLabel = isPending ? "Submitted" : isApproved ? "Approved"
      : (isRevision ? "Resubmit" : "Submit") + (spartan ? " to Coach" : "");

    const allQuestions = Array.isArray(session?.questions) ? session.questions : [];
    const questions = spartan && (!existing || existingBody.startsWith(`Q1: ${allQuestions.at(-1)}\nA:`)) ? allQuestions.slice(-1) : allQuestions;
    const sequence = Array.isArray(session?.sequence) ? session.sequence : [];

    container.innerHTML = `
      <div class="lane-card">
        <div style="font-weight:900;font-size:1.1rem;">
          ${esc(session.title || `Conditioning Session ${sessionN}`)}
        </div>

        <div style="margin-top:.35rem;opacity:.72;font-size:.92rem;">
          Spartan Training · Session ${esc(String(sessionN))}
          ${session?.assigned ? ` · Assigned Support` : ""}
        </div>

        ${
          session?.assigned
            ? `
              <div class="lesson-inset">
                <div class="lesson-accent">Remote Workout Assigned</div>
                <div style="margin-top:.25rem;opacity:.82;font-size:.92rem;">
                  This is optional support only. Your iron day still needs to be made up.
                </div>
              </div>
            `
            : ""
        }

        <div class="session-block">
          <div style="font-weight:900;margin-bottom:.35rem;">Session Plan</div>

          <div style="opacity:.8;margin-bottom:.6rem;">
            <b>Level:</b> ${esc(session.level || "")}
            &nbsp;•&nbsp;
            <b>Interval:</b> ${esc(String(session?.interval?.workSec || "?"))}/${esc(String(session?.interval?.restSec ?? "?"))}
            &nbsp;•&nbsp;
            <b>Rounds:</b> ${esc(String(session.rounds || ""))}
            &nbsp;•&nbsp;
            <b>Moves:</b> ${esc(String(session.movesPerCycle || sequence.length || ""))}
          </div>

          ${
            sequence.length
              ? `
              <div style="margin-top:.6rem;">
                <div style="font-weight:900;font-size:.95rem;margin-top:.5rem;">Sequence</div>
                <ul style="margin:.5rem 0 0 1.1rem;padding:0;line-height:1.5;">
                  ${sequence.map((move) => `<li>${esc(move)}</li>`).join("")}
                </ul>
              </div>
              `
              : ""
          }

          ${
            session.prompt
              ? `
              <div style="margin-top:.8rem;opacity:.85;">
                <div style="font-weight:800;margin-bottom:.25rem;">Prompt</div>
                <div>${esc(session.prompt)}</div>
              </div>
              `
              : ""
          }
          ${spartan ? SPARTAN_CLOCK : ""}
        </div>
      </div>

      <div class="lane-card" style="margin-top:14px;" ${spartan ? `data-spartan-post ${existing ? "" : "hidden"}` : ""}>
        <div style="font-weight:900;margin-bottom:.4rem;">${spartan ? 'Post-workout summary' : 'Respond'}</div>
        ${spartan ? `
          <section class="lesson-inset" data-spartan-results></section>
          ${resultsEvidence?.manual ? `<p>Previously recorded Best Set: ${esc(resultsEvidence.manual)}</p>` : ""}` : ""}

        ${
          questions.length
            ? questions.map((q, i) => `
              <div style="margin-top:${i === 0 ? ".2rem" : ".75rem"};">
                <div style="font-weight:700;">${i + 1}. ${esc(q)}</div>
                <textarea
                  class="cond-answer"
                  data-q="${i + 1}"
                  placeholder="Your response..."
                  style="width:100%;min-height:80px;margin-top:.25rem;padding:.65rem;border-radius:8px;border:1px solid #1f2937;background:#0b1017;color:#e8eef7;"
                  ${!isEditable ? "disabled" : ""}
                ></textarea>
              </div>
            `).join("")
            : spartan ? "" : `
              <textarea
                id="conditioning-response"
                placeholder="Write your response here..."
                style="width:100%;min-height:110px;padding:.75rem;border-radius:8px;border:1px solid #1f2937;background:#0b1017;color:#e8eef7;"
                ${!isEditable ? "disabled" : ""}
              >${esc(existingBody)}</textarea>
            `
        }

        ${spartan ? `
          <div class="lesson-inset">
            <label for="spartan-workout-notes">Additional notes (optional)</label>
            <textarea id="spartan-workout-notes" class="cond-answer" maxlength="800" rows="3"
              placeholder="Anything your coach should know? For example, a move you skipped or modified."
              ${!isEditable ? "disabled" : ""}>${esc(workoutNote)}</textarea>
          </div>` : ""}

        ${
          isRevision && existing?.coachNote
            ? `
            <div class="lesson-feedback">
              Coach: ${esc(existing.coachNote)}
            </div>
            `
            : ""
        }

        <button
          id="conditioning-submit"
          class="lesson-action"
          ${!isEditable ? "disabled" : ""}
        >
          ${submitLabel}
        </button>

        <div id="conditioning-status" role="status" style="margin-top:.5rem;font-size:.9rem;opacity:.7;">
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
    `;


    if (spartan?.workout && container.isConnected) {
      const iron = container.querySelector("[data-clock-gym]");
      readCoachedStrengthPhase().then(({ phase, source }) => {
        const season = ironWorkPhase(phase, source);
        if (!season || !iron?.isConnected) return;
        iron.href = `/athletes/lanes/strength/?id=${encodeURIComponent(athleteId)}`;
        iron.textContent = "Gym Access";
        const phaseLabel = document.createElement("span");
        phaseLabel.className = "spartan-gym-season";
        phaseLabel.textContent = season.label;
        iron.append(phaseLabel);
        iron.setAttribute("aria-label", `Gym Access · Iron Work · ${season.label}`);
        iron.hidden = false;
      }).catch(() => {});
    }

    if (questions.length && existingBody) {
      const chunks = String(existingBody)
        .split(/\n\s*\n/)
        .map((x) => x.trim())
        .filter(Boolean);

      const answerEls = document.querySelectorAll(".cond-answer[data-q]");
      answerEls.forEach((el, idx) => {
        const raw = chunks[idx] || "";
        const cleaned = raw
          .replace(/^Q\d+:[^\n]*\nA:\s*/i, "")
          .trim();
        el.value = cleaned;
      });
    }

    if (spartan) {
      const progress = document.createElement("p");
      progress.className = "spartan-assignment-status";
      progress.textContent = `Level ${spartan.state.level} · Coach supervised`;
      container.prepend(progress);
    }
    const results = spartan ? mountSpartanClock(container, session, { editable:isEditable, rows:resultsEvidence.rows, historical:!!existing, preferenceKey: athleteId }) : null;
    if (!isEditable) return;

    const submitBtn = document.getElementById("conditioning-submit");
    const statusEl = document.getElementById("conditioning-status");



    submitBtn?.addEventListener("click", async () => {
      if (spartan && container.querySelector("[data-spartan-post]")?.hidden) return;
      let body = "";

      if (questions.length) {
        body = buildCombinedBody(questions);
      } else {
        body = (document.getElementById("conditioning-response")?.value || "").trim();
      }

      if (spartan && results?.hasInvalid()) {
        if (statusEl) statusEl.textContent = "Use whole-number rep counts from 0 to 999, or leave the field blank.";
        return;
      }
      const note = spartan ? document.getElementById("spartan-workout-notes")?.value.trim() : "";
      if (note) body = [body, "Additional notes:\n" + note].filter(Boolean).join("\n\n");
      const workoutSummary = results?.evidence();
      if (workoutSummary) body = [body, workoutSummary].filter(Boolean).join("\n\n");
      const bestSet = resultsEvidence?.manual;
      if (spartan && bestSet) body = [body, `Best Set: ${bestSet}`].filter(Boolean).join("\n\n");
      if (spartan && body.length > 4000) {
        if (statusEl) statusEl.textContent = "Keep your response and Best Set to 4,000 characters or fewer.";
        return;
      }
      if (!body) {
        if (statusEl) statusEl.textContent = "Response required.";
        return;
      }

      submitBtn.disabled = true;
      if (statusEl) statusEl.textContent = "Submitting...";

      try {
        if (spartan) {
          await spartanAction("submit", {
            athleteId, sessionN, evidence: body,
            ...(isRevision ? { revision: spartan.state.session.revision } : {}),
          });
        } else await setDoc(
          doc(db, "laneSubmissions", athleteId),
          {
            [sessionKey]: {
              body,
              submittedAt: serverTimestamp(),
              status: "pending",
              lane: ACTIVE_LANE,
              track: ACTIVE_TRACK,
              segmentId: ACTIVE_SEGMENT_ID,
              sessionN,
              athleteUid: athleteId,
              athleteName: athlete.fullName || athlete.athleteName || "",
              title: session.title || "",
              level: session.level || "",
              interval: session.interval || null,
              rounds: Number(session.rounds || 0),
              movesPerCycle: Number(session.movesPerCycle || sequence.length || 0),
              sequence,
            },
            ...(session?.assigned
              ? {
                  "conditioning_assignment.status": "completed",
                  "conditioning_assignment.completedAt": serverTimestamp(),
                }
              : {}),
          },
          { merge: true }
        );

        results?.lock();
        const answerEls = document.querySelectorAll(".cond-answer");
        if (answerEls.length) {
          answerEls.forEach((el) => {
            el.disabled = true;
          });
        } else {
          const ta = document.getElementById("conditioning-response");
          if (ta) ta.disabled = true;
        }


        submitBtn.textContent = "Submitted";
        if (statusEl) statusEl.textContent = "Submitted. Awaiting coach review.";
      } catch (err) {
        console.error("F4 conditioning submit error:", err);
        if (statusEl) statusEl.textContent = "Error submitting (see console).";
        submitBtn.disabled = false;
      }
    });
  } catch (err) {
    console.error("F4 conditioning load error:", err);
    container.innerHTML = `<div class="lane-card">Error loading conditioning session.</div>`;
  }
}

function showSpartanLessonHeader(level, sessionN, title) {
  if (!Number.isInteger(level) || !Number.isInteger(sessionN)) return;
  const heading = document.querySelector(".athlete-lane-page .hero h1");
  const subtitle = document.querySelector(".athlete-lane-page .hero .sub");
  if (heading) heading.textContent = `Spartan ${level}`;
  if (subtitle) subtitle.textContent = title ? `Session ${sessionN} · ${title}` : `Session ${sessionN}`;
}

async function renderFirstSpartanPreview() {
  if (!container) return;
  const discipline = params.get("discipline") || "";
  try {
    if (athleteArsenalPage(self.athlete, athleteId) !== "/athletes/arsenal/arsenal.html" ||
        !canPreviewFirstSpartan(athleteId, self.athlete, discipline)) {
      container.textContent = "This Spartan session isn’t available for this athlete.";
      return;
    }
    const back = document.getElementById("backBtn");
    if (back) {
      back.href = `/athletes/arsenal/?discipline=${encodeURIComponent(discipline)}`;
      back.textContent = "Back to Arsenal";
    }
    const state = await spartanAction("load", { athleteId });
    if (state?.session?.track === "f4" && state.session.sessionN === state.nextSessionN &&
        ["assigned", "needs_revision"].includes(state.session.status)) {
      window.location.replace("/athletes/lanes/f4-conditioning/?spartan=assigned");
      return;
    }
    if (!isUnstartedSpartan(state)) {
      container.textContent = "Session 1 preview is no longer available. Return to Arsenal for your current Spartan status.";
      return;
    }
    const workout = await loadFirstSpartanWorkout();
    showSpartanLessonHeader(1, 1, workout.title);
    // A preview has no form, no assignment mutation and no XP submission handler.
    container.innerHTML = `
      <section class="lane-card">
        <p>Spartan 1 · Session 1 · 0% complete</p>
        <h2>${esc(workout.title)}</h2>
        <p><strong>Workout preview · No submission</strong></p>
        <p>Practice with the clock here. To send results for Coach Review, open your assigned workout from Arsenal.</p>
        <p>${esc(workout.original.objective || "")}</p>
        <div class="session-block">
          <h3>Session Plan</h3>
          <p>${workout.rounds} rounds · ${workout.interval.workSec}s work / ${workout.interval.restSec}s rest</p>
          <ul>${workout.sequence.map(move => `<li>${esc(move)}</li>`).join("")}</ul>
          ${SPARTAN_CLOCK}
        </div>
      </section>`;
    mountSpartanClock(container, workout);
  } catch {
    container.textContent = "Couldn’t load Spartan Session 1. Reload to try again.";
  }
}

if (previewSpartan) renderFirstSpartanPreview();
else loadConditioningSession();
