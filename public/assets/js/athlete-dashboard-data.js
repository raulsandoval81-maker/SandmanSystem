import { normalizeDisciplineId } from "./discipline-policy.js";
import { olderPillarAvailability, rankProgressCopy } from "./athlete-cleanup-copy.js";
import { characterCardLabel, spartanCardLabel } from "./athlete-pillar-card-labels.js";
import { spartanAction } from "./spartan-session-client.js";
import { renderChallengeBlock } from "./challenge-block-client.js";
import {
  auth,
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from "./firebase-init.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";
import { loadStrengthPhaseContext } from "./athlete-lane-context.js";
import { combatDashboardModel, dashboardStatusLabel, laneDashboardModel } from "./lane-dashboard-state.js";
import { formatLaneReleaseAt } from "./lane-release-schedule.js";
import { resolveAuthenticatedAthlete, resolveAuthenticatedSelfAthlete } from "./athlete-self-context.js";

const LAST_UID_KEY = "sandman_lastAthleteUid";

function waitForUser() {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
  return new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      resolve(user || null);
    });
  });
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`Dashboard source unavailable: ${url}`);
  return response.json();
}

export async function resolveSignedInAthlete(requestedId = "") {
  const user = await waitForUser();
  const result = await resolveAuthenticatedAthlete({
    user,
    requestedId,
    rememberedId: localStorage.getItem(LAST_UID_KEY),
    getAthleteById: async (athleteId) => {
      const snapshot = await getDoc(doc(db, "athletes", athleteId));
      return snapshot.exists() ? snapshot.data() || {} : null;
    },
    findAthletesByAuthUid: async (authUid) => {
      const snapshot = await getDocs(query(
        collection(db, "athletes"),
        where("authUid", "==", authUid),
        limit(2)
      ));
      return snapshot.docs.map((item) => ({ athleteId: item.id, athlete: item.data() || {} }));
    },
  });
  if (result.athleteId) localStorage.setItem(LAST_UID_KEY, result.athleteId);
  return result;
}

// Used by athlete-only leaf pages and the shared Athlete drawer. Do not pass
// requested/remembered IDs to the database while Firestore permissions are
// being independently hardened: URL and storage are never ownership evidence.
export async function resolveSignedInSelfAthlete() {
  const user = await waitForUser();
  const result = await resolveAuthenticatedSelfAthlete({
    user,
    getAthleteById: async (athleteId) => {
      const snapshot = await getDoc(doc(db, "athletes", athleteId));
      return snapshot.exists() ? snapshot.data() || {} : null;
    },
    findAthletesByAuthUid: async (authUid) => {
      const snapshot = await getDocs(query(
        collection(db, "athletes"),
        where("authUid", "==", authUid),
        limit(2)
      ));
      return snapshot.docs.map((item) => ({ athleteId: item.id, athlete: item.data() || {} }));
    },
  });
  if (result.athleteId) localStorage.setItem(LAST_UID_KEY, result.athleteId);
  return result;
}

export async function readCoachedStrengthPhase() {
  return loadStrengthPhaseContext({
    operationalPhaseLoader: async () => {
      const snapshot = await getDoc(doc(db, "strengthPhaseSettings", "system"));
      return snapshot.exists() ? snapshot.data()?.activePhase : null;
    },
  });
}

export async function loadAthleteDashboard({ athleteId, athlete, discipline = "", now = new Date() }) {
  const [submissionSnapshot, systemStatus, phaseContext] = await Promise.all([
    getDoc(doc(db, "laneSubmissions", athleteId)),
    fetchJson("/vault/system-status.json"),
    readCoachedStrengthPhase(),
  ]);
  const submissions = submissionSnapshot.exists() ? submissionSnapshot.data() || {} : {};
  const strengthSegment = String(systemStatus?.strength?.activeSegment || "segment1");
  const honorSegment = String(systemStatus?.honor?.activeSegment || "segment1");
  const [strengthMeta, strengthData, honorMeta, honorData] = await Promise.all([
    fetchJson(`/vault/strength/${strengthSegment}/${strengthSegment}.meta.json`),
    fetchJson(`/vault/strength/${strengthSegment}/sessions.json`),
    fetchJson(`/vault/honor/${honorSegment}/segment.meta.json`),
    fetchJson(`/vault/honor/${honorSegment}/sessions.json`),
  ]);
  const sessionsOf = (data) => Array.isArray(data) ? data : Array.isArray(data?.sessions) ? data.sessions : [];

  const historySnapshot = await getDocs(query(
    collection(db, "laneHistory"),
    where("athleteId", "==", athleteId)
  ));
  const recentHistory = historySnapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .sort((a, b) => Number(b.closedAt?.seconds || 0) - Number(a.closedAt?.seconds || 0))
    .slice(0, 5);

  const selected = normalizeDisciplineId(discipline || athlete.activeDiscipline || athlete.primaryDiscipline || athlete.discipline);
  const olderAccess = athleteId.startsWith("F4") ? olderPillarAvailability(
    athlete, athlete.disciplines?.[selected] || athlete
  ) : null;
  return {
    olderAccess, discipline: selected,
    combat: combatDashboardModel(athlete, discipline),
    strength: laneDashboardModel({
      lane: "strength", segmentId: strengthSegment, sessions: sessionsOf(strengthData),
      submissions, athlete, phase: phaseContext.phase, now,
    }),
    honor: laneDashboardModel({
      lane: "honor", segmentId: honorSegment, sessions: sessionsOf(honorData),
      submissions, athlete, category: honorMeta?.category, now,
    }),
    recentHistory,
    sources: { strengthMeta, honorMeta, strengthPhaseSource: phaseContext.source },
  };
}

const labels = { preseason: "Preseason", inseason: "In-Season", postseason: "Postseason" };
const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[c]);

function laneCard(lane, model, athleteId, phaseSource, access, discipline) {
  const strength = lane === "strength";
  const available = access?.[lane] !== false;
  const title = available ? (strength ? "Spartan" : characterCardLabel(model)) : "Not yet unlocked";
  const phase = available && strength && phaseSource !== "fallback" ? labels[model.phase] : "";
  const path = !available ? "/athletes/arsenal/arsenal.html" :
    strength ? "/athletes/arsenal/strength/" : "/athletes/lanes/honor/";
  const suffix = discipline ? `&discipline=${encodeURIComponent(discipline)}` : "";
  const state = !available ? `Earn Stripe ${access[`${lane}Required`]} in this sport.` : strength ? "Bodyweight training" :
    model.nextReleaseAt ? `Next release: ${formatLaneReleaseAt(model.nextReleaseAt)}` : dashboardStatusLabel(model.status);
  return `<a class="athlete-status-card athlete-status-card--${lane}" href="${path}?id=${encodeURIComponent(athleteId)}${suffix}">
    <span>${lane}</span><strong${available && strength ? ' data-home-spartan' : ''}>${escapeHtml(title)}</strong>
    <p class="athlete-status-card__state">${escapeHtml(state)}</p>
    ${phase ? `<p class="athlete-status-card__state">Iron Work · ${phase} · Optional</p>` : ""}<b>${model.xp.toLocaleString()} XP</b>
  </a>`;
}

export function renderAthleteDashboard(container, dashboard, athleteId) {
  if (!container) return;
  const combat = dashboard.combat;
  const progress = rankProgressCopy(combat.xp, combat.cap);
  container.innerHTML = `<a class="athlete-status-card athlete-status-card--combat" href="/athletes/profile/?id=${encodeURIComponent(athleteId)}">
      <span>Combat</span><strong>${escapeHtml(combat.rank)}${progress.status ? ` · ${progress.status}` : ""}</strong>
      <p>${progress.amount}</p>
      <p class="athlete-status-card__state">Current rank progress</p>
    </a>${laneCard("strength", dashboard.strength, athleteId, dashboard.sources?.strengthPhaseSource, dashboard.olderAccess, dashboard.discipline)}${laneCard("honor", dashboard.honor, athleteId, null, dashboard.olderAccess, dashboard.discipline)}`;
  const spartan = container.querySelector("[data-home-spartan]");
  if (spartan) spartanAction("load", { athleteId }).then(state => {
    if (spartan?.isConnected) spartan.textContent = spartanCardLabel(state);
  }).catch(() => { /* keep generic label when a session cannot be verified */ });
  renderChallengeBlock(container, athleteId);
  container.hidden = false;
}
