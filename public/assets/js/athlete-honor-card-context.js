import { db, doc, getDoc } from "./firebase-init.js";
import { laneDashboardModel } from "./lane-dashboard-state.js";

async function fetchJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error("Honor source unavailable");
  return response.json();
}

// Read the same Honor progress used by Home Base, without loading unrelated
// Strength resources or the athlete’s entire lane history.
export async function loadHonorCardContext({ athleteId, athlete }) {
  const [snapshot, status] = await Promise.all([
    getDoc(doc(db, "laneSubmissions", athleteId)),
    fetchJson("/vault/system-status.json"),
  ]);
  const segmentId = status?.honor?.activeSegment;
  if (typeof segmentId !== "string" || !/^segment[1-6]$/.test(segmentId)) return null;
  const [meta, content] = await Promise.all([
    fetchJson(`/vault/honor/${segmentId}/segment.meta.json`),
    fetchJson(`/vault/honor/${segmentId}/sessions.json`),
  ]);
  if (meta?.segmentId !== segmentId) return null;
  const sessions = Array.isArray(content?.sessions) ? content.sessions : [];
  const model = laneDashboardModel({
    lane: "honor", segmentId, sessions, athlete, category: meta.category,
    submissions: snapshot.exists() ? snapshot.data() || {} : {},
  });
  return { segmentId, missionN: sessions.some(row => row?.n === model.missionN) ? model.missionN : null };
}

