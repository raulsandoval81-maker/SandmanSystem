import { publishAttention } from "/assets/js/member-attention-badges.js";
// ----------------------------------------------------------
// /communications/coach/hub.js
//
// Coach Communication Hub
//
// Reads established parent-athlete threads from:
//   paraThreads/{athleteUid}
//
// Join and trial requests remain in:
//   paraParentInbox
//
// Features:
// - Unread threads
// - Recent active threads
// - Open thread by athlete ID
// - Discipline labels
// - Closed and email-escalated threads grouped in Archive; deleted threads remain excluded by the callable
// - Client-side sorting avoids composite-index dependency
// ----------------------------------------------------------

import { functions,httpsCallable } from "/assets/js/firebase-init-para.js";
import { requireCoach } from "/assets/js/coach-guard.js";

const coachAccess = await requireCoach();

/* =========================
   CONFIG
========================= */



const UNREAD_LIMIT = 8;
const RECENT_LIMIT = 8;

/* =========================
   DOM
========================= */

const openIdEl =
  document.getElementById("open-id");

const btnOpen =
  document.getElementById("btn-open");

const statusEl =
  document.getElementById("status");

const listEl =
  document.getElementById("list");

const status2El =
  document.getElementById("status2");

const list2El =
  document.getElementById("list2");

/* =========================
   STATE
========================= */

let threadRows = [];

// The existing callable authorizes and returns thread status. Archive is a
// presentation grouping only. Unread counts still include archived threads.
const isArchivedThread = row => ["resolved", "closed", "email"].includes(row.data.status);

/* =========================
   HELPERS
========================= */

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function dateFromValue(value) {
  if (!value) return null;

  try {
    if (
      typeof value.toDate === "function"
    ) {
      return value.toDate();
    }

    const date =
      new Date(value);

    return Number.isNaN(
      date.getTime()
    )
      ? null
      : date;
  } catch {
    return null;
  }
}

function safeDate(value) {
  const date =
    dateFromValue(value);

  return date
    ? date.toLocaleString()
    : "";
}

function timestampValue(value) {
  const date =
    dateFromValue(value);

  return date
    ? date.getTime()
    : 0;
}

function normalizeDiscipline(
  value = ""
) {
  const raw =
    String(value || "")
      .trim()
      .toLowerCase();

  if (raw.includes("kickbox")) {
    return "kickboxing";
  }

  if (raw.includes("wrest")) {
    return "wrestling";
  }

  if (
    raw === "mma" ||
    raw.includes("mixed martial")
  ) {
    return "mma";
  }

  if (
    raw.includes("submission") ||
    raw.includes("grappling")
  ) {
    return "submission-grappling";
  }

  if (raw.includes("box")) {
    return "boxing";
  }

  return raw;
}

function disciplineLabel(
  value = ""
) {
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

  if (labels[normalized]) {
    return labels[normalized];
  }

  if (!normalized) {
    return "General";
  }

  return normalized
    .split("-")
    .filter(Boolean)
    .map(
      (part) =>
        part.charAt(0).toUpperCase() +
        part.slice(1)
    )
    .join(" ");
}

function getThreadTime(data = {}) {
  return (
    data.lastReplyAt ||
    data.updatedAt ||
    data.createdAt ||
    null
  );
}

function threadHref(id) {
  return (
    `/communications/coach/coach-thread.html` +
    `?athleteUid=${encodeURIComponent(id)}`
  );
}

function isVisibleThread(
  data = {}
) {
  return (
    data.archived !== true &&
    data.deleted !== true
  );
}

/* =========================
   CARD
========================= */

function makeCard(
  id,
  data = {},
  {
    unread = false
  } = {}
) {
  const athleteName =
    data.athleteName ||
    data.publicName ||
    data.fullName ||
    id;

  const parentName =
    data.parentName ||
    data.guardianName ||
    data.familyName ||
    "Parent/Guardian";

  const subject =
    data.subject ||
    `${athleteName} Family Thread`;

  const body =
    data.lastBody ||
    data.preview ||
    "No message preview.";

  const when =
    safeDate(
      getThreadTime(data)
    );

  const discipline =
    disciplineLabel(
      data.discipline ||
      data.primaryDiscipline ||
      data.sport ||
      data.art ||
      ""
    );

  const lastSender =
    String(
      data.lastSender ||
      data.lastReplyFrom ||
      ""
    )
      .trim()
      .toLowerCase();

  const senderLabel =
    lastSender === "coach"
      ? "Coach replied"
      : lastSender === "parent"
        ? "Parent replied"
        : "";

  return `
    <a
      class="card"
      href="${threadHref(id)}"
    >
      <div class="title">
        ${esc(subject)}
        ${isArchivedThread({data}) ? `<span class="pill">${data.status === "email" ? "Continued by email" : "Closed"}</span>` : ""}

        ${
          unread
            ? `
              <span class="pill unread">
                UNREAD
              </span>
            `
            : ""
        }
      </div>

      <div class="sub">
        ${esc(parentName)}
        ·
        ${esc(athleteName)}
        ·
        ${esc(discipline)}

        ${
          senderLabel
            ? ` · ${esc(senderLabel)}`
            : ""
        }

        ${
          when
            ? ` · ${esc(when)}`
            : ""
        }
      </div>

      <div class="body">
        ${esc(body)}
      </div>
    </a>
  `;
}

/* =========================
   LOAD SOURCE
========================= */

async function loadThreads() {
  const result = await httpsCallable(functions,"quickMessages")({action:"list"});
  threadRows = result.data.threads.filter(t=>t.role==="coach")
    .sort((a,b)=>b.updatedAt-a.updatedAt)
    .map(t=>({id:t.id,data:{...t,coachHasUnread:t.unread,parentName:t.mode==="teen"?"Teen · Guardian visible":t.mode==="adult"?"Adult":"Parent/Guardian"}}));
}

function renderUnread() {
  if (
    !statusEl ||
    !listEl
  ) {
    return;
  }

  const unreadRows =
    threadRows
      .filter(
        (row) =>
          !isArchivedThread(row) && row.data.coachHasUnread === true
      )
      .slice(0, UNREAD_LIMIT);

  if (!unreadRows.length) {
    statusEl.textContent =
      "No unread active conversations.";

    listEl.innerHTML = "";

    return;
  }

  statusEl.textContent = "";

  listEl.innerHTML =
    unreadRows
      .map((row) =>
        makeCard(
          row.id,
          row.data,
          {
            unread: true
          }
        )
      )
      .join("");
}

/* =========================
   RECENT
========================= */

function renderRecent() {
  if (
    !status2El ||
    !list2El
  ) {
    return;
  }

  const displayedUnread = new Set(
    threadRows.filter(row => !isArchivedThread(row) && row.data.coachHasUnread === true)
      .slice(0, UNREAD_LIMIT).map(row => row.id)
  );
  const recentRows = threadRows.filter(row => !isArchivedThread(row) && !displayedUnread.has(row.id))
    .slice(0, RECENT_LIMIT);

  if (!recentRows.length) {
    status2El.textContent =
      "No additional recent conversations.";

    list2El.innerHTML = "";

    return;
  }

  status2El.textContent = "";

  list2El.innerHTML =
    recentRows
      .map((row) =>
        makeCard(
          row.id,
          row.data,
          {
            unread:
              row.data.coachHasUnread ===
              true
          }
        )
      )
      .join("");
}

function renderArchive() {
  const panel = document.getElementById("conversation-archive");
  const summary = document.getElementById("archive-summary");
  const status = document.getElementById("archive-status");
  const list = document.getElementById("archive-list");
  if (!panel || !summary || !status || !list) return;
  const rows = threadRows.filter(isArchivedThread);
  const unread = rows.filter(row => row.data.coachHasUnread === true).length;
  summary.textContent = "Archive · " + rows.length + (unread ? " · " + unread + " unread" : "");
  // Keep unread history discoverable without clearing its server-side flags.
  if (unread) panel.open = true;
  status.textContent = rows.length ? "" : "No archived conversations.";
  list.innerHTML = rows.map(row => makeCard(row.id, row.data, {unread: row.data.coachHasUnread === true})).join("");
}

/* =========================
   BOOT
========================= */

async function loadHub() {
  if (statusEl) {
    statusEl.textContent =
      "Loading…";
  }

  if (status2El) {
    status2El.textContent =
      "Loading…";
  }

  if (listEl) {
    listEl.innerHTML = "";
  }

  if (list2El) {
    list2El.innerHTML = "";
  }

  try {
    await loadThreads();
    publishAttention("messages",threadRows.filter(row=>row.data.coachHasUnread).length);

    renderUnread();
    renderRecent();
    renderArchive();
  } catch (error) {
    console.error(
      "[coach-hub] thread load failed:",
      error
    );

    if (statusEl) {
      statusEl.textContent =
        "Failed to load unread threads.";
    }

    if (status2El) {
      status2El.textContent =
        "Failed to load recent threads.";
    }
    const archiveStatus = document.getElementById("archive-status");
    if (archiveStatus) archiveStatus.textContent = "Failed to load archived conversations.";
  }
}

/* =========================
   OPEN BY ATHLETE ID
========================= */

function openThreadById() {
  const id =
    String(
      openIdEl?.value || ""
    )
      .trim()
      .toUpperCase();

  if (!id) return;

  window.location.href =
    threadHref(threadRows.find(row=>row.data.athleteUid===id)?.id || id);
}

btnOpen?.addEventListener(
  "click",
  openThreadById
);

openIdEl?.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Enter") {
      return;
    }

    event.preventDefault();
    openThreadById();
  }
);

await loadHub();

// Refresh the authoritative unread count when returning from a thread.
// Avoid hundreds of persistent per-athlete Firestore listeners.
let refreshing = false;
let lastRefreshAt = Date.now();
async function refreshOnReturn() {
  if (refreshing || document.visibilityState === "hidden") return;
  if (Date.now() - lastRefreshAt < 1500) return;
  refreshing = true;
  try {
    await loadHub();
  } finally {
    lastRefreshAt = Date.now();
    refreshing = false;
  }
}
window.addEventListener("focus", () => { void refreshOnReturn(); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void refreshOnReturn();
});
