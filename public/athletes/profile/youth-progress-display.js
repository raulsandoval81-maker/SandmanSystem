import { selectProfileCombatLane } from "./development-progress.js";
import { normalizeDisciplineId as normalize } from "../../assets/js/discipline-policy.js";
import { resolveRoad2ChampionRank } from "../../assets/js/road2champion-progression.js";

export function youthProgressDisplay(athlete, discipline) {
  const combat = selectProfileCombatLane(athlete, normalize(discipline), normalize);
  const confirmed = Object.keys(combat).length > 0;
  const candidates = [combat.progressionTier,combat.tier,combat.tierCode,combat.tierNum,combat.rankNum,combat.rankName];
  const verifiedRank = candidates.map(value => resolveRoad2ChampionRank(/^\d+$/.test(String(value)) ? "T"+value : value)).find(Boolean);
  const rank = verifiedRank || resolveRoad2ChampionRank("T0");
  const rawXP = Number(combat.xp ?? combat.currentTierXP ?? combat.currentTierXp ?? 0);
  const xp = Number.isFinite(rawXP) ? Math.max(0,rawXP) : 0;
  const rawStripes = Number(combat.stripeCount ?? combat.stripesEarned ?? combat.stripes ?? 0);
  const stored = Number.isFinite(rawStripes) ? Math.max(0, Math.floor(rawStripes)) : 0;
  const stripes = Math.min(rank.stripes, Math.max(stored, rank.stripeThresholds.filter(n => xp >= n).length));
  return { combat, rank, xp, cap:rank.xpCap, stripes, confirmed, rankVerified: confirmed && Boolean(verifiedRank) };
}
