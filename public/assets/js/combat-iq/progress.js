import { evaluateQualification, reviewQueueFromBreakdown } from "./engine.js";

export function progressKey(athleteId) { return `sandman-combat-iq-progress:${String(athleteId)}`; }
export function emptyCombatIqProgress() { return { schemaVersion: 1, tier: 0, packs: {} }; }
export function loadCombatIqProgress(storage, athleteId) {
  try {
    const parsed = JSON.parse(storage.getItem(progressKey(athleteId)) || "null");
    return parsed?.schemaVersion === 1 ? parsed : emptyCombatIqProgress();
  } catch { return emptyCombatIqProgress(); }
}
export function recordCombatIqRound(storage, athleteId, progress, { packId, breakdown, qualifying = false, availableBaseXp = 0 }) {
  const prior = progress.packs?.[packId]?.reviewQueue || [];
  const baseXp = breakdown.reduce((sum, answer) => sum + Number(answer.xp || 0), 0);
  const qualification = qualifying ? evaluateQualification({ earnedBaseXp: baseXp, availableBaseXp }) : null;
  const next = {
    schemaVersion: 1,
    tier: qualification?.passed ? Math.max(progress.tier || 0, 1) : (progress.tier || 0),
    packs: { ...(progress.packs || {}), [packId]: { reviewQueue: reviewQueueFromBreakdown(breakdown, prior), lastBaseXp: baseXp, lastQualification: qualification } },
  };
  storage.setItem(progressKey(athleteId), JSON.stringify(next));
  return Object.freeze(next);
}
