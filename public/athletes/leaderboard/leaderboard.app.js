import { auth, functions, httpsCallable } from "/assets/js/firebase-init.js";
import { RANK_MODE_LABELS, isLifetimeRankMode } from "/athletes/leaderboard/leaderboard-scoring.js";

const top8ListEl = document.getElementById("top8-list");
const yourZoneEl = document.getElementById("your-zone");
const nextTargetEl = document.getElementById("next-target");

const viewModeEl = document.getElementById("view-mode");
const modeToggleEl = document.getElementById("mode-toggle");
const rankModeEl = document.getElementById("rank-mode");
const boardTitleEl = document.getElementById("board-title");
const scopePanel = document.getElementById("board-scope");
const localButton = document.getElementById("board-in-house");
const wideButton = document.getElementById("board-sandman-wide");
const scopeStatus = document.getElementById("board-scope-status");
const consentButton = document.getElementById("board-consent-action");

const privateZonePanel =
  document.getElementById("private-zone-panel");

const nextTargetPanel =
  document.getElementById("next-target-panel");

const params =
  new URLSearchParams(window.location.search);

const athleteId = String(
  params.get("athleteId") ||
  params.get("id") ||
  localStorage.getItem("currentAthleteId") ||
  sessionStorage.getItem("currentAthleteId") ||
  ""
)
  .trim()
  .toUpperCase();


const loadBoard = httpsCallable(functions, "getAthleteLeaderboard", { timeout: 20000 });
const manageConsent = httpsCallable(functions, "manageSandmanWideConsent", {timeout: 10000});
let scope = "in-house";
let activeBoardSport = "";
let consentBusy = false;
let requestSequence = 0;

function setScope(next) {
  scope = next;
  localButton?.setAttribute("aria-pressed", String(next === "in-house"));
  wideButton?.setAttribute("aria-pressed", String(next === "sandman-wide"));
}

function hideConsent() {
  if (consentButton) {
    consentButton.hidden = true;
    consentButton.onclick = null;
  }
  if (scopeStatus) scopeStatus.textContent = "";
}

function paintConsent(state, sport, sequence) {
  if (!scopePanel || !scopeStatus || !consentButton || sequence !== requestSequence) return;
  scopePanel.hidden = !state?.enabled;
  hideConsent();
  if (!state?.enabled) return;
  if (scope !== "sandman-wide") {
    scopeStatus.textContent = "Your home location.";
    return;
  }
  const pending = state.state === "pending";
  const active = state.state === "approved";
  const selfApproval = pending && state.canSelfApprove;
  scopeStatus.textContent = active
    ? "Across Sandman locations · " + state.alias
    : selfApproval ? "Share your display alias, rank, Rank XP and placement with opted-in athletes in this sport."
    : pending ? "Awaiting linked guardian approval in Parent → My Athlete."
    : "Compete across Sandman locations in the same sport and journey. Guardian approval is required unless adult status is verified.";
  consentButton.hidden = false;
  consentButton.textContent = active ? "Leave Sandman-wide" : selfApproval ? "Approve and join"
    : pending ? "Cancel request" : state.canSelfApprove ? "Review sharing" : "Request guardian approval";
  consentButton.onclick = async () => {
    if (consentBusy || sequence !== requestSequence || scope !== "sandman-wide" || sport !== activeBoardSport) return;
    consentBusy = true;
    consentButton.disabled = true;
    const action = active || (pending && !selfApproval) ? "revoke" : selfApproval ? "approve" : "request";
    try {
      await manageConsent({athleteId, discipline: sport, action, requestId: state.requestId});
      if (sequence === requestSequence) await refresh();
    } catch {
      if (sequence === requestSequence) scopeStatus.textContent = "Couldn’t save your choice. Try again.";
    } finally {
      consentBusy = false;
      consentButton.disabled = false;
    }
  };
}

async function getConsent(sport) {
  if (!scopePanel || !sport) return null;
  try {
    const {data} = await manageConsent({athleteId, discipline: sport, action: "status"});
    return data;
  } catch {
    return null;
  }
}
let pickerOwner = null;
let enrollmentRequest = null;

const rankOption = (discipline) => "rank:" + discipline;

function rankingRequest(value, requestedDiscipline) {
  return value?.startsWith("rank:")
    ? {mode: "progression", discipline: value.slice(5)}
    : {mode: value || "progression", discipline: requestedDiscipline};
}

function pickerOptions(boardDiscipline, breakdown) {
  const sports = new Set([boardDiscipline, ...(breakdown?.disciplines ?? []).map(row => row.discipline)]
    .map(normalizeDiscipline).filter(Boolean));
  return [
    ...Array.from(sports, sport => [rankOption(sport), disciplineLabel(sport) + " · Rank XP"]),
    ["lifetime", "Lifetime XP"],
    ["strength", "Strength"],
    ["honor", "Honor"],
  ];
}

function renderPicker(boardDiscipline, breakdown, selection) {
  if (!rankModeEl) return;
  const entries = pickerOptions(boardDiscipline, breakdown);
  rankModeEl.replaceChildren(...entries.map(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    return option;
  }));
  rankModeEl.value = entries.some(([value]) => value === selection) ? selection : entries[0][0];
  rankModeEl.disabled = false;
}

function getEnrollment(view, discipline) {
  if (!enrollmentRequest) {
    // The existing ownership-checked lifetime response exposes the athlete’s
    // own sport labels. Ignore its ranking rows for picker discovery.
    const request = loadBoard({athleteId, mode: "lifetime", view, privateView: true, discipline})
      .then(({data}) => data.ownLifetime)
      .catch(() => {
        if (enrollmentRequest === request) enrollmentRequest = null;
        return null;
      });
    enrollmentRequest = request;
  }
  return enrollmentRequest;
}

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function titleCase(value = "") {
  return String(value || "")
    .split("-")
    .filter(Boolean)
    .map((part) =>
      part.charAt(0).toUpperCase() +
      part.slice(1)
    )
    .join(" ");
}

function normalizeDiscipline(value = "") {
  const raw =
    String(value || "")
      .trim()
      .toLowerCase();

  if (
    raw.includes("muay thai") ||
    raw.includes("muay-thai") ||
    raw.includes("muaythai") ||
    raw.includes("kickbox")
  ) {
    return "muay-thai";
  }

  if (
    raw.includes("submission") ||
    raw.includes("grappling")
  ) {
    return "submission-grappling";
  }

  if (
    raw === "mma" ||
    raw.includes("mixed martial")
  ) {
    return "mma";
  }

  if (raw.includes("wrest")) {
    return "wrestling";
  }

  if (raw.includes("box")) {
    return "boxing";
  }

  return raw;
}

function disciplineLabel(value = "") {
  const labels = {
    wrestling: "Wrestling",
    boxing: "Boxing",
    "muay-thai": "Muay Thai",
    mma: "MMA",
    "submission-grappling":
      "Submission Grappling"
  };

  const normalized =
    normalizeDiscipline(value);

  return labels[normalized] ||
    titleCase(normalized) ||
    "Combat";
}

function labelPath(
  programTrack = ""
) {
  if (programTrack === "zero2hero") {
    return "Zero2Hero™";
  }

  if (programTrack === "path2legend") {
    return "Path2Legend™";
  }

  if (programTrack === "quest2mastery") {
    return "Quest2Mastery™";
  }

  return "Sandman Path";
}

function rowHtml(row, rankMode, breakdown = null) {
  const tierLabel = isLifetimeRankMode(rankMode)
    ? RANK_MODE_LABELS[rankMode] || "Lifetime"
    : `${String(row.tier || "").toUpperCase()} ${titleCase(row.rank)}`;
  return `
    <div class="rank-row ${row.isSelf ? "you" : ""}">
      <div class="rank-num">#${Number(row.position)}</div>
      <div class="rank-name">${esc(row.displayName)} ${row.isSelf ? '<span class="you-badge">YOU</span>' : ""}</div>
      <div class="rank-tier">${esc(tierLabel)}</div>
      <div class="rank-stripe">${isLifetimeRankMode(rankMode) || row.stripe == null ? "—" : Number(row.stripe)}</div>
      <div class="rank-xp">${Number(row.score)} XP</div>
      ${breakdown ? lifetimeBreakdownHtml(breakdown) : ""}
    </div>`;
}

function lifetimeBreakdownHtml(breakdown) {
  const disciplineRows = breakdown.disciplines
    .map(({ discipline, xp }) => `
      <div class="lifetime-breakdown-row lifetime-breakdown-discipline">
        <span>${esc(disciplineLabel(discipline))}</span>
        <strong>${Number(xp)} XP</strong>
      </div>
    `)
    .join("");

  const showCombat = breakdown.combatXp > 0 || disciplineRows.length > 0;

  return `
    <div class="lifetime-breakdown" aria-label="Lifetime XP breakdown">
      <div class="lifetime-breakdown-row lifetime-breakdown-total">
        <span>Lifetime XP</span>
        <strong>${Number(breakdown.lifetimeXp)} XP</strong>
      </div>
      ${showCombat ? `
        <div class="lifetime-breakdown-row lifetime-breakdown-combat">
          <span>Combat</span>
          <strong>${Number(breakdown.combatXp)} XP</strong>
        </div>
        ${disciplineRows}
      ` : ""}
      ${breakdown.strengthXp > 0 ? `
        <div class="lifetime-breakdown-row">
          <span>Strength</span>
          <strong>${Number(breakdown.strengthXp)} XP</strong>
        </div>
      ` : ""}
      ${breakdown.honorXp > 0 ? `
        <div class="lifetime-breakdown-row">
          <span>Honor</span>
          <strong>${Number(breakdown.honorXp)} XP</strong>
        </div>
      ` : ""}
    </div>
  `;
}


function boardTitle(board, mode, view) {
  if (isLifetimeRankMode(mode)) return `${RANK_MODE_LABELS[mode]} · Top 8`;
  const discipline = disciplineLabel(board.discipline);
  return `${labelPath(board.programTrack)} · ${discipline} · Rank XP · ${view === "tier"
    ? `${board.tier.toUpperCase()} ${titleCase(board.rank)}` : "Overall"} Top 8`;
}

function showMessage(message) {
  const node = document.createElement("div");
  node.className = "empty";
  node.textContent = message;
  top8ListEl.replaceChildren(node);
}

async function refresh() {
  const sequence = ++requestSequence;
  let selection = rankModeEl?.value || "progression";
  const view = viewModeEl?.value || "tier";
  const privateView = modeToggleEl?.value !== "public";
  hideConsent();
  if (privateZonePanel) privateZonePanel.hidden = !privateView;
  if (nextTargetPanel) nextTargetPanel.hidden = !privateView;
  if (yourZoneEl) yourZoneEl.textContent = "";
  if (nextTargetEl) nextTargetEl.textContent = "";
  if (boardTitleEl) boardTitleEl.textContent = "Top 8";
  showMessage("Loading rankings…");
  try {
    await auth.authStateReady();
    if (sequence !== requestSequence) return;
    if (!auth.currentUser || auth.currentUser.isAnonymous) {
      pickerOwner = null;
      activeBoardSport = "";
      setScope("in-house");
      if (scopePanel) scopePanel.hidden = true;
      enrollmentRequest = null;
      if (rankModeEl) rankModeEl.disabled = true;
      showMessage("Sign in to see the Leaderboard.");
      return;
    }
    if (!athleteId) {
      showMessage("Open Leaderboard from your Athlete Home Base.");
      return;
    }
    const uid = auth.currentUser.uid;
    if (pickerOwner !== uid) {
      pickerOwner = uid;
      activeBoardSport = "";
      setScope("in-house");
      enrollmentRequest = null;
      selection = "progression";
    }
    const {mode, discipline} = rankingRequest(selection, params.get("discipline") || "");
    if (scope === "sandman-wide" && (mode !== "progression" || !privateView)) {
      setScope("in-house");
    }
    const wide = scope === "sandman-wide";
    if (wide) {
      const sport = discipline || activeBoardSport;
      activeBoardSport = sport;
      const state = await getConsent(sport);
      if (sequence !== requestSequence || auth.currentUser?.uid !== uid) return;
      paintConsent(state, sport, sequence);
      if (!state?.enabled || state.state !== "approved") {
        if (scopePanel) scopePanel.hidden = false; // Keep the way back to In-house available.
        showMessage(state?.enabled ? "Join this sport’s Sandman-wide board to view standings." : "Sandman-wide is unavailable. In-house is still available.");
        return;
      }
    }
    const [{data}, breakdown] = await Promise.all([
      loadBoard(wide
        ? {athleteId, mode, view, privateView: true, discipline: activeBoardSport, scope: "sandman-wide"}
        : {athleteId, mode, view, privateView, discipline}),
      getEnrollment(view, discipline),
    ]);
    if (sequence !== requestSequence || auth.currentUser?.uid !== uid) return;
    renderPicker(data.board.discipline, breakdown,
      mode === "progression" && data.board.discipline ? rankOption(data.board.discipline) : selection);
    activeBoardSport = data.board.discipline;
    if (!wide) void getConsent(activeBoardSport).then(state => paintConsent(state, activeBoardSport, sequence));
    if (boardTitleEl) boardTitleEl.textContent = (wide ? "Sandman-wide · " : "") + boardTitle(data.board, mode, view);
    if (data.top.length) top8ListEl.innerHTML = data.top.map(row => rowHtml(row, mode)).join("");
    else showMessage("No rankings yet.");
    if (privateView && yourZoneEl) {
      yourZoneEl.innerHTML = data.zone.length
        ? data.zone.map(row => rowHtml(row, mode, row.isSelf ? data.ownLifetime : null)).join("")
        : '<div class="empty">You are not ranked in this board yet.</div>';
    }
    if (privateView && nextTargetEl) {
      const target = data.target;
      nextTargetEl.innerHTML = target.kind === "next"
        ? `<div>${esc(target.displayName)}</div><div>#${Number(target.position)}</div><div>+${Number(target.xp)} XP</div>`
        : `<div class="empty">${target.kind === "first" ? "You're #1" : "No target yet."}</div>`;
    }
  } catch (error) {
    if (sequence !== requestSequence) return;
    const code = error?.code;
    if (scope === "sandman-wide" && code === "functions/permission-denied") {
      showMessage("Sandman-wide approval changed. Return to In-house or reload.");
      return;
    }
    showMessage(code === "functions/failed-precondition" ? "Your Leaderboard group hasn’t been assigned. Check with your coach."
      : code === "functions/permission-denied" ? "Leaderboard isn’t available for this athlete."
      : "Leaderboard unavailable. Reload to try again.");
  }
}

function start() {
  localButton?.addEventListener("click", () => {
    setScope("in-house");
    void refresh();
  });
  wideButton?.addEventListener("click", () => {
    if (!activeBoardSport || !rankModeEl) return;
    rankModeEl.value = rankOption(activeBoardSport);
    if (!rankModeEl.value) return;
    if (modeToggleEl) modeToggleEl.value = "private";
    setScope("sandman-wide");
    void refresh();
  });
  // Preserve the original default of the athlete's own tier on entry.
  if (viewModeEl) viewModeEl.value = "tier";
  for (const control of [viewModeEl, modeToggleEl, rankModeEl]) control?.addEventListener("change", refresh);
  void refresh();
}

if (top8ListEl) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, {once:true});
  else start();
}
