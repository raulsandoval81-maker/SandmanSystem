import {
  functions,
  httpsCallable
} from "/assets/js/firebase-init.js";

const updatesList =
  document.getElementById("updates-list");

import { publishAttention } from "/assets/js/member-attention-badges.js";
const unreadCountEl =
  document.getElementById("unread-count");

const moreWrap =
  document.getElementById("updates-more-wrap");

const moreBtn =
  document.getElementById("updates-more-btn");

const getParentInboxCall =
  httpsCallable(functions, "getParentInbox");

const markParentInboxReadCall =
  httpsCallable(functions, "markParentInboxRead");

const INITIAL_VISIBLE = 3;
const athlete=document.querySelector("#athlete-filter");
const unread=document.querySelector("#only-unread");
const milestone=document.querySelector("#milestones");
const all=document.querySelector("#read-all");
const key=item=>item.athleteId || item.athleteUid || getAthleteLabel(item);
const filtered=()=>currentItems.filter(item=>
  (!athlete.value || key(item)===athlete.value) &&
  (!unread.checked || !item.read) &&
  (!milestone.checked || ["XP_MILESTONE","TEST_PASSED","PROMOTED","TESTING_ELIGIBLE"].includes(item.type)));
for(const filter of [athlete,unread,milestone]) filter.onchange=()=>{showAll=false;renderFeed();};
all.onclick=async()=>{
  all.disabled=true;
  const ids=filtered().filter(item=>!item.read).map(item=>item.id);
  try {
    while(ids.length) await markParentInboxReadCall({messageIds:ids.splice(0,400)});
  } catch { alert("Some updates could not be marked read."); }
  finally { await init(); }
};

let currentItems = [];
let showAll = false;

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
  COACH_NOTE: "📝 Coach Note",
  ATTENDANCE_LOGGED: "✅ Attendance Recorded",
  DAILY_GRIND_LOGGED: "📣 Daily Grind Logged",
  XP_MILESTONE: "⭐ XP Milestone • Stripe Earned",

  TEMPLE_ENTERED: "🛕 Temple Watch",
  TESTING_ELIGIBLE: "🎯 Testing Eligible",
  TEST_SCHEDULED: "📋 Testing Scheduled",
  TEST_DAY: "🥋 Test Day",
  TEST_STARTED: "🟡 Testing Started",

  TEST_PASSED: "🏆 Testing Passed",
  COOLDOWN_STARTED: "🙏 Gratitude Window • 5-Day Cooldown",
  PROMOTED: "⬆️ Promotion Earned",

  TEST_FAILED: "🛠 Additional Preparation Required",
  TEST_FREEZE: "🧊 Progress Freeze",
  PREPARATION_WINDOW: "⏳ Preparation Window • 5-Day Minimum",
  RETEST_READY: "🔁 Retest Ready",

  DECAY_WARNING: "⚠️ Decay Warning",
  DECAY_POINTS: "⬇️ Decay Points",
  PROGRAM_FROZEN: "🧊 Program Frozen",

  MINOR_INFRACTION: "⚠️ Minor Infraction",
  SEMI_MAJOR_INFRACTION: "🚨 Semi-Major Infraction",
  MAJOR_INFRACTION: "🛑 Major Infraction"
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

    return date.toLocaleDateString(
      undefined,
      {
        month: "short",
        day: "numeric",
        year: "numeric"
      }
    );
  } catch {
    return "";
  }
}

function renderMessage(
  item,
  index
) {

  const displayType =
    labels[item.type] ||
    "📣 Parent Update";

  const athleteLabel =
    getAthleteLabel(item);

  const created =
    formatDate(item.createdAt);

  const openByDefault = false;

  return `
    <details
      class="parent-update-row"
      data-message-id="${esc(item.id)}"
      ${openByDefault ? "open" : ""}
    >
      <summary class="parent-update-summary">
        <span class="update-summary-main">
          <span class="update-summary-athlete">
            ${esc(athleteLabel)}
          </span>

          <span class="update-summary-title">
            ${item.read?"":"● Unread · "}${esc(displayType)}
          </span>

          <span class="update-summary-date">
            ${esc(created)}
          </span>
        </span>

        <span class="update-summary-side">

          <span
            class="update-chevron"
            aria-hidden="true"
          >
            ›
          </span>
        </span>
      </summary>

      <div class="update-detail">
        <h3>
          ${esc(item.title || "Update")}
        </h3>

        <p>
          ${esc(item.message || "")}
        </p>
        ${item.read!==true?`<button type="button" class="btn mark-read-btn" data-message-id="${esc(item.id)}">Mark as read</button>`:""}

        ${
          item.note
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
  publishAttention("updates",count);
  if (!unreadCountEl) return;
  unreadCountEl.style.display = count>0?"":"none";
  unreadCountEl.textContent = count>0?`${count} unread updates`:"";
}

function renderFeed() {
  if (!updatesList) return;

  const rows=filtered();
  all.disabled=!rows.some(item=>!item.read);
  const visible=showAll?rows:rows.slice(0,INITIAL_VISIBLE);

  if (!visible.length) {
    updatesList.innerHTML =
      "<p>No updates available.</p>";

    if (moreWrap) {
      moreWrap.hidden = true;
    }

    return;
  }

  updatesList.innerHTML =
    visible
      .map(renderMessage)
      .join("");

  document
    .querySelectorAll(
      ".mark-read-btn"
    )
    .forEach((button) => {
      button.addEventListener(
        "click",
        async (event) => {
          event.preventDefault();
          event.stopPropagation();

          await markRead(
            button.dataset.messageId
          );
        }
      );
    });

  if (moreWrap && moreBtn) {
    const hasMore =
      rows.length >
      INITIAL_VISIBLE;

    moreWrap.hidden =
      !hasMore;

    if (hasMore) {
      const remaining =
        Math.max(
          0,
          rows.length -
          INITIAL_VISIBLE
        );

      moreBtn.textContent =
        showAll
          ? "Show Less"
          : `Show ${remaining} More`;
    }
  }
}

async function markRead(messageId) {
  if (!messageId) return;

  try {
    await markParentInboxReadCall({
      messageId
    });

    await init();
  } catch (err) {
    console.error(err);
    alert(
      "Unable to mark update as read."
    );
  }
}

async function init() {
  try {
    const result =
      await getParentInboxCall({});

    currentItems=Array.isArray(result.data?.items)?result.data.items:[];
    const selected=athlete.value;
    athlete.length=1;
    for(const [id,label] of new Map(currentItems.map(item=>[key(item),getAthleteLabel(item)])))
      athlete.add(new Option(label,id));
    athlete.value=selected;
    if(athlete.selectedIndex<0) athlete.selectedIndex=0;

    renderUnreadCount(Number(result.data?.unreadCount)||0);

    renderFeed();
  } catch (err) {
    console.error(err);

    currentItems = [];

    updatesList.innerHTML =
      "<p>Unable to load updates.</p>";

    if (moreWrap) {
      moreWrap.hidden = true;
    }
  }
}

moreBtn?.addEventListener(
  "click",
  () => {
    showAll = !showAll;
    renderFeed();
  }
);

init();
