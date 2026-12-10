import { spartanAction } from "/assets/js/spartan-session-client.js";
import { pacificCalendarDate, pacificEndOfDay } from "/assets/js/pacific-calendar-date.js";
import { loadCoachLaneSubmissions } from "/assets/js/coach-lane-submissions.js";
import {
  db,
  collection,
  getDocs,
  query,
  where,
  doc,
  updateDoc,
  setDoc,
  serverTimestamp,
  getDoc,
} from "/assets/js/firebase-init.js";

import { postAuthoritativeXp } from "/assets/js/authoritative-xp-client.js";
import { ensureImmutableLaneArchive, assertCompatibleLaneArchive, assertAuthoritativeAwardReceipt } from "/assets/js/immutable-lane-archive.js";
import { coachLoginUrl, requireCoach } from "/assets/js/coach-guard.js";


const readHistoryForAthlete = (athleteId) =>
  getDocs(query(collection(db, "laneHistory"), where("athleteId", "==", athleteId)));

try {
  await requireCoach();
} catch (error) {
  window.location.replace(coachLoginUrl());
  throw error;
}

const container = document.getElementById("submissions-container");
const requestsContainer = document.getElementById("requests-container");

function esc(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function keySafe(s = "") {
  return String(s).replaceAll(/[^a-zA-Z0-9_-]/g, "_");
}

function safeWhen(ts) {
  try {
    return ts?.toDate?.().toLocaleString?.() || "Unknown time";
  } catch {
    return "Unknown time";
  }
}

function badge(status = "pending") {
  const s = String(status || "pending").toLowerCase();
  const base =
    "display:inline-flex;align-items:center;gap:6px;padding:.18rem .55rem;border-radius:999px;font-weight:900;font-size:.78rem;border:1px solid #27304a;";

  if (s === "approved") {
    return `<span style="${base}background:rgba(34,197,94,.15);border-color:rgba(34,197,94,.35);color:#86efac;">APPROVED</span>`;
  }

  if (s === "needs_revision") {
    return `<span style="${base}background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.35);color:#fca5a5;">REVISION</span>`;
  }

  if (s === "closed") {
    return `<span style="${base}background:rgba(148,163,184,.12);border-color:rgba(148,163,184,.35);color:#cbd5e1;">CLOSED</span>`;
  }

  if (s === "assigned") {
    return `<span style="${base}background:rgba(59,130,246,.12);border-color:rgba(59,130,246,.35);color:#93c5fd;">ASSIGNED</span>`;
  }

  return `<span style="${base}background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.35);color:#fdba74;">PENDING</span>`;
}

function btnStyle(kind = "brand") {
  const base =
    "padding:.45rem .7rem;border-radius:10px;border:1px solid #27304a;background:#0b1017;color:#e8eef7;cursor:pointer;font-weight:900;";

  if (kind === "brand") {
    return base + "background:#ffdd48;color:#000;border-color:#ffdd48;";
  }

  if (kind === "ok") return base + "border-color:rgba(34,197,94,.6);";
  if (kind === "danger") return base + "border-color:rgba(239,68,68,.6);";
  if (kind === "muted") return base + "border-color:rgba(148,163,184,.45);color:#cbd5e1;";
  return base;
}

function parseFunctionJson(raw) {
  return raw?.result ?? raw?.data ?? raw;
}

function setCardBusy(safeId, busy = true, message = "Working…") {
  const card = document.querySelector(`[data-card="${safeId}"]`);
  const msgEl = document.getElementById(`msg_${safeId}`);
  if (!card) return;

  const buttons = card.querySelectorAll("button[data-act]");
  buttons.forEach((b) => {
    const locked = b.hasAttribute("data-award-locked");
    b.disabled = busy || locked;
  });

  if (msgEl) msgEl.textContent = busy ? message : "";
}

async function awardXp({ athleteId, primaryLane = "strength", amount, note = "", meta = {} }) {
  const awardLane = String(primaryLane).toLowerCase() === "honor" ? "honor" : "strength";
  const payload = {
    uid: athleteId,
    kind: awardLane.toUpperCase(),
    amount: Number(amount) || 0,
    lane: "conditioning",
    meta: {
      lane: "conditioning",
      source: awardLane === "honor" ? "honor_lane_review" : "lane-review",
      note: note || "",
      ...meta,
    },
  };

  return postAuthoritativeXp(payload);
}

async function patchSession({ athleteId, key, patch }) {
  const ref = doc(db, "laneSubmissions", athleteId);

  const payload = {
    [`${key}.reviewedAt`]: serverTimestamp(),
    [`${key}.reviewedBy`]: String(coachUid()).trim(),
  };

  Object.entries(patch || {}).forEach(([field, value]) => {
    payload[`${key}.${field}`] = value;
  });

  await updateDoc(ref, payload);
}

async function writeLaneHistory({ athleteId, athleteName, key, entry, coachNote = "" }) {
  const historyId = `${athleteId}__${key}`;
  const historyRef = doc(db, "laneHistory", historyId);

  const sessionN = Number(entry?.sessionN || 0);

  const archive = {
    athleteId,
    athleteName: athleteName || "",
    lane: String(entry?.primaryLane || "strength").toLowerCase() === "honor" ? "honor" : "strength",
    assignmentLane: "conditioning",
    track: entry?.track || "",
    segmentId: entry?.segmentId || "segment1",
    segment: 1,
    sessionN,
    session: sessionN,

    status: "closed",

    body: entry?.body || "",
    notes: entry?.body || "",
    submissionText: entry?.body || "",

    coachNote: coachNote || entry?.coachNote || "",
    awardedXp: Number(entry?.awardedXp || 0),

    title: entry?.title || "",
    level: entry?.level || "",
    interval: entry?.interval || null,
    rounds: Number(entry?.rounds || 0),
    movesPerCycle: Number(entry?.movesPerCycle || 0),
    sequence: Array.isArray(entry?.sequence) ? entry.sequence : [],

    submittedAt: entry?.submittedAt || null,
    reviewedAt: entry?.reviewedAt || null,
    closedAt: serverTimestamp(),

    sourceCollection: "laneSubmissions",
    sourceAthleteId: athleteId,
    sourceKey: key,
    historyType: "submission"
  };
  return ensureImmutableLaneArchive({
    historyRef, archive, athleteId, key, lane: "conditioning", readHistoryForAthlete, setDoc,
  });
}

function renderRequestCard({ athleteId, athleteName, req, assignment }) {
  const safeId = keySafe(`${athleteId}__conditioning_request`);
  const currentPreset = String(assignment?.presetId || "").trim();
  const youthAssignment = /^F8[_-]/i.test(athleteId);
  const primaryLane = String(assignment?.primaryLane || "strength").toLowerCase();
  const strengthMinutes = Number.isInteger(Number(assignment?.strengthMinutes))
    ? Number(assignment.strengthMinutes) : 18;
  const honorMinutes = Number.isInteger(Number(assignment?.honorMinutes))
    ? Number(assignment.honorMinutes) : 12;

  return `
    <div
      class="submission-card"
      data-card="${safeId}"
      style="padding:12px;border:1px solid #27304a;border-radius:14px;background:#111c35;margin-bottom:12px;"
    >
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <div style="font-weight:900;font-size:1.05rem;">
            ${esc(athleteName || athleteId)}
          </div>
          <div style="opacity:.6;font-size:.8rem;">
            ${esc(athleteName ? athleteId : "")}
          </div>
          ${badge(req?.status || "pending")}
          <span style="opacity:.75;font-size:.85rem;">
            Source: ${esc(req?.sourceLane || "strength")} · Session ${esc(String(req?.sourceSessionN || "?"))}
          </span>
        </div>
        <div style="opacity:.7;font-size:.9rem;">Requested: ${esc(safeWhen(req?.requestedAt))}</div>
      </div>

      <div style="margin-top:10px;padding:10px;border:1px solid #1f2937;border-radius:12px;background:#0b1017;">
        <div style="font-weight:900;margin-bottom:6px;">Athlete Request</div>
        <div style="white-space:pre-wrap;line-height:1.45;">${esc(req?.note || "No note provided.")}</div>
      </div>

      <div style="margin-top:10px;display:grid;gap:8px;">
        <label style="display:grid;gap:4px;">
          <span style="opacity:.75;font-size:.9rem;">Assign preset</span>
          <select
            id="preset_${safeId}"
            style="padding:.65rem;border-radius:10px;border:1px solid #27304a;background:#0b1017;color:#e8eef7;"
          >
            <option value="">Select preset</option>
            <option value="F4_REMOTE_BASE" ${currentPreset === "F4_REMOTE_BASE" ? "selected" : ""}>F4 Remote Base</option>
            <option value="F4_REMOTE_PRESSURE" ${currentPreset === "F4_REMOTE_PRESSURE" ? "selected" : ""}>F4 Remote Pressure</option>
            <option value="F8_FOUNDATION" ${currentPreset === "F8_FOUNDATION" ? "selected" : ""}>F8 Foundation</option>
            <option value="F8_BUILD" ${currentPreset === "F8_BUILD" ? "selected" : ""}>F8 Build</option>
          </select>
        </label>

        ${youthAssignment ? `
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;">
            <label style="display:grid;gap:4px;">
              <span style="opacity:.75;font-size:.9rem;">Primary XP lane</span>
              <select id="primary_${safeId}" style="padding:.65rem;border-radius:10px;border:1px solid #27304a;background:#0b1017;color:#e8eef7;">
                <option value="strength" ${primaryLane === "strength" ? "selected" : ""}>Strength (+5)</option>
                <option value="honor" ${primaryLane === "honor" ? "selected" : ""}>Honor (+5)</option>
              </select>
            </label>
            <label style="display:grid;gap:4px;">
              <span style="opacity:.75;font-size:.9rem;">Strength minutes</span>
              <input id="strength_minutes_${safeId}" type="number" min="0" max="30" step="1" value="${esc(String(strengthMinutes))}" style="padding:.65rem;border-radius:10px;border:1px solid #27304a;background:#0b1017;color:#e8eef7;">
            </label>
            <label style="display:grid;gap:4px;">
              <span style="opacity:.75;font-size:.9rem;">Honor minutes</span>
              <input id="honor_minutes_${safeId}" type="number" min="0" max="30" step="1" value="${esc(String(honorMinutes))}" style="padding:.65rem;border-radius:10px;border:1px solid #27304a;background:#0b1017;color:#e8eef7;">
            </label>
          </div>
          <div style="opacity:.72;font-size:.85rem;">Combined maximum: 30 minutes. Only the declared primary lane receives +5 XP.</div>
        ` : ""}

        <label style="display:grid;gap:4px;">
          <span style="opacity:.75;font-size:.9rem;">Coach note</span>
          <textarea
            id="request_note_${safeId}"
            placeholder="Optional support only. Iron day must still be made up."
            style="min-height:90px;padding:.65rem;border-radius:10px;border:1px solid #27304a;background:#0b1017;color:#e8eef7;resize:vertical;font:inherit;line-height:1.45;"
          >${esc(assignment?.note || "Optional support only. Iron day must still be made up.")}</textarea>
        </label>

        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button
            data-request-act="assign"
            data-id="${esc(athleteId)}"
            style="${btnStyle("brand")}"
          >Assign Workout</button>

          <button
            data-request-act="clear"
            data-id="${esc(athleteId)}"
            style="${btnStyle("muted")}"
          >Clear Request</button>
        </div>

        <div id="msg_${safeId}" style="opacity:.75;font-size:.9rem;"></div>
      </div>
    </div>
  `;
}

function renderCard({ athleteId, athleteName, key, entry }) {
  const status = entry?.status || "pending";
  const submittedAt = safeWhen(entry?.submittedAt);
  const body = entry?.body || "";
  const coachNote = entry?.coachNote || "";
  const awardedXp = entry?.awardedXp;
  const awardLocked = typeof awardedXp === "number" && awardedXp > 0;

  const safeId = keySafe(`${athleteId}__${key}`);
  const sessionN = Number(entry?.sessionN || 0);
  const track = String(entry?.track || "").toUpperCase();
  const primaryLane = String(entry?.primaryLane || "strength").toLowerCase();

  return `
    <div
      class="submission-card"
      data-card="${safeId}"
      style="padding:12px;border:1px solid #27304a;border-radius:14px;background:#111c35;margin-bottom:12px;"
    >
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <div style="font-weight:900;font-size:1.05rem;">
            ${esc(athleteName || athleteId)}
          </div>
          <div style="opacity:.6;font-size:.8rem;">
            ${esc(athleteName ? athleteId : "")}
          </div>
          ${badge(status)}
          <span style="opacity:.75;font-size:.85rem;">${esc(track)} · Session ${esc(String(sessionN || "?"))}</span>
          <span style="opacity:.75;font-size:.85rem;">${esc(entry?.level || "")}</span>
          ${track === "F8" && entry?.assignmentId ? `<span style="opacity:.75;font-size:.85rem;">Primary: ${esc(primaryLane)} · ${esc(String(entry?.strengthMinutes || 0))}/${esc(String(entry?.honorMinutes || 0))} min · +5 only</span>` : ""}
          ${awardLocked ? `<span style="opacity:.75;font-size:.85rem;">XP: +${awardedXp}</span>` : ""}
        </div>
        <div style="opacity:.7;font-size:.9rem;">Submitted: ${esc(submittedAt)}</div>
      </div>

      <div style="margin-top:10px;display:grid;grid-template-columns:1fr;gap:10px;">
        <div style="padding:10px;border:1px solid #1f2937;border-radius:12px;background:#0b1017;">
          <div style="font-weight:900;margin-bottom:6px;">
            ${esc(entry?.title || `Conditioning Session ${sessionN}`)}
          </div>
          <div style="opacity:.78;font-size:.9rem;margin-bottom:8px;">
            Interval: ${esc(String(entry?.interval?.workSec || "?"))}/${esc(String(entry?.interval?.restSec || "?"))}
            · Rounds: ${esc(String(entry?.rounds || ""))}
            · Moves: ${esc(String(entry?.movesPerCycle || ""))}
          </div>
          ${
            Array.isArray(entry?.sequence) && entry.sequence.length
              ? `<div style="margin-bottom:8px;"><b>Sequence:</b> ${esc(entry.sequence.join(" • "))}</div>`
              : ""
          }
          <div style="opacity:.72;font-size:.85rem;margin-bottom:8px;">Athlete response</div>
          <div style="white-space:pre-wrap;line-height:1.45;">${esc(body)}</div>
        </div>
      </div>

      <div style="margin-top:10px;display:grid;gap:8px;">
        <label style="display:grid;gap:4px;">
          <span style="opacity:.75;font-size:.9rem;">Coach response</span>
          <textarea
            id="note_${safeId}"
            placeholder="Respond to the athlete here…"
            style="min-height:120px;padding:.65rem;border-radius:10px;border:1px solid #27304a;background:#0b1017;color:#e8eef7;resize:vertical;font:inherit;line-height:1.45;"
          >${esc(coachNote)}</textarea>
        </label>

        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button
            data-act="approve"
            data-id="${esc(athleteId)}"
            data-key="${esc(key)}"
            ${awardLocked ? "disabled data-award-locked" : ""}
            style="${btnStyle("brand")}opacity:${awardLocked ? ".4" : "1"};"
          >Approve (+5 XP)</button>

          <button
            data-act="revision"
            data-id="${esc(athleteId)}"
            data-key="${esc(key)}"
            style="${btnStyle("danger")}"
          >Needs Revision</button>
        </div>

        <div id="msg_${safeId}" style="opacity:.75;font-size:.9rem;"></div>
      </div>
    </div>
  `;
}

async function loadRequests() {
  if (!requestsContainer) return;

  try {
    const snap = await loadCoachLaneSubmissions();
    const rows = [];

    snap.forEach((docSnap) => {
      const athleteId = docSnap.id;
      const data = docSnap.data() || {};

      const req = data?.conditioning_request || null;
      const assignment = data?.conditioning_assignment || null;
      const athleteName =
        data?.conditioning_request?.athleteName ||
        data?.conditioning_assignment?.athleteName ||
        data?.athleteName ||
        "";

      if (!req) return;
      if (String(req.status || "").toLowerCase() !== "pending") return;

      rows.push({
        athleteId,
        athleteName,
        req,
        assignment,
      });
    });

    requestsContainer.innerHTML = rows.length
      ? rows.map((r) => renderRequestCard(r)).join("")
      : `<div class="empty">No pending conditioning requests.</div>`;

    wireRequestButtons();
  } catch (err) {
    console.error("Conditioning request load error:", err);
    if (requestsContainer) {
      requestsContainer.innerHTML = `<div class="empty">Error loading conditioning requests.</div>`;
    }
  }
}

function wireRequestButtons() {
  document.querySelectorAll("button[data-request-act][data-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const act = btn.getAttribute("data-request-act");
      const athleteId = btn.getAttribute("data-id");
      const safeId = keySafe(`${athleteId}__conditioning_request`);
      const msgEl = document.getElementById(`msg_${safeId}`);

      try {
        const presetEl = document.getElementById(`preset_${safeId}`);
        const noteEl = document.getElementById(`request_note_${safeId}`);

        const presetId = String(presetEl?.value || "").trim();
        const coachNote = String(noteEl?.value || "").trim();

        const ref = doc(db, "laneSubmissions", athleteId);
        const snap = await getDoc(ref);
        const data = snap.exists() ? snap.data() || {} : {};
        const req = data?.conditioning_request || {};

        if (act === "assign") {
          if (!presetId) {
            if (msgEl) msgEl.textContent = "Select a preset first.";
            return;
          }

          const youthAssignment = /^F8[_-]/i.test(athleteId);
          const primaryLane = youthAssignment
            ? String(document.getElementById(`primary_${safeId}`)?.value || "").toLowerCase()
            : "strength";
          const strengthMinutes = youthAssignment
            ? Number(document.getElementById(`strength_minutes_${safeId}`)?.value)
            : null;
          const honorMinutes = youthAssignment
            ? Number(document.getElementById(`honor_minutes_${safeId}`)?.value)
            : null;
          const totalMinutes = youthAssignment ? strengthMinutes + honorMinutes : null;

          if (youthAssignment && (
            !["strength", "honor"].includes(primaryLane)
            || !Number.isInteger(strengthMinutes)
            || !Number.isInteger(honorMinutes)
            || strengthMinutes < 0
            || honorMinutes < 0
            || totalMinutes < 1
            || totalMinutes > 30
            || (primaryLane === "strength" ? strengthMinutes : honorMinutes) < 1
          )) {
            if (msgEl) msgEl.textContent = "Choose a primary lane with time assigned and keep the combined assignment at 30 minutes or less.";
            return;
          }

          await updateDoc(ref, {
            conditioning_assignment: {
              status: "assigned",
              assignedAt: serverTimestamp(),
              assignedBy: String(coachUid()).trim(),
              lane: "conditioning",
              sourceLane: req?.sourceLane || "strength",
              sourceSessionN: Number(req?.sourceSessionN || 0),
              presetId,
              note: coachNote || "Optional support only. Iron day must still be made up.",
              ...(youthAssignment ? {
                assignmentId: `youth-strength-honor:${athleteId}:${Date.now()}`,
                primaryLane,
                strengthMinutes,
                honorMinutes,
                totalMinutes,
                rewardXp: 5,
              } : {}),
            },
            "conditioning_request.status": "assigned",
            "conditioning_request.assignedAt": serverTimestamp(),
          });

          if (msgEl) msgEl.textContent = "Workout assigned.";
        }

        if (act === "clear") {
          await updateDoc(ref, {
            "conditioning_request.status": "closed",
            "conditioning_request.closedAt": serverTimestamp(),
          });

          if (msgEl) msgEl.textContent = "Request cleared.";
        }

        await loadRequests();
      } catch (err) {
        console.error("Conditioning request action error:", err);
        if (msgEl) msgEl.textContent = `Error: ${err?.message || "see console"}`;
      }
    });
  });
}

async function loadSubmissions() {
  if (!container) return;

  try {
    const snap = await loadCoachLaneSubmissions();
    const rows = [];

    snap.forEach((docSnap) => {
      const athleteId = docSnap.id;
      const data = docSnap.data() || {};

      Object.keys(data).forEach((k) => {
        const entry = data[k];
        if (!entry || typeof entry !== "object") return;
        if (String(entry.lane || "").toLowerCase() !== "conditioning") return;
        if (!(entry?.body || "").trim()) return;
        if (entry.status === "closed") return;

        rows.push({
          athleteId,
          athleteName: entry?.athleteName || "",
          key: k,
          entry
        });
      });
    });

    rows.sort((a, b) => {
      const ta = a.entry?.submittedAt?.toMillis?.() || 0;
      const tb = b.entry?.submittedAt?.toMillis?.() || 0;
      return tb - ta;
    });

    container.innerHTML = rows.length
      ? rows.map((r) => renderCard(r)).join("")
      : `<div class="empty">No Conditioning submissions in active review.</div>`;

    container.querySelectorAll("button[data-act][data-id][data-key]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const act = btn.getAttribute("data-act");
        const athleteId = btn.getAttribute("data-id");
        const key = btn.getAttribute("data-key");

        const safeId = keySafe(`${athleteId}__${key}`);
        const noteEl = document.getElementById(`note_${safeId}`);
        const msgEl = document.getElementById(`msg_${safeId}`);
        const coachNote = (noteEl?.value || "").trim();

        setCardBusy(safeId, true, "Working…");

        try {
          const currentRow = rows.find((r) => r.athleteId === athleteId && r.key === key);
          const currentEntry = currentRow?.entry;
          const currentName = currentRow?.athleteName || currentEntry?.athleteName || "";
          const sessionN = Number(currentEntry?.sessionN || 0);

          if (act === "approve") {

            const amt = 5;
            const primaryLane = String(currentEntry?.primaryLane || "strength").toLowerCase() === "honor"
              ? "honor" : "strength";

            // Check immutable archive identity and awarded XP before the
            // authoritative XP call, so a conflicting historical record
            // never triggers a new award.
            await assertCompatibleLaneArchive({

              athleteId, key, lane: "conditioning", expectedAward: amt,
              expectedPrimaryLane: primaryLane, readHistoryForAthlete,
            });
            const xpResult = await awardXp({
              athleteId,
              primaryLane,
              amount: amt,
              note: coachNote || `${String(currentEntry?.primaryLane || "strength").toLowerCase() === "honor" ? "Honor" : "Strength"} assignment (+5)`,
              meta: {
                lane: "conditioning",
                track: currentEntry?.track || "",
                segmentId: currentEntry?.segmentId || "segment1",
                sessionN,
                key,
              },
            });
            assertAuthoritativeAwardReceipt(xpResult, amt);

            await writeLaneHistory({
              athleteId,
              athleteName: currentName,
              key,
              entry: {
                ...currentEntry,
                coachNote,
                awardedXp: amt,
              },
              coachNote,
            });

            await patchSession({
              athleteId,
              key,
              patch: {
                status: "closed",
                coachNote,
                awardedXp: amt,
                closedAt: serverTimestamp(),
              },
            });

            if (msgEl)
                msgEl.textContent = "Approved, awarded +5, and archived.";

          }

          if (act === "revision") {
            await patchSession({
              athleteId,
              key,
              patch: {
                status: "needs_revision",
                coachNote,
              },
            });

            if (msgEl) msgEl.textContent = "Marked revision.";
          }



          await loadSubmissions();
        } catch (err) {
          console.error("Conditioning coach action error:", err);
          if (msgEl) {
            msgEl.textContent = `Error: ${err?.message || "see console"}`;
          }
          setCardBusy(safeId, false, "");
        }
      });
    });
  } catch (err) {
    console.error("Conditioning review error:", err);
    container.innerHTML = `<div class="empty">Error loading Conditioning submissions.</div>`;
  }
}

loadRequests();
loadSubmissions();

const spartanForm = document.getElementById("spartan-review");
if (spartanForm) {
  const status = document.getElementById("spartan-review-status");
  const evidence = document.getElementById("spartan-evidence");
  const decision = document.getElementById("spartan-coach-decision");
  const assign = spartanForm.querySelector('[value="assign"]');
  const editor = document.getElementById("spartan-schedule-editor");
  const days = document.getElementById("spartan-schedule-days");
  const scheduleStatus = document.getElementById("spartan-schedule-status");
  const currentCadence = document.getElementById("spartan-current-cadence");
  const lastChange = document.getElementById("spartan-last-change");
  const proposedCadence = document.getElementById("spartan-proposed-cadence");
  const scheduleMode = spartanForm.elements.scheduleMode;
  const scheduleEnd = spartanForm.elements.scheduleEnd;
  const scheduleReason = spartanForm.elements.scheduleReason;
  let programDefault = [];
  const cadenceText = value => value?.kind === "paused" ? "Paused"
    : `${(value?.kind === "custom" ? value.days : programDefault).join(" / ")} (${(value?.kind === "custom" ? value.days : programDefault).length} per week)`;
  function renderPreview() {
    days.hidden = scheduleMode.value !== "custom";
    const selected = [...days.querySelectorAll("input:checked")].map(input => input.value);
    const proposal = scheduleMode.value === "custom" ? {kind:"custom", days:selected}
      : scheduleMode.value === "paused" ? {kind:"paused"} : null;
    proposedCadence.textContent = `New cadence: ${cadenceText(proposal)}${scheduleEnd.value ? ` through ${scheduleEnd.value}` : ""}.`;
  }
  scheduleMode.addEventListener("change", renderPreview);
  scheduleEnd.addEventListener("input", renderPreview);
  days.addEventListener("change", renderPreview);
  function renderSchedule(result) {
    const value = result?.schedule;
    programDefault = result?.programDefault || programDefault;
    scheduleMode.value = value?.kind || "default";
    days.hidden = scheduleMode.value !== "custom";
    for (const input of days.querySelectorAll("input")) input.checked = value?.days?.includes(input.value) ?? false;
    scheduleEnd.value = value?.endsAt ? pacificCalendarDate(value.endsAt) : "";
    currentCadence.textContent = `Current cadence: ${cadenceText(value)}.`;
    lastChange.textContent = result?.lastChange?.reason
      ? `Last changed by ${result.lastChange.updatedBy}: ${result.lastChange.reason}` : "";
    renderPreview();
  }
  let loaded;
  spartanForm.elements.athleteId.addEventListener("input", () => {
    loaded = undefined;
    editor.hidden = true;
    scheduleStatus.textContent = "";
    decision.hidden = true;
    assign.hidden = true;
    evidence.textContent = "";
    status.textContent = "";
  });
  spartanForm.addEventListener("submit", async event => {
    event.preventDefault();
    const action = event.submitter?.value || "load";
    const athleteId = spartanForm.elements.athleteId.value.trim();
    const controls = [...spartanForm.elements];
    controls.forEach(control => { control.disabled = true; });
    try {
      if (action === "coach-schedule" || action === "coach-schedule-default") {
        if (!loaded || loaded.athleteId !== athleteId || editor.hidden) {
          throw new Error("Load the athlete before making a schedule change.");
        }
        const selected = [...days.querySelectorAll("input:checked")].map(input => input.value);
        const kind = action === "coach-schedule-default" ? "default" : scheduleMode.value;
        const endsAt = scheduleEnd.value ? pacificEndOfDay(scheduleEnd.value) : undefined;
        const schedule = { kind, ...(kind === "custom" ? {days:selected} : {}), ...(endsAt ? {endsAt} : {}) };
        const saved = await spartanAction("coach-schedule", {
          athleteId, schedule, reason: scheduleReason.value,
        });
        renderSchedule(saved);
        scheduleReason.value = "";
        scheduleStatus.textContent = kind === "default" ? "Returned to the program default." : "Spartan cadence exception saved.";
        return;
      }
      let confirmation = "";
      if (action !== "load" && loaded?.athleteId === athleteId) {
        const result = await spartanAction(action, {
          athleteId, sessionN: loaded.state.nextSessionN,
          revision: loaded.state.session?.revision,
          verifiedMinutes: Number(spartanForm.elements.verifiedMinutes.value),
          feedback: spartanForm.elements.feedback.value,
        });
        if (action === "approve") confirmation = `Strength XP: +${result.awardedAmount ?? result.delta}. `;
      }
      const state = await spartanAction("load", { athleteId });
      loaded = { athleteId, state };
      if (action === "load") {
        editor.hidden = true;
        scheduleStatus.textContent = "";
        try {
          const result = await spartanAction("coach-schedule", { athleteId });
          renderSchedule(result);
          editor.hidden = false;
        } catch {
          // A failed schedule read must not hide existing workout/XP review.
          editor.hidden = true;
        }
      }
      status.textContent = confirmation + (state.complete ? "All Spartan sessions verified."
        : `Level ${state.level}, session ${state.nextSessionN}: ${state.session?.status?.replaceAll("_", " ") || "unassigned"}.`);
      evidence.textContent = state.session?.evidence || "";
      assign.hidden = state.complete || Boolean(state.session);
      decision.hidden = state.complete || state.session?.status !== "submitted";
    } catch (error) {
      if (action === "coach-schedule" || action === "coach-schedule-default") {
        scheduleStatus.textContent = error.message || "Unable to save the drop schedule.";
        return;
      }
      editor.hidden = true;
      status.textContent = error.message || "Unable to process the Spartan session.";
      decision.hidden = true;
      assign.hidden = true;
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  });
  spartanForm.querySelector("fieldset").disabled = false;
}
