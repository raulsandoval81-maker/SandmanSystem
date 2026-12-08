import { resolveLaneSubmissionIdentity } from "./athlete-lane-context.js";
import { db, doc, getDoc } from "./firebase-init.js";
import { spartanAction } from "./spartan-session-client.js";
import { laneDashboardModel } from "./lane-dashboard-state.js";

async function fetchJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error("Honor source unavailable");
  return response.json();
}

// Read the same Honor progress used by Home Base, without loading unrelated
// Strength resources or the athlete’s entire lane history.
export async function loadHonorCardContext({ athleteId, athlete, includeProgress = false }) {
  const [snapshot, status, calendar] = await Promise.all([
    getDoc(doc(db, "laneSubmissions", athleteId)),
    fetchJson("/vault/system-status.json"),
    spartanAction("delivery-calendar", {athleteId}),
  ]);
  const segmentId = status?.honor?.activeSegment;
  if (typeof segmentId !== "string" || !/^segment[1-6]$/.test(segmentId)) return null;
  const [meta, content] = await Promise.all([
    fetchJson(`/vault/honor/${segmentId}/segment.meta.json`),
    fetchJson(`/vault/honor/${segmentId}/sessions.json`),
  ]);
  if (meta?.segmentId !== segmentId) return null;
  const sessions = Array.isArray(content?.sessions) ? content.sessions : [];
  const submissions = snapshot.exists() ? snapshot.data() || {} : {};
  const model = laneDashboardModel({
    lane: "honor", segmentId, sessions, athlete, category: meta.category,
    submissions, calendar,
  });
  const basic = { segmentId, missionN: sessions.some(row => row?.n === model.missionN) ? model.missionN : null };
  if (!includeProgress) return basic;
  const published = new Set(sessions.map(row => row?.n).filter(Number.isInteger));
  const approved = new Set();
  for (const [key, entry] of Object.entries(submissions)) {
    if (String(entry?.lane || "").trim().toLowerCase() !== "honor" ||
        !["approved", "closed"].includes(String(entry?.status || "").trim().toLowerCase())) continue;
    const identity = resolveLaneSubmissionIdentity({ lane: "honor", entry, key });
    if (identity.segmentId === segmentId && published.has(identity.sessionN)) approved.add(identity.sessionN);
  }
  return { ...basic, status: model.status, nextReleaseAt: model.nextReleaseAt,
    completionPercent: published.size ? Math.floor(100 * approved.size / published.size) : null };
}

