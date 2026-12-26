import { academyNoticeExpiry } from "/assets/js/schedule-notice-date.js";
import { requireCoach } from "/assets/js/coach-guard.js";
import { esc, sortPinnedThenNewest } from "../shared/announcements-ui.js";
import { audience } from "../shared/bulletin-board.js";
import {
  targets,
  request,
  moderation,
  bindModerator,
} from "./bulletin-console.js";

await requireCoach();
const publish = await targets("bc");
const categoryEl = document.getElementById("bc-category");

const titleEl = document.getElementById("bc-title");

const messageEl = document.getElementById("bc-message");

const audTypeEl = document.getElementById("bc-audience-type");

const scopeEl = document.getElementById("bc-scope");

const disciplineEl = document.getElementById("bc-discipline");

const btnPost = document.getElementById("bc-post");

const feedEl = document.getElementById("bc-feed");

const statusEl = document.getElementById("bc-status");

const toggleArchivedBtn = document.getElementById("toggle-archived");

/* =========================
   STATE
========================= */

let annItems = [];
let showArchived = false;

/* =========================
   HELPERS
========================= */

function setStatus(message = "") {
  if (!statusEl) return;

  statusEl.textContent = message;
}

function syncCategoryTitle() {
  const category = String(categoryEl?.value || "").trim();

  const isOther = category === "Other" || category === "Family Resource";
  const resourceField = document.getElementById("bc-resource-field");
  if (resourceField) resourceField.hidden = category !== "Family Resource";
  if (audTypeEl) {
    audTypeEl.disabled = category === "Family Resource";
    if (audTypeEl.disabled) audTypeEl.value = "parents";
  }

  if (!titleEl) return;

  titleEl.disabled = !isOther;

  titleEl.placeholder = isOther ? "Custom title…" : "Preset title will be used";

  if (!isOther) {
    titleEl.value = "";
  }
}

function getTitle() {
  const category = String(categoryEl?.value || "").trim();

  if (!category) {
    return "";
  }

  if (category !== "Other" && category !== "Family Resource") {
    return category;
  }

  return String(titleEl?.value || "").trim();
}

function updateArchivedToggleLabel() {
  if (!toggleArchivedBtn) return;

  toggleArchivedBtn.textContent = showArchived
    ? "Hide Archived"
    : "Show Archived";
}

function syncScopeControls() {
  if (!scopeEl || !disciplineEl) {
    return;
  }

  const isDiscipline = scopeEl.value === "discipline";

  disciplineEl.disabled = !isDiscipline;

  if (!isDiscipline) {
    disciplineEl.value = "";
  }
}

syncCategoryTitle();
syncScopeControls();
updateArchivedToggleLabel();

categoryEl?.addEventListener("change", syncCategoryTitle);

scopeEl?.addEventListener("change", syncScopeControls);

/* =========================
   POST
========================= */

btnPost?.addEventListener("click", async () => {
  const category = String(categoryEl?.value || "").trim();

  const title = getTitle();

  const message = String(messageEl?.value || "").trim();

  const audienceType =
    category === "Family Resource"
      ? "parents"
      : String(audTypeEl?.value || "all")
          .trim()
          .toLowerCase();

  const scope = String(scopeEl?.value || "all")
    .trim()
    .toLowerCase();

  const discipline = scope === "discipline" ? disciplineEl.value : "";

  if (!category) {
    alert("Select category.");
    return;
  }

  if (!title) {
    alert("Title required.");
    return;
  }

  if (!message) {
    alert("Message required.");
    return;
  }

  if (scope === "discipline" && !discipline) {
    alert("Select a discipline.");

    return;
  }

  btnPost.disabled = true;

  const oldText = btnPost.textContent;

  btnPost.textContent = "Posting…";

  setStatus("Posting…");

  try {
    let resourceUrl = "";
    if (category === "Family Resource") {
      resourceUrl = document.getElementById("bc-resource-url").value.trim();
      if (
        !/^\/parent\/system\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.html$/.test(
          resourceUrl,
        )
      )
        throw Error("Enter the published Family Resources guide path.");
      const result = await fetch(resourceUrl, {
        method: "HEAD",
        cache: "no-store",
        redirect: "error",
      });
      if (
        !result.ok ||
        !String(result.headers.get("content-type")).includes("text/html")
      )
        throw Error("Publish the guide before announcing it.");
    }
    const expiration = document.getElementById("bc-expires-on")?.value;
    const expiresAt = expiration
      ? academyNoticeExpiry(expiration, "America/Los_Angeles")
      : null;
    if (expiresAt && Date.parse(expiresAt) <= Date.now())
      throw Error("Choose today or a future expiration date.");
    await publish({
      category,
      title,
      message,
      audienceType,
      scope,
      discipline,
      expiresAt,
      resourceUrl,
    });
    void refreshFeed();

    if (categoryEl) {
      categoryEl.value = "";
    }

    if (titleEl) {
      titleEl.value = "";
    }

    if (messageEl) {
      messageEl.value = "";
    }

    if (audTypeEl) {
      audTypeEl.value = "all";
    }

    if (scopeEl) {
      scopeEl.value = "all";
    }

    if (disciplineEl) {
      disciplineEl.value = "";
    }

    document.getElementById("bc-expires-on").value = "";
    document.getElementById("bc-resource-url").value = "";
    syncCategoryTitle();
    syncScopeControls();

    setStatus("Posted.");

    setTimeout(() => setStatus(""), 1200);
  } catch (error) {
    console.error("Broadcast post error:", error);

    alert(error?.message || "Post failed. Check console.");

    setStatus("Post failed.");
  } finally {
    btnPost.disabled = false;

    btnPost.textContent = oldText || "Post";
  }
});

/* =========================
   ARCHIVED TOGGLE
========================= */

toggleArchivedBtn?.addEventListener("click", () => {
  showArchived = !showArchived;

  updateArchivedToggleLabel();
  renderFeed();
});

/* =========================
   ADMIN FEED
========================= */

function renderFeed() {
  const visible = sortPinnedThenNewest(
    annItems.filter((n) => showArchived || !n.archived),
  );
  feedEl.innerHTML =
    visible
      .map(
        (n) =>
          '<article class="card"><small>' +
          esc(audience(n)) +
          (n.archived ? " · Archived" : "") +
          (n.pinned ? " · Pinned" : "") +
          "</small><h3>" +
          esc(n.title) +
          '</h3><p style="white-space:pre-wrap;overflow-wrap:anywhere">' +
          esc(n.message) +
          "</p>" +
          moderation(n) +
          "</article>",
      )
      .join("") || "No broadcasts yet.";
}
async function refreshFeed() {
  try {
    const items = [];
    let after = null;
    do {
      const page = await request({ consoleView: true, after });
      items.push(...page.items);
      after = page.next;
    } while (after && items.length < 60);
    annItems = items.slice(0, 60);
    renderFeed();
  } catch (error) {
    feedEl.textContent = error.message;
  }
}
bindModerator(refreshFeed);
await refreshFeed();
