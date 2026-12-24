import {loadNotices,bindNotices,refreshOnReturn} from "/assets/js/notice-attention.js";
// /communications/parent/announcements-feed.js
// ------------------------------------------------------------
// Parent Announcements Feed
//
// Reads:
//   paraAnnouncements
//
// Audience:
//   all | parents
//
// Scope:
//   all
//   discipline
//
// Discipline is resolved from the linked athlete so parents only
// see announcements relevant to that athlete's program.
// ------------------------------------------------------------

import { functions,httpsCallable,ensureSignedIn } from "/assets/js/firebase-init-para.js";

import {
  esc,
  safeDate,
  getAnnIcon,
  scopeLabel
} from "/communications/shared/announcements-ui.js";

await ensureSignedIn();

/* =========================
   CONFIG
========================= */




/* =========================
   DOM
========================= */

const feedEl =
  document.getElementById("feed");

const emptyEl =
  document.getElementById("empty");

const bulletinMoreWrap =
  document.getElementById(
    "bulletin-more-wrap"
  );

const bulletinMoreBtn =
  document.getElementById(
    "bulletin-more-btn"
  );

const scopeLabelEl =
  document.getElementById(
    "announcement-scope"
  );
const getMyAthleteCall =
  httpsCallable(functions, "getMyAthlete");
/* =========================
   STATE
========================= */

let currentAthleteUid = "";
let currentDiscipline = "";

let currentAnnouncements = [];
let showAllAnnouncements = false;

const INITIAL_VISIBLE = 3;

/* =========================
   HELPERS
========================= */

function showError(message) {
  if (feedEl) {
    feedEl.innerHTML = `
      <div
        class="card"
        style="opacity:.75;"
      >
        ${escapeHtml(message)}
      </div>
    `;
  }

  if (emptyEl) {
    emptyEl.style.display = "none";
  }
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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

  return (
    labels[normalized] ||
    "All Disciplines"
  );
}

function getRequestedAthleteUid() {
  const params =
    new URLSearchParams(
      window.location.search
    );

  return String(
    params.get("athleteUid") ||
    params.get("id") ||
    localStorage.getItem(
      "currentAthleteId"
    ) ||
    sessionStorage.getItem(
      "currentAthleteId"
    ) ||
    ""
  )
    .trim()
    .toUpperCase();
}

function getAthleteDiscipline(
  athlete = {}
) {
  return normalizeDiscipline(
    athlete.activeDiscipline ||
    athlete.primaryDiscipline ||
    athlete.discipline ||
    athlete.sport ||
    athlete.art ||
    athlete.programInterest ||
    athlete.trackDiscipline ||
    ""
  );
}

/* =========================
   ATHLETE RESOLUTION
========================= */

async function resolveLinkedAthlete() {
  const result =
    await getMyAthleteCall({});

  const data =
    result?.data || {};

  if (
    data.ok !== true ||
    data.linked !== true
  ) {
    return null;
  }

  const athletes =
    Array.isArray(data.athletes)
      ? data.athletes
      : [];

  const requestedAthleteUid =
    getRequestedAthleteUid();

  let athlete = null;

  if (requestedAthleteUid) {
    athlete = athletes.find((item) => {
      const uid =
        String(
          item.athleteUid ||
          item.id ||
          item.uid ||
          ""
        )
          .trim()
          .toUpperCase();

      return (
        uid ===
        requestedAthleteUid
      );
    });
  }

  if (!athlete) {
    athlete =
      data.athlete ||
      athletes[0] ||
      null;
  }

  if (!athlete) {
    return null;
  }

  const athleteUid =
    String(
      athlete.athleteUid ||
      athlete.id ||
      athlete.uid ||
      requestedAthleteUid ||
      ""
    )
      .trim()
      .toUpperCase();

  if (!athleteUid) {
    return null;
  }

  return {
    ...athlete,
    athleteUid
  };
}

/* =========================
   ANNOUNCEMENT FILTER
========================= */

function compactDate(timestamp) {
  const raw = safeDate(timestamp);
  if (!raw) return "";

  try {
    const date =
      typeof timestamp?.toDate === "function"
        ? timestamp.toDate()
        : new Date(timestamp);

    if (
      !(date instanceof Date) ||
      Number.isNaN(date.getTime())
    ) {
      return raw;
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
    return raw;
  }
}

function renderBulletinItem(
  item = {},
  index = 0
) {
  const pinned =
    item.pinned === true;

  const icon =
    getAnnIcon(item);

  const scope =
    scopeLabel(item);

  const category =
    String(
      item.category || ""
    ).trim();

  const date =
    compactDate(
      item.createdAt
    );



  return `
    <details
      class="bulletin-row ${pinned ? "pinned" : ""}"
      data-notice="${esc(item.id)}"
    >
      <summary class="bulletin-summary">
        <span class="bulletin-summary-main">
          <span class="bulletin-title">
            <span>${esc(icon)}</span>
            <span>
              ${esc(
                item.title ||
                "Announcement"
              )}
            </span>
          </span>

          <span class="bulletin-meta">
            ${
              category
                ? `<span>${esc(category)}</span>`
                : ""
            }

            <span>
              ${esc(scope)}
            </span>

            ${
              date
                ? `<span>${esc(date)}</span>`
                : ""
            }
          </span>
        </span>

        <span
          style="
            display:flex;
            align-items:center;
            gap:8px;
          "
        >
          ${
            pinned
              ? `
                <span class="bulletin-pin">
                  Important
                </span>
              `
              : ""
          }

          <span
            class="bulletin-chevron"
            aria-hidden="true"
          >
            ›
          </span>
        </span>
      </summary>

      <div class="bulletin-detail">
        <p class="bulletin-message">
          ${esc(
            item.message || ""
          )}
        </p>
      </div>
    </details>
  `;
}

function renderBulletinFeed() {
  if (!feedEl) return;

  const active=[], archive=[], pinned=[];
  for(const post of currentAnnouncements){
    const expiry=post.expiresAt?.toMillis?.() || Date.parse(post.expiresAt);
    if(post.archived || post.active===false || expiry<=Date.now()) archive.push({...post,pinned:false});
    else (post.pinned?pinned:active).push(post);
  }
  const olderActive=active.splice(INITIAL_VISIBLE);
  archive.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  const group=(title,items)=>items.length?"<h2>"+title+"</h2>"+items.map(renderBulletinItem).join(""):"";
  feedEl.innerHTML=group("Pinned notices",pinned)+group("Latest posts",active)+
    (showAllAnnouncements?group("Older active posts",olderActive)+group("Archive",archive):"");
  bindNotices(feedEl,currentAnnouncements,"parent",currentAthleteUid);
  bulletinMoreWrap.hidden=!(archive.length+olderActive.length);
  bulletinMoreBtn.textContent=showAllAnnouncements?"Show less":"View more / archive ("+(archive.length+olderActive.length)+")";
}

bulletinMoreBtn?.addEventListener(
  "click",
  () => {
    showAllAnnouncements =
      !showAllAnnouncements;

    renderBulletinFeed();
  }
);

/* =========================
   FEED
========================= */

async function startFeed(){
  currentAnnouncements=await loadNotices("parent",currentAthleteUid,{root:feedEl,renderOlder:rows=>{
    currentAnnouncements=rows;
    showAllAnnouncements=true;
    emptyEl.style.display=rows.length?"none":"block";
    renderBulletinFeed();
  }});
  emptyEl.style.display=currentAnnouncements.length?"none":"block";
  renderBulletinFeed();
}

async function boot() {
  try {
    const athlete =
      await resolveLinkedAthlete();

    if (!athlete?.athleteUid) {
      showError(
        "No athlete is linked to this parent account."
      );

      return;
    }

    currentAthleteUid =
      String(
        athlete.athleteUid || ""
      )
        .trim()
        .toUpperCase();

    currentDiscipline =
      getAthleteDiscipline(
        athlete
      );

    localStorage.setItem(
      "currentAthleteId",
      currentAthleteUid
    );

    if (scopeLabelEl) {
      scopeLabelEl.textContent =
        currentDiscipline
          ? `For ${disciplineLabel(currentDiscipline)}`
          : "For your family";
    }

    await startFeed();
    refreshOnReturn(()=>startFeed().catch(()=>showError("Unable to refresh notices.")));
  } catch (error) {
    console.error(
      "[parent announcements] boot failed:",
      error
    );

    showError(
      error?.message ||
      "Unable to load announcements."
    );
  }
}

await boot();