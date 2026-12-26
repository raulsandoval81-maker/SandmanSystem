import { notifyRead, refreshOnReturn } from "/assets/js/notice-attention.js";
import { functions, httpsCallable } from "/assets/js/firebase-init.js";

const updatesList = document.getElementById("updates-list");

import { publishAttention } from "/assets/js/member-attention-badges.js";
const unreadCountEl = document.getElementById("unread-count");

const moreWrap = document.getElementById("updates-more-wrap");

const moreBtn = document.getElementById("updates-more-btn");

const getParentInboxCall = httpsCallable(functions, "getParentInbox");

const markParentInboxReadCall = httpsCallable(functions, "markParentInboxRead");

const athlete = document.querySelector("#athlete-filter");
const unread = document.querySelector("#only-unread");
const milestone = document.querySelector("#milestones");
const all = document.querySelector("#read-all");
const archive = document.querySelector("#archive-updates");
const recent = document.querySelector("#recent-updates");
const filters = () => ({
  athleteId: athlete.value,
  unread: unread.checked,
  milestone: milestone.checked,
  archive: archive.checked,
  surface: "updates",
});
let next = null,
  version = 0,
  count = 0,
  filteredCount = 0;
archive.onchange = () => { if(archive.checked) unread.checked=false; unread.disabled=archive.checked; load(); };
if (recent) recent.onchange = archive.onchange;
const menu = document.querySelector(".feed-menu");
function closeMenu() {
  menu.open = false;
  menu.querySelector("summary").focus();
}
menu.onchange = closeMenu;
menu.onkeydown = event => { if (event.key === "Escape") closeMenu(); };
document.addEventListener("click",event => { if (!menu.contains(event.target)) menu.open = false; });
for (const filter of [athlete, unread, milestone])
  filter.onchange = () => load();
all.onclick = async () => {
  closeMenu();
  all.disabled = true;
  const query = filters();
  if(query.archive)return;
  try {
    let after = null;
    do {
      const { data } = await getParentInboxCall({
        ...query,
        bulk: true,
        after,
      });
      if (data.messageIds.length)
        await markParentInboxReadCall({ messageIds: data.messageIds });
      after = data.next;
    } while (after);
    notifyRead();
  } catch {
    alert("Some updates could not be marked read.");
  } finally {
    await load();
  }
};

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const labels = {
  TEEN_MESSAGE: "Teen conversation",
  COACH_NOTE: "Coach Note",
  ATTENDANCE_LOGGED: "Attendance Recorded",
  DAILY_GRIND_LOGGED: "Daily Grind Logged",
  XP_MILESTONE: "XP Milestone • Stripe Earned",

  TEMPLE_ENTERED: "Temple Watch",
  TESTING_ELIGIBLE: "Testing Eligible",
  TEST_SCHEDULED: "Testing Scheduled",
  TEST_DAY: "Test Day",
  TEST_STARTED: "Testing Started",

  TEST_PASSED: "Testing Passed",
  COOLDOWN_STARTED: "Gratitude Window • 5-Day Cooldown",
  PROMOTED: "Promotion Earned",

  TEST_FAILED: "Additional Preparation Required",
  TEST_FREEZE: "Progress Freeze",
  PREPARATION_WINDOW: "Preparation Window • 5-Day Minimum",
  RETEST_READY: "Retest Ready",

  DECAY_WARNING: "Decay Warning",
  DECAY_POINTS: "Decay Points",
  PROGRAM_FROZEN: "Program Frozen",

  MINOR_INFRACTION: "Minor Infraction",
  SEMI_MAJOR_INFRACTION: "Semi-Major Infraction",
  MAJOR_INFRACTION: "Major Infraction",
};

function getAthleteLabel(item = {}) {
  return (
    item.athleteName ||
    item.publicName ||
    item.athleteId ||
    item.athleteUid ||
    "Athlete"
  );
}

function formatDate(value) {
  if (!value) return "";

  try {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

// Same categories as the existing inbox milestone filter.
const milestones = new Set([
  "XP_MILESTONE", "TEST_PASSED", "PROMOTED", "TESTING_ELIGIBLE", "TEMPLE_ENTERED",
  "TEST_SCHEDULED", "TEST_DAY", "TEST_STARTED", "COOLDOWN_STARTED", "TEST_FAILED",
  "TEST_FREEZE", "RETEST_READY",
]);
function renderMessage(item) {
  const star = milestones.has(item.type);
  const tone = star ? "milestone" :
    ["ATTENDANCE_LOGGED", "DAILY_GRIND_LOGGED"].includes(item.type) ? "practice" :
    ["COACH_NOTE", "TEEN_MESSAGE"].includes(item.type) ? "coach" : "program";
  const created = formatDate(item.createdAt);
  const time = created ? new Date(item.createdAt).toLocaleTimeString(undefined, {hour:"numeric",minute:"2-digit"}) : "";
  return `
    <details class="parent-update-row ${tone}" data-message-id="${esc(item.id)}">
      <summary class="parent-update-summary">
        <span class="update-marker" aria-hidden="true">${star ? "★" : ""}</span>
        <span class="update-summary-main">
          <strong>${esc(Object.hasOwn(labels,item.type) ? labels[item.type] : "Parent Update")}</strong>
          <span>${esc(getAthleteLabel(item))}</span>
        </span>
        <span class="update-side">
          ${item.read || item.archived ? "" : '<span class="unread-flag" role="img" aria-label="Unread"></span>'}
          ${esc(time)}
          <span class="update-chevron" aria-hidden="true">›</span>
        </span>
      </summary>
      <div class="update-detail">
        <h3>
          ${esc(item.title || "Update")}
        </h3>

        <p>
          ${esc(item.message || "")}
        </p>
        ${item.read !== true && !item.archived ? `<button type="button" class="btn mark-read-btn" data-message-id="${esc(item.id)}">Mark as read</button>` : ""}

        ${
          item.note && item.note !== item.message
            ? `
              <div class="update-note">
                <strong>Coach Note:</strong><br>
                ${esc(item.note)}
              </div>
            `
            : ""
        }
      </div>
    </details>
  `;
}

function renderUnreadCount(count) {
  publishAttention("updates", count);
  if (!unreadCountEl) return;
  unreadCountEl.style.display = count > 0 ? "" : "none";
  unreadCountEl.textContent =
    count > 0 ? `${count} unread update${count === 1 ? "" : "s"}` : "";
}

function setCount(total, matching) {
  count = total;
  filteredCount = matching;
  renderUnreadCount(total);
  all.disabled = archive.checked || matching === 0;
}

function bindRow(row) {
  const button = row.querySelector(".mark-read-btn");
  if (!button) return;
  async function read() {
    if (button.disabled) return;
    button.disabled = true;
    const flag = row.querySelector(".unread-flag");
    flag.hidden = true;
    setCount(Math.max(0, count - 1), Math.max(0, filteredCount - 1));
    try {
      const { data } = await markParentInboxReadCall({
        messageId: row.dataset.messageId,
      });
      flag.remove();
      button.remove();
      notifyRead();
      if (!data.changed) await load();
    } catch {
      flag.hidden = false;
      button.disabled = false;
      button.textContent = "Retry marking as read";
      setCount(count + 1, filteredCount + 1);
    }
  }
  row.ontoggle = () => {
    if (row.open) void read();
    else if (unread.checked && !button.isConnected) {
      const day = row.parentElement;
      row.remove();
      if (!day.querySelector("details")) day.remove();
    }
  };
  button.onclick = read;
}

async function load(append = false) {
  const ticket = ++version;
  moreBtn.disabled = true;
  try {
    const { data } = await getParentInboxCall({
      ...filters(),
      after: append ? next : null,
    });
    if (ticket !== version) return;
    if (!append) {
      updatesList.replaceChildren();
      const selected = athlete.value;
      athlete.length = 1;
      for (const [id, label] of data.athletes)
        athlete.add(new Option(label, id));
      athlete.value = selected;
      if (athlete.selectedIndex < 0) athlete.selectedIndex = 0;
    }
    setCount(data.unreadCount, data.filteredUnread);
    athlete.hidden = athlete.options.length <= 2;
    document.querySelector("#period-title").textContent = archive.checked ? "Archive" : "Recent Updates";
    for (const item of data.items) {
      const date = formatDate(item.createdAt) || "Undated";
      let day = updatesList.lastElementChild;
      if (day?.dataset.date !== date) {
        day = document.createElement("div");
        day.className = "update-day";
        day.dataset.date = date;
        const heading = document.createElement("h3");
        heading.textContent = date;
        day.append(heading);
        updatesList.append(day);
      }
      day.insertAdjacentHTML("beforeend", renderMessage(item));
      bindRow(day.lastElementChild);
    }
    if (!updatesList.childElementCount)
      updatesList.textContent = archive.checked ? "No archived updates." : "No recent updates.";
    next = data.next;
    moreWrap.hidden = !next;
    moreBtn.textContent = "Show more";
  } catch {
    if (ticket !== version) return;
    updatesList.textContent = "Unable to load updates.";
    moreWrap.hidden = true;
    setCount(0, 0);
  } finally {
    if (ticket === version) moreBtn.disabled = false;
  }
}
moreBtn.onclick = () => load(true);
refreshOnReturn(() => load());
load();
