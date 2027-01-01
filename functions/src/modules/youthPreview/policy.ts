import { placements, ranks, version } from "./placements";
import { R2C_YOUTH_BOXING_PLACEMENTS } from "../../policy/youthBoxingPlacementManifest";
import { R2C_YOUTH_MUAY_THAI_PLACEMENTS } from "../../policy/youthMuayThaiPlacementManifest";
import { R2C_YOUTH_WRESTLING_PLACEMENTS } from "../../policy/youthWrestlingPlacementManifest";

const manifests = {
  boxing: R2C_YOUTH_BOXING_PLACEMENTS,
  wrestling: R2C_YOUTH_WRESTLING_PLACEMENTS,
  "muay-thai": R2C_YOUTH_MUAY_THAI_PLACEMENTS,
};
export type Discipline = keyof typeof manifests;
export function isDiscipline(value: unknown): value is Discipline {
  return typeof value === "string" && Object.hasOwnProperty.call(manifests, value);
}

// Kept in parity with the Youth assignments in session-entry-policy.js by test.
export function programAtLocation(discipline: Discipline, location: unknown) {
  return location === "santa-ynez-valley" && discipline !== "boxing";
}

const aliases = {
  boxing: ["boxing", "box"],
  wrestling: ["wrestling", "wrestle"],
  "muay-thai": ["muay-thai", "muaythai", "kickboxing", "kickbox"],
};
type RecordData = Record<string, unknown>;
function record(value: unknown): value is RecordData {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function athleteTiers(profile: RecordData, discipline: Discipline) {
  // Use the same precedence as the live tree. Ambiguous or missing data can
  // narrow the preview but must never grant another discipline's placement.
  const matches = [profile.disciplines, profile.combat, profile.progression, profile.disciplineProgress]
    .filter(record).flatMap(Object.entries)
    .filter(([key]) => aliases[discipline].includes(key.trim().toLowerCase().replace(/[\s_]+/g, "-")));
  if (matches.length > 1) return null;
  const lane = matches.length ? matches[0][1] : discipline === "wrestling" ? profile : null;
  if (!record(lane) || lane.active === false || lane.enabled === false) return null;
  const progression = String(lane.progressionTier || lane.tier || lane.currentTier || "").trim().toUpperCase();
  const curriculum = String(lane.curriculumTier || lane.tier || lane.currentTier || "").trim().toUpperCase();
  if (!/^T[0-7]$/.test(progression)) return null;
  return { rank: Math.min(4, Number(progression.slice(1))), extension: curriculum === "T7" };
}
type Tiers = NonNullable<ReturnType<typeof athleteTiers>>;
function allowed(index: number, tiers: Tiers) {
  return index === 5 ? tiers.extension : index >= 0 && index <= tiers.rank;
}
export function previewResponse(discipline: Discipline, audience: "staff" | Tiers, cardId?: string) {
  const live = new Map<string, string>(manifests[discipline].map(row => [row.cardId, row.placement]));
  const visible = placements.filter(row => {
    if (row.discipline !== discipline || !live.has(row.id)) return false;
    if (audience === "staff") return true;
    const placement = live.get(row.id)!;
    const current = placement === "CHAMPION_EXTENDED_DEVELOPMENT" ? 5 : /^T[0-4]$/.test(placement) ? Number(placement[1]) : -1;
    return allowed(current, audience) && allowed(ranks.indexOf(row.accessRank), audience);
  });
  const titles = new Map(visible.map(row => [row.id, row.title]));
  if (cardId !== undefined && !titles.has(cardId)) return null;
  return {
    version,
    cards: visible.filter(row => cardId === undefined || cardId === row.id).map(row => ({
      id: row.id, title: row.title, rank: row.rank,
      ...(cardId === undefined ? {} : {
        objective: row.objective,
        prerequisites: row.prerequisites.filter(id => titles.has(id)).map(id => ({ id, title: titles.get(id)! })),
        ...(audience === "staff" ? { family: row.family, pending: row.pending, competency: row.competency } : {}),
      }),
    })),
  };
}
