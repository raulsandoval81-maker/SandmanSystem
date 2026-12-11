import { evaluateQualification, reviewQueueFromBreakdown } from "./engine.js";

export function progressKey(athleteId) { return `sandman-combat-iq-progress:${String(athleteId)}`; }
export function emptyCombatIqProgress() { return { schemaVersion: 1, tier: 0, packs: {} }; }
export function loadCombatIqProgress(storage, athleteId) {
  try {
    const parsed = JSON.parse(storage.getItem(progressKey(athleteId)) || "null");
    return parsed?.schemaVersion === 1 ? parsed : emptyCombatIqProgress();
  } catch { return emptyCombatIqProgress(); }
}
export function recordCombatIqRound(storage, athleteId, progress, { packId, breakdown, qualifying = false, availableBaseXp = 0, verifiedDifficulty = null }) {
  const priorPack = progress.packs?.[packId] || {};
  const prior = priorPack.reviewQueue || [];
  const verifiedPass = verifiedDifficulty && ["beginner", "intermediate", "advanced"].includes(verifiedDifficulty);
  const baseXp = breakdown.reduce((sum, answer) => sum + Number(answer.xp || 0), 0);
  const qualification = qualifying ? evaluateQualification({ earnedBaseXp: baseXp, availableBaseXp }) : null;
  const next = {
    schemaVersion: 1,
    tier: 0, // Kept for existing local records; rank access reads the athlete profile.
    packs: { ...(progress.packs || {}), [packId]: { ...priorPack, reviewQueue: reviewQueueFromBreakdown(breakdown, prior), lastBaseXp: baseXp,
      lastQualification: qualification || priorPack.lastQualification || null,
      difficultyPasses: { ...priorPack.difficultyPasses, ...(verifiedPass ? {[verifiedDifficulty]: true} : {}) } } },
  };
  storage.setItem(progressKey(athleteId), JSON.stringify(next));
  return Object.freeze(next);
}
