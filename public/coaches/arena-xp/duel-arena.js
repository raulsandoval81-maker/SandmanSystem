// public/coaches/arena-xp/duel-arena.js
import "/coaches/_ui/dev-boot.js";

import { db, collection, getDocs, functions, httpsCallable } from "/assets/js/firebase-init.js";
import { postAuthoritativeXp } from "/assets/js/authoritative-xp-client.js";
import { LADDER_F4, LADDER_F8, canonicalF8RankName, canonicalF8XpCap } from "/assets/js/ladder.service.js";
import {
  isDevMode,
  paintDevUi,
  bindDevToggle,
  patchDevLinks,
} from "/assets/js/dev-mode.js";

/* -----------------------------
   DEV UI
----------------------------- */
document.body.classList.toggle("dev-on", isDevMode());
paintDevUi({ toggleId: "devModeToggle" });
patchDevLinks();
bindDevToggle({
  toggleId: "devModeToggle",
  onChange: () => location.reload(),
});

/* -----------------------------
   DOM
----------------------------- */
const rowsEl = document.getElementById("rows");
const statusEl = document.getElementById("status");

const tourEl = document.getElementById("tournamentId");
const competitionParams = new URLSearchParams(window.location.search);
const canonicalEventId = String(competitionParams.get("eventId") || competitionParams.get("tournamentId") || "").trim();
if (canonicalEventId && tourEl) tourEl.value = canonicalEventId;
const searchEl = document.getElementById("search");
const refreshBtn = document.getElementById("refreshBtn");

const pickAllEl = document.getElementById("pickAll");
const clearAllEl = document.getElementById("clearAll");

const league = competitionParams.get("format") === "league-round-robin";
const winAllEl = document.getElementById("battleAll");
const forfeitAllEl = document.getElementById("forfeitAll");
const showAllEl = document.getElementById("noOppAll");
const iqAllEl = document.getElementById("iqAll");
const iqSelectEl = document.getElementById("iqSelect");
const sportsmanshipAllEl = document.getElementById("sportsmanshipAll");
if (league) {
  document.getElementById("formatTitle").textContent = "League Round Robin";
  document.getElementById("formatPolicy").textContent = "Select only athletes who actually wrestled. Each earns 10 XP once for this event.";
  showAllEl.textContent = "+10 Confirm selected athletes wrestled";
  winAllEl.hidden = true;
  forfeitAllEl.hidden = true;
  iqAllEl.hidden = true;
  iqSelectEl.hidden = true;
}


const quickMeetForm = document.getElementById("quickMeetForm");
const quickMeetDate = document.getElementById("quickMeetDate");
const quickMeetName = document.getElementById("quickMeetName");
const quickMeetLocation = document.getElementById("quickMeetLocation");
const quickMeetFormat = document.getElementById("quickMeetFormat");
const quickMeetFind = document.getElementById("quickMeetFind");
const quickMeetCreate = document.getElementById("quickMeetCreate");
const quickMeetStatus = document.getElementById("quickMeetStatus");
const quickMeetResults = document.getElementById("quickMeetResults");
const meetFormats = new Set(["dual-meet", "league-round-robin"]);
const listMeets = httpsCallable(functions, "listCompetitionEvents");
const saveMeet = httpsCallable(functions, "upsertCompetitionEvent");
let lookedUpDate = "";
let matchingMeets = [];
let meetBusy = false;
if (league && quickMeetFormat) quickMeetFormat.value = "league-round-robin";

function meetUrl(event) {
  const params = new URLSearchParams({
    eventId: event.eventId, format: event.competitionFormat, eventName: event.name,
    eventDate: event.startDate, location: event.locationName || "",
  });
  return "/coaches/arena-xp/duel-arena.html?" + params;
}

function sameMeetName(name) {
  return String(name || "").trim().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function clearMeetLookup() {
  lookedUpDate = "";
  matchingMeets = [];
  quickMeetResults?.replaceChildren();
  if (quickMeetCreate) quickMeetCreate.disabled = true;
}

quickMeetDate?.addEventListener("change", () => {
  clearMeetLookup();
  quickMeetStatus.textContent = "";
});

quickMeetFind?.addEventListener("click", async () => {
  if (meetBusy || !quickMeetDate.reportValidity()) return;
  const date = quickMeetDate.value;
  clearMeetLookup();
  meetBusy = true;
  quickMeetFind.disabled = true;
  quickMeetStatus.textContent = "Looking for existing events…";
  try {
    const result = await listMeets({ disciplineId: "wrestling" });
    if (!Array.isArray(result.data?.events)) throw Error("The schedule did not return any results to check.");
    if (date !== quickMeetDate.value) return;
    matchingMeets = result.data.events.filter(event =>
      event.startDate <= date && (event.endDate || event.startDate) >= date);
    for (const event of matchingMeets) {
      const item = document.createElement("li");
      const label = event.name + (event.locationName ? " · " + event.locationName : "");
      if (meetFormats.has(event.competitionFormat) && ["active", "completed"].includes(event.status)) {
        const link = document.createElement("a");
        link.href = meetUrl(event);
        link.textContent = label;
        item.append(link);
      } else {
        item.textContent = label + " (review format in Competition Schedule)";
      }
      quickMeetResults.append(item);
    }
    lookedUpDate = date;
    quickMeetStatus.textContent = matchingMeets.length
      ? "If this meet is listed, use that event instead of creating a duplicate."
      : "No events found for that date. You can create a staff-only draft.";
  } catch (error) {
    quickMeetStatus.textContent = error.message || "Could not check the schedule.";
  } finally {
    meetBusy = false;
    quickMeetFind.disabled = false;
    quickMeetCreate.disabled = lookedUpDate !== quickMeetDate.value;
  }
});

quickMeetForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const date = quickMeetDate.value;
  const name = quickMeetName.value.trim();
  const venue = quickMeetLocation.value.trim();
  const format = quickMeetFormat.value;
  if (meetBusy || !date || date !== lookedUpDate || !sameMeetName(name) || !venue || !meetFormats.has(format)) return;
  if (matchingMeets.some(meet => sameMeetName(meet.name) === sameMeetName(name))) {
    quickMeetStatus.textContent = "This meet already exists. Open it from the list or review it in the schedule.";
    return;
  }
  meetBusy = true;
  quickMeetFind.disabled = true;
  quickMeetCreate.disabled = true;
  quickMeetStatus.textContent = "Saving the staff-only draft…";
  try {
    const {data} = await saveMeet({
      createOnly: true, name, startDate: date, locationName: venue, competitionFormat: format,
      disciplineId: "wrestling", programScopes: ["wrestling"], seasonYear: Number(date.slice(0, 4)),
    });
    if (!data?.eventId || data.publicationStatus !== "draft") throw Error("Could not verify the draft.");
    window.location.assign(meetUrl({
      eventId: data.eventId, competitionFormat: format, name, startDate: date, locationName: venue,
    }));
  } catch (error) {
    clearMeetLookup();
    quickMeetStatus.textContent = (error.message || "Could not create the draft.") + " Check the date again.";
  } finally {
    meetBusy = false;
    quickMeetFind.disabled = false;
  }
});

const sessionBar = document.getElementById("sessionBar");
const sbLoaded = document.getElementById("sb-loaded");
const sbAwarded = document.getElementById("sb-awarded");
const sbXP = document.getElementById("sb-xp");
const sbReceipts = document.getElementById("sb-receipts");

/* -----------------------------
   State
----------------------------- */
let roster = [];
let filtered = [];

let currentTournamentId = "";
let awardedCount = 0;
let awardedXP = 0;
let receipts = 0;
let isSaving = false;

/* -----------------------------
   Helpers
----------------------------- */
function setStatus(msg, ok = true) {
  if (!statusEl) return;

  statusEl.textContent = msg;
  statusEl.style.color = ok ? "#bef264" : "#fca5a5";

  setTimeout(() => {
    if (statusEl) statusEl.style.color = "";
  }, 1200);
}

function syncTournament() {
  currentTournamentId = String(tourEl?.value || "").trim();
}

function trackBaseOf(docId, a = {}) {
  const tb = String(a.trackBase || "").trim().toUpperCase();

  if (tb === "F4" || tb === "F8") return tb;

  const id = String(docId || a.uid || "").toUpperCase();

  if (id.startsWith("F4_")) return "F4";
  if (id.startsWith("F8_")) return "F8";

  const t = String(a.track || a.trackCode || "").toLowerCase();

  if (t.includes("foundry4")) return "F4";
  if (t.includes("foundry8")) return "F8";

  return "";
}

function baseFromAthlete(a = {}) {
  return trackBaseOf(a.id, a) || "F4";
}

function resolveRank(a = {}) {
  if (a.rankName) return a.rankName;
  if (a.tierName) return a.tierName;

  const base = trackBaseOf(a.id, a);
  const t = String(a.tier || "").toUpperCase();

  if (base === "F8") {
    return canonicalF8RankName(a);
  }

  const map = {
    T0: "Apprentice",
    T1: "Warrior",
    T2: "Champion",
    T3: "Veteran",
    T4: "Legend",
  };

  return map[t] || "Apprentice";
}

function xpCapForAthlete(a = {}) {
  const base = trackBaseOf(a.id, a);
  if (base === "F8") return canonicalF8XpCap(a);
  const rankName = resolveRank(a);

  const ladder = base === "F8" ? LADDER_F8 : LADDER_F4;
  const tier = ladder.find((t) => t.name === rankName);

  return Number(
    tier?.cap ??
      a.xpCap ??
      a.cap ??
      a.tierCap ??
      (baseFromAthlete(a) === "F8" ? 800 : 1000)
  );
}

function updateSessionBar() {
  if (!sessionBar) return;

  if (!filtered.length) {
    sessionBar.style.display = "none";
    return;
  }

  sessionBar.style.display = "flex";

  if (sbLoaded) sbLoaded.textContent = `Loaded: ${filtered.length}`;
  if (sbAwarded) sbAwarded.textContent = `Awarded this session: ${awardedCount}`;
  if (sbXP) sbXP.textContent = `XP issued: ${awardedXP}`;
  if (sbReceipts) sbReceipts.textContent = receipts ? `Receipts: ${receipts}` : "";
}

function getSelectedIds() {
  return Array.from(document.querySelectorAll(".pick:checked"))
    .map((c) => c.dataset.id)
    .filter(Boolean);
}

/* -----------------------------
   Render
----------------------------- */
function render(list) {
  if (!rowsEl) return;

  if (!list.length) {
    rowsEl.innerHTML =
      `<tr><td colspan="4" class="muted">No athletes match.</td></tr>`;

    updateSessionBar();
    return;
  }


  rowsEl.innerHTML = list
    .map((a) => {
const uid = a.uid || a.id;
const name = a.publicName || a.fullName || uid;
const track = a.track || a.trackCode || "—";
const rank = resolveRank(a);
const xp = a.xp ?? 0;
const cap = xpCapForAthlete(a);

      return `
        <tr data-id="${a.id}">
          <td>
            <input type="checkbox" class="pick" data-id="${a.id}">
          </td>

          <td>
            <div class="ath-name">${name}</div>
            <div class="sub">${uid}</div>
          </td>

          <td>${rank} / ${track}</td>

<td>
  <div class="coach-xp-card">
    <div><strong>Combat:</strong> <span data-xpline="${a.id}">${xp} / ${cap}</span></div>
    <div><strong>Strength:</strong> ${a.xpStrength ?? a.strengthXP ?? 0} / 120</div>
    <div><strong>Honor:</strong> ${a.xpHonor ?? a.honorXP ?? 0} / 120</div>
    <div><strong>Stripes:</strong> ${"★".repeat(Number(a.stripeCount ?? a.stripes ?? 0))}${"☆".repeat(4 - Number(a.stripeCount ?? a.stripes ?? 0))}</div>
    <div><strong>Attendance:</strong> ${a.attendanceStatus ?? "Active"}</div>
  </div>
</td>
          </tr>
      `;
    })
    .join("");


  updateSessionBar();
}

/* -----------------------------
   Load roster
----------------------------- */
async function load() {
  syncTournament();

  setStatus("Loading athletes…", true);

  const snap = await getDocs(collection(db, "athletes"));

  roster = snap.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  }));

  const dev = isDevMode();


  roster = roster.filter((a) => {
    const status = a.rosterStatus || "current";

    if (status !== "current") return false;

    if (dev) return true;

    if (a.isDev === true || a.devMode === true || a.isTest === true) {
      return false;
    }

    return true;
  });


  const q = String(searchEl?.value || "").toLowerCase().trim();

  filtered = roster
    .filter((a) => {
      if (!q) return true;

      const name = String(a.publicName || a.fullName || "").toLowerCase();
      const uid = String(a.uid || a.id || "").toLowerCase();

      return name.includes(q) || uid.includes(q);
    })
    .sort((a, b) => {
      const an = String(a.publicName || a.fullName || a.uid || a.id || "");
      const bn = String(b.publicName || b.fullName || b.uid || b.id || "");

      return an.localeCompare(bn);
    });

  render(filtered);
  updateButtons();

  setStatus(
    `${filtered.length} athletes loaded. (${dev ? "DEV" : "LIVE"})`,
    true
  );
}

/* -----------------------------
   Buttons
----------------------------- */
function updateButtons() {
  syncTournament();

  const hasEventId = !!currentTournamentId;
  const locked = isSaving;

  if (winAllEl) winAllEl.disabled = !hasEventId || locked;
  if (forfeitAllEl) forfeitAllEl.disabled = !hasEventId || locked;
  if (showAllEl) showAllEl.disabled = !hasEventId || locked;
  if (sportsmanshipAllEl) sportsmanshipAllEl.disabled = !hasEventId || locked;
  if (iqAllEl) iqAllEl.disabled = league || !hasEventId || !iqSelectEl?.value || locked;
}

/* -----------------------------
   Award Flow
----------------------------- */
async function giveToOne(id, kind) {
  const a = roster.find((x) => x.id === id);

  if (!a) {
    return {
      ok: false,
      delta: 0,
      error: "Athlete not found",
    };
  }

  const row = document.querySelector(`tr[data-id="${id}"]`);

  const sportsmanship = kind === "sportsmanship";
  const matchIq = kind === "iq" ? String(iqSelectEl?.value || "").trim() : "";
  if (kind === "iq" && (league || !matchIq)) return { ok: false, delta: 0, error: "Pick Match IQ for a dual meet." };
  const serverKind = sportsmanship ? "ARENA/SPORTSMANSHIP" : matchIq ? "ARENA/STYLEIQ"
    : league ? "ARENA/LEAGUE_WRESTLED" : kind === "win" ? "ARENA/DUAL_WRESTLED_WIN" : "ARENA/DUAL_READY";
  const outcome = league ? "wrestled" : kind === "win" ? "wrestled-win" : kind === "forfeit" ? "forfeit" : "ready";

  const payload = {
    uid: a.uidCode || a.uid || a.id,
    kind: serverKind,
    amount: sportsmanship ? -5 : league ? 10 : 5,
    meta: {
      tournamentId: currentTournamentId,
      eventId: currentTournamentId,
      ...(sportsmanship ? {} : matchIq ? { matchIq } : { outcome }),
      source: "duel-arena",
    },
  };

  let data;
  try {
    data = await postAuthoritativeXp(payload);
  } catch (error) {
    return { ok: false, delta: 0, error: error?.message || "XP request rejected" };
  }

  if (data.duplicate) return { ok: false, delta: 0, error: "Already credited" };
  const delta = Number(data.delta ?? payload.amount ?? 0);

  const afterFromServer =
    typeof data.afterXp === "number"
      ? data.afterXp
      : typeof data.afterXP === "number"
        ? data.afterXP
        : null;

  if (typeof afterFromServer === "number") a.xp = afterFromServer;
  if (typeof data.afterCap === "number") a.xpCap = data.afterCap;
  if (data.afterRankName) a.rankName = data.afterRankName;
  if (data.afterTierName) a.tierName = data.afterTierName;

  if (row) {
    const cap = xpCapForAthlete(a);
    const rank = resolveRank(a);

    const line = row.querySelector(`[data-xpline="${id}"]`);

    if (line) {
      line.textContent = `${a.xp ?? 0} / ${cap}`;
    }

  }

  return {
    ok: true,
    delta,
  };
}

async function bulkGive(kind, label) {
  const ids = getSelectedIds();

  if (!ids.length) {
    setStatus("No athletes selected.", false);
    return;
  }

  try {
    updateButtons();

    if (!currentTournamentId) {
      throw new Error("Duel/Event ID required.");
    }

    isSaving = true;
    updateButtons();

    setStatus(`Saving ${label} for ${ids.length}…`, true);

    let ok = 0;
    let xp = 0;
    let failed = 0;
    let firstError = "";

    for (const id of ids) {
      const r = await giveToOne(id, kind);

      if (r.ok) {
        ok++;
        xp += r.delta;
        receipts++;
      } else {
        firstError ||= r.error;
        failed++;
      }
    }

    awardedCount += ok;
    awardedXP += xp;

    updateSessionBar();

    await load();

    setStatus(
      `Saved ${label}. ok:${ok}/${ids.length} • XP:${xp}${failed ? ` • Rejected:${failed} (${firstError})` : ""}`,
      failed === 0
    );
  } catch (e) {
    setStatus(e?.message || "Save failed", false);
  } finally {
    isSaving = false;
    updateButtons();
  }
}

/* -----------------------------
   Events
----------------------------- */
["input", "change", "blur"].forEach((evt) => {
  tourEl?.addEventListener(evt, updateButtons);
});

searchEl?.addEventListener("input", () => load());
iqSelectEl?.addEventListener("change", updateButtons);


refreshBtn?.addEventListener("click", () => load());

pickAllEl?.addEventListener("click", () => {
  document.querySelectorAll(".pick").forEach((c) => {
    c.checked = true;
  });

  setStatus("All visible athletes selected.", true);
});

clearAllEl?.addEventListener("click", () => {
  document.querySelectorAll(".pick").forEach((c) => {
    c.checked = false;
  });

  setStatus("Selection cleared.", true);
});

showAllEl?.addEventListener("click", () => {
  bulkGive("show", league ? "Round Robin" : "Participation");
});

forfeitAllEl?.addEventListener("click", () => {
  bulkGive("forfeit", "+5 Forfeit");
});

winAllEl?.addEventListener("click", () => {
  bulkGive("win", "+5 Wrestled win");
});

iqAllEl?.addEventListener("click", () => bulkGive("iq", "+5 Match IQ"));
sportsmanshipAllEl?.addEventListener("click", () => bulkGive("sportsmanship", "−5 Sportsmanship"));

/* -----------------------------
   Init
----------------------------- */
updateButtons();
await load();
