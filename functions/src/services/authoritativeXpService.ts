import { getApp } from "firebase-admin/app";
import { pendingSessionAutoAward } from "./sessionAutoAwardPolicy";
import { honorSessionIdentity } from "./honorSessionIdentity";
import { requireClinicAwardAccess } from "./weekendClinicAccess";
import { athleteScheduleDisciplineIds } from "../schedules/crossTrainingPolicy";
import { staffHasLocation, normalizeStaffRole, normalizeStaffList } from "./staffAuthorization";
import { SPARTAN_SOURCE, requireSpartanCoach, requireSpartanYouthEligibility, spartanAward, spartanRefs, spartanSessionNumber } from "./spartanSessions";
import { createHash } from "node:crypto";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { sendParentSignalToAthleteParents } from "../modules/parent/sendParentSignalToAthleteParents";
import { PARENT_SIGNAL_TYPES } from "../modules/parent/parentSignalTypes";

import {
  F8_SOURCE_XP_VALUES,
  calculateF8StripeCount,
  resolveF8CombinedStrengthHonorMonthlyCap,
  resolveF8CompetitionMonthlyCap,
  resolveF8RankXpCap,
  type F8RankReference,
} from "../policy/f8ProgressionPolicy";
import {
  lifetimeXpPatch,
  resolveAuthoritativeActiveRankXp,
  resolveLifetimeDomain,
  resolveLifetimeXpEffects,
  type LifetimeXpEffects,
} from "../policy/xpDomainPolicy";
import {
  buildLifetimeCombatDisciplineUpdate,
  normalizeLifetimeCombatDiscipline,
  resolveAuthoritativeLifetimeCombatDiscipline,
  type LifetimeCombatDisciplineUpdate,
} from "../policy/lifetimeCombatDisciplinePolicy";
import { shouldSuppressCombatAwardForRecovery } from "../modules/decay/decayRecoveryPolicy";
import { resolveF8ProgressionTier } from "../policy/f8CurriculumCompatibilityPolicy";
import { resolveF8RemoteAccess } from "../policy/f8StrengthHonorAccessPolicy";

export type AthleteBase = "F4" | "F8" | "ADULT";
export type ChampionshipResult = "COMPETE" | "PLACE" | "CHAMPION";

export const CHAMPIONSHIP_TOTALS = Object.freeze({
  COMPETE: 15,
  PLACE: 30,
  CHAMPION: 50,
} as const);

const F4_CAPS: Readonly<Record<string, number>> = Object.freeze({
  T0: 1000, T1: 1600, T2: 2200, T3: 2800, T4: 3200,
});

const ARENA_AMOUNTS: Readonly<Record<string, number>> = Object.freeze({
  "ARENA/DUAL_READY": 5,
  "ARENA/DUAL_WRESTLED_WIN": 5,
  "ARENA/LEAGUE_WRESTLED": 10,
  "ARENA/BATTLE": 10,
  "ARENA/WEEKEND_BATTLE": 15,
  "ARENA/PODIUM": 5,
  "ARENA/SECOND_DIVISION": 5,
  "ARENA/STYLEIQ": 5,
  "ARENA/EXTRA": 5,
  "ARENA/FORFEIT_WIN": 5,
  "ARENA/NO_OPP_DAY": 5,
  "ARENA/SPORTSMANSHIP": -5,
});

export const COACH_VERIFIED_PRACTICE_SOURCE = "coach-verified-practice";

export type NormalizedXpRequest = {
  uid: string;
  kind: string;
  amount: number;
  note: string;
  meta: Record<string, any>;
};

export type AwardPlan = {
  base: AthleteBase;
  tier: string;
  kind: string;
  lane: "combat" | "arena" | "strength" | "honor" | "championship";
  source: string;
  beforeXp: number;
  afterXp: number;
  xpCap: number;
  delta: number;
  stripeCount: number;
  monthlyField: "attendance" | "arena" | "strength" | "honor" | null;
  monthlyAfter: number | null;
  monthlyStrengthAfter: number;
  monthlyHonorAfter: number;
  championshipTarget: number | null;
  bucketField: string | null;
  practiceStateAfter: { count: number; xp: number; evidenceKeys: string[] } | null;
  arenaEventStateAfter: { xp: number; kinds: Record<string, boolean> } | null;
};

export function buildLifetimeAwardUpdate(
  athlete: any,
  plan: AwardPlan,
  combatDiscipline?: unknown
): {
  effects: LifetimeXpEffects;
  patch: Record<string, unknown>;
  combatDiscipline: LifetimeCombatDisciplineUpdate | null;
} {
  const domain = resolveLifetimeDomain(plan.kind);
  const effects = resolveLifetimeXpEffects({
    athlete,
    domain,
    operationalDelta: plan.delta,
    semantic: plan.kind === "ARENA/SPORTSMANSHIP"
      ? "OPERATIONAL_DEDUCTION"
      : "NEW_EARNED_XP",
  });
  const disciplineUpdate = domain === "COMBAT"
    ? buildLifetimeCombatDisciplineUpdate({ athlete, discipline: combatDiscipline, effects })
    : null;
  return Object.freeze({ effects, combatDiscipline: disciplineUpdate,
    patch: { ...lifetimeXpPatch(effects), ...(disciplineUpdate?.patch || {}) } });
}

export type ParentSignalInput = Parameters<typeof sendParentSignalToAthleteParents>[0];
export type ParentSignalSender = (input: ParentSignalInput) => Promise<unknown>;

export function buildParentSignalInputs(result: any): ParentSignalInput[] {
  const common = {
    athleteId: String(result.uid),
    athleteName: result.athleteName,
    source: "authoritativeXpService",
    sourceId: result.logId,
  };
  const signals: ParentSignalInput[] = [];
  if (result.becameEligible) {
    signals.push({ ...common, type: PARENT_SIGNAL_TYPES.TESTING_ELIGIBLE });
  }
  if (result.earnedStripe) {
    signals.push({ ...common, type: PARENT_SIGNAL_TYPES.XP_MILESTONE,
      stripeCount: result.stripeCount });
  }
  if (result.kind === "ATTENDANCE") {
    signals.push({ ...common, type: PARENT_SIGNAL_TYPES.DAILY_GRIND_LOGGED,
      amount: result.delta });
  }
  return signals;
}

export async function emitParentSignalsBestEffort(
  result: any,
  sender: ParentSignalSender = sendParentSignalToAthleteParents
): Promise<void> {
  for (const signal of buildParentSignalInputs(result)) {
    try {
      await sender(signal);
    } catch (error) {
      console.error("[authoritativeXpService] parent signal failed", error);
    }
  }
}

function requiredString(value: unknown, name: string): string {
  const text = String(value ?? "").trim();
  if (!text) throw new HttpsError("invalid-argument", `${name} required`);
  return text;
}

export function competitionEventCombatDiscipline(event: any): string | null {
  if (!event || String(event.eventType ?? "").toLowerCase() !== "competition") return null;
  const direct = String(event.disciplineId || event.discipline || "").trim();
  if (direct) return normalizeLifetimeCombatDiscipline(direct);
  const scopes = Array.isArray(event.programScopes) ? event.programScopes : [];
  const canonicalScopes: string[] = [...new Set<string>(scopes.flatMap((scope: unknown) => {
    try { return [normalizeLifetimeCombatDiscipline(scope)]; }
    catch { return []; }
  }))];
  if (canonicalScopes.length === 1) return canonicalScopes[0];
  if (canonicalScopes.length > 1) throw new Error("AMBIGUOUS_COMPETITION_EVENT_DISCIPLINE");
  return null;
}

export function deriveTrustedStrengthAmount(entry: any): number {
  if (!entry || typeof entry !== "object") {
    throw new HttpsError("failed-precondition", "TRUSTED_STRENGTH_SUBMISSION_REQUIRED");
  }
  const lane = String(entry.lane ?? "").trim().toLowerCase();
  const kind = String(entry.kind ?? "").trim().toLowerCase();
  if (lane === "conditioning" || kind === "remote_hiit") return 5;
  if (kind === "iron") return 10;
  const structuredStrength = lane === "strength" && [
    entry.main, entry.mainLift, entry.explosive, entry.secondary,
    entry.assistance, entry.conditioning,
  ].some((value) => String(value ?? "").trim());
  if (structuredStrength) return 10;
  throw new HttpsError("failed-precondition", "UNCLASSIFIED_STRENGTH_SUBMISSION");
}

export function deriveYouthAssignmentAward(entry: any, requestedKind: unknown, assignment: any = entry): number {
  if (!entry || typeof entry !== "object") {
    throw new HttpsError("failed-precondition", "TRUSTED_YOUTH_ASSIGNMENT_REQUIRED");
  }
  const lane = String(entry.lane ?? "").trim().toLowerCase();
  const track = String(entry.track ?? "").trim().toLowerCase();
  if (!assignment || typeof assignment !== "object") {
    throw new HttpsError("failed-precondition", "TRUSTED_YOUTH_ASSIGNMENT_REQUIRED");
  }
  const primaryLane = String(assignment.primaryLane ?? "").trim().toLowerCase();
  const kind = String(requestedKind ?? "").trim().toUpperCase();
  const strengthMinutes = Number(assignment.strengthMinutes);
  const honorMinutes = Number(assignment.honorMinutes);
  const totalMinutes = strengthMinutes + honorMinutes;
  const rewardXp = Number(assignment.rewardXp);
  const assignmentId = requiredString(assignment.assignmentId, "youth assignmentId");
  if (String(assignment.status ?? "").toLowerCase() !== "completed") {
    throw new HttpsError("failed-precondition", "YOUTH_ASSIGNMENT_NOT_COMPLETED");
  }

  if (lane !== "conditioning" || track !== "f8") {
    throw new HttpsError("failed-precondition", "TRUSTED_YOUTH_ASSIGNMENT_REQUIRED");
  }
  if (!new Set(["strength", "honor"]).has(primaryLane)) {
    throw new HttpsError("failed-precondition", "YOUTH_ASSIGNMENT_PRIMARY_LANE_REQUIRED");
  }
  if (kind !== primaryLane.toUpperCase()) {
    throw new HttpsError("failed-precondition", "YOUTH_ASSIGNMENT_PRIMARY_LANE_MISMATCH");
  }
  if (!Number.isInteger(strengthMinutes) || !Number.isInteger(honorMinutes)
    || strengthMinutes < 0 || honorMinutes < 0
    || totalMinutes < 1 || totalMinutes > 30
    || Number(entry[`${primaryLane}Minutes`]) < 1) {
    throw new HttpsError("failed-precondition", "YOUTH_ASSIGNMENT_DURATION_INVALID");
  }
  if (rewardXp !== 5) {
    throw new HttpsError("failed-precondition", "YOUTH_ASSIGNMENT_REWARD_INVALID");
  }
  if (String(entry.assignmentId ?? "") !== assignmentId
    || String(entry.primaryLane ?? "").toLowerCase() !== primaryLane
    || Number(entry.strengthMinutes) !== strengthMinutes
    || Number(entry.honorMinutes) !== honorMinutes
    || Number(entry.totalMinutes) !== totalMinutes
    || Number(entry.rewardXp) !== rewardXp) {
    throw new HttpsError("failed-precondition", "YOUTH_ASSIGNMENT_COMPLETION_MISMATCH");
  }
  return 5;
}

export function awardReceiptKey(uid: string, identity: string): string {
  return stateKey(["xp-award-v1", requiredString(uid, "uid"), requiredString(identity, "identity")]);
}

export function arenaLayerKey(kind: string): string {
  return kind === "ARENA/BATTLE" || kind === "ARENA/WEEKEND_BATTLE"
    ? "PARTICIPATION" : kind;
}

export function conflictingArenaBonusKind(kind: string): string | null {
  if (kind === "ARENA/PODIUM") return "ARENA/SECOND_DIVISION";
  if (kind === "ARENA/SECOND_DIVISION") return "ARENA/PODIUM";
  return null;
}

function practiceWeekday(dayKey: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey ?? "").trim());
  if (!match) throw new HttpsError("invalid-argument", "INVALID_PRACTICE_DAY_KEY");
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12));
  if (date.getUTCFullYear() !== Number(year)
    || date.getUTCMonth() !== Number(month) - 1
    || date.getUTCDate() !== Number(day)) {
    throw new HttpsError("invalid-argument", "INVALID_PRACTICE_DAY_KEY");
  }
  return date.getUTCDay();
}

export function isPracticeDayAllowed(dayKey: string): boolean {
  return practiceWeekday(dayKey) !== 0;
}

export function weekendClinicXp(dayKey: string, minutes: unknown): number {
  const day = practiceWeekday(dayKey);
  if (day !== 0 && day !== 6) throw new HttpsError("failed-precondition", "CLINIC_REQUIRES_WEEKEND");
  if (typeof minutes !== "number" || !Number.isSafeInteger(minutes) || minutes < 60) {
    throw new HttpsError("invalid-argument", "CLINIC_REQUIRES_60_VERIFIED_MINUTES");
  }
  return minutes >= 120 ? 20 : minutes >= 90 ? 15 : 10;
}

export function coachVerifiedPracticeKey(value: unknown): string {
  const key = requiredString(value, "meta.practiceKey").toLowerCase();
  if (!/^[a-z0-9][a-z0-9._:-]{0,79}$/.test(key)) {
    throw new HttpsError("invalid-argument", "INVALID_COACH_VERIFIED_PRACTICE_KEY");
  }
  return key;
}

export function remainingChampionshipDelta(target: number, alreadyAwarded: number): number {
  return Math.max(0, Number(target) - Math.max(0, Number(alreadyAwarded) || 0));
}

export function shouldEmitAwardSideEffects(result: { idempotent?: boolean }): boolean {
  return result.idempotent !== true;
}

export function requestAwardIdentity(request: NormalizedXpRequest): string {
  if (request.kind === "STRENGTH" && request.meta.source === SPARTAN_SOURCE) {
    return `spartan-strength:${requiredString(request.meta.key, "Spartan session key")}`;
  }
  if (request.kind === "ATTENDANCE") {
    if (String(request.meta.source ?? "") === COACH_VERIFIED_PRACTICE_SOURCE) {
      return [
        "coach-practice",
        requiredString(request.meta.verifiedCoachUid, "verified coach identity"),
        requiredString(request.meta.sessionDateKey, "meta.sessionDateKey"),
        requiredString(request.meta.discipline, "meta.discipline"),
        coachVerifiedPracticeKey(request.meta.practiceKey),
      ].join(":");
    }
    return `attendance:${requiredString(request.meta.attendanceSessionId, "meta.attendanceSessionId")}`;
  }
  if (request.kind === "STRENGTH" || request.kind === "HONOR") {
    if (String(request.meta.assignmentId ?? "").trim()) {
      return `youth-assignment:${requiredString(request.meta.assignmentId, "meta.assignmentId")}`;
    }
    return `lane-submission:${request.kind.toLowerCase()}:${requiredString(request.meta.key, "meta.key")}`;
  }
  if (request.kind.startsWith("CHAMPIONSHIP/")) {
    const tournamentId = requiredString(request.meta.tournamentId, "meta.tournamentId");
    const source = requiredString(request.meta.source ?? "championship-arena", "meta.source");
    return `championship:${source}:${tournamentId}:${request.kind.split("/")[1]}`;
  }
  if (request.kind.startsWith("ARENA/")) {
    const tournamentId = requiredString(request.meta.tournamentId, "meta.tournamentId");
    return `arena:${tournamentId}:${arenaLayerKey(request.kind)}`;
  }
  throw new HttpsError("invalid-argument", "STABLE_AWARD_IDENTITY_REQUIRED");
}

function attendancePracticeEvidenceKey(dayKey: string, discipline: string, practiceKey: string) {
  return ["practice-evidence-v1", dayKey, discipline, practiceKey].join(":");
}

export function athleteTier(athlete: any, base?: AthleteBase): string {
  if (base === "F8") return resolveF8ProgressionTier(athlete);
  return String(athlete?.tier ?? athlete?.tierCode ?? athlete?.rank ?? "T0").toUpperCase();
}

const PROGRAM_MARKERS: Readonly<Record<AthleteBase, readonly string[]>> = {
  F8: ["F8", "FOUNDRY8", "FOUNDRY-8", "YOUTH", "Z2H", "ZERO2HERO", "ROAD2CHAMPION"],
  F4: ["F4", "FOUNDRY4", "FOUNDRY-4", "TEEN", "P2L", "PATH2LEGEND"],
  ADULT: ["ADULT", "Q2M", "QUEST2MASTERY", "MASTERY"],
};

const PROGRAM_BASES = Object.keys(PROGRAM_MARKERS) as AthleteBase[];

function programMarkerBase(marker: string): AthleteBase | undefined {
  return PROGRAM_BASES.find((base) => PROGRAM_MARKERS[base].includes(marker));
}

// A null document ID classifies a standalone progression without identity inference.
export function classifyAthlete(athlete: any, documentId: string | null = ""): AthleteBase {
  const id = documentId === null
    ? ""
    : String(documentId || athlete?.uid || athlete?.id || "").toUpperCase();
  const bases = new Set<AthleteBase>();
  if (id.startsWith("F8_")) bases.add("F8");
  if (id.startsWith("F4_")) bases.add("F4");

  // Legacy track and program labels can contain a discipline suffix.
  const legacyMarkers = [athlete?.trackBase, athlete?.track, athlete?.programTrack,
    athlete?.trackCode, athlete?.program];
  for (const value of legacyMarkers) {
    const marker = String(value ?? "").trim().toUpperCase();
    const base = programMarkerBase(marker);
    if (base) {
      bases.add(base);
      continue;
    }
    for (const token of marker.split(/[^A-Z0-9]+/)) {
      const tokenBase = programMarkerBase(token);
      if (tokenBase) bases.add(tokenBase);
    }
  }

  let unknownMarker = false;
  for (const value of [athlete?.ladderKey, athlete?.journey]) {
    const marker = String(value ?? "").trim().toUpperCase();
    if (!marker) continue;
    const base = programMarkerBase(marker);
    if (base) bases.add(base);
    else unknownMarker = true;
  }

  const framework = String(athlete?.framework ?? "").trim().toUpperCase();
  if (framework) {
    const base = programMarkerBase(framework);
    if (!base) {
      unknownMarker = true;
    } else if (!(
      ["FOUNDRY4", "FOUNDRY-4"].includes(framework) && bases.has("ADULT")
    )) {
      // The Adult intake ladder uses the Foundry4 framework.
      bases.add(base);
    }
  }

  if (bases.size !== 1 || unknownMarker) {
    throw new HttpsError(
      "failed-precondition",
      bases.size > 1 ? "AMBIGUOUS_ATHLETE_PROGRAM" : "UNCLASSIFIED_ATHLETE_PROGRAM"
    );
  }
  return [...bases][0];
}

export function activeXpCap(athlete: any, base: AthleteBase): number {
  const tier = athleteTier(athlete, base);
  if (base === "F8") return resolveF8RankXpCap(tier as F8RankReference);
  return Number(athlete?.xpCap || F4_CAPS[tier] || 1000);
}

export function persistedStripeCount(base: AthleteBase, tier: string, xp: number, cap: number): number {
  if (base === "F8") return calculateF8StripeCount(tier as F8RankReference, xp);
  const ratio = cap > 0 ? Math.max(0, xp) / cap : 0;
  if (ratio >= 1) return 4;
  if (ratio >= 0.75) return 3;
  if (ratio >= 0.5) return 2;
  if (ratio >= 0.25) return 1;
  return 0;
}

export function normalizeXpRequest(input: any): NormalizedXpRequest {
  const uid = requiredString(input?.uid, "uid");
  const originalKind = requiredString(input?.kind, "kind").toUpperCase();
  const meta = input?.meta && typeof input.meta === "object" ? { ...input.meta } : {};
  let kind = originalKind === "DAILY_GRIND" ? "ATTENDANCE" : originalKind;

  if (kind === "WEEKEND_CLINIC") {
    kind = "ATTENDANCE";
    meta.source = COACH_VERIFIED_PRACTICE_SOURCE;
    meta.practiceCategory = "weekend-clinic";
  } else {
    delete meta.practiceCategory;
  }

  if (kind === "TOURNAMENT") {
    throw new HttpsError(
      "invalid-argument",
      "Legacy TOURNAMENT cannot be inferred. Use an explicit ARENA/* award with meta.tournamentId."
    );
  }
  if (kind === "PRESTIGE") {
    const result = String(meta.result ?? meta.outcome ?? "").toUpperCase();
    if (!String(meta.tournamentId ?? "").trim() || !(result in CHAMPIONSHIP_TOTALS)) {
      throw new HttpsError(
        "invalid-argument",
        "PRESTIGE requires meta.tournamentId and meta.result COMPETE, PLACE, or CHAMPION."
      );
    }
    kind = `CHAMPIONSHIP/${result}`;
    meta.compatibilityKind = "PRESTIGE";
  }

  const championship = kind.startsWith("CHAMPIONSHIP/");
  const result = kind.split("/")[1] as ChampionshipResult;
  const defaultAmount = championship
    ? CHAMPIONSHIP_TOTALS[result]
    : kind === "ATTENDANCE" ? 10
      : kind === "STRENGTH" || kind === "HONOR" ? 5
        : ARENA_AMOUNTS[kind];
  const amount = championship ? Number(defaultAmount) : Number(input?.amount ?? defaultAmount);
  if (!Number.isFinite(amount)) throw new HttpsError("invalid-argument", "amount must be a number");

  return { uid, kind, amount, note: String(input?.note ?? "").trim(), meta };
}

function laneFor(kind: string): AwardPlan["lane"] {
  if (kind.startsWith("CHAMPIONSHIP/")) return "championship";
  if (kind.startsWith("ARENA/")) return "arena";
  if (kind === "STRENGTH") return "strength";
  if (kind === "HONOR") return "honor";
  return "combat";
}

function validateAndResolveAmount(base: AthleteBase, request: NormalizedXpRequest): number {
  const { kind, amount } = request;
  if (kind.startsWith("CHAMPIONSHIP/")) return amount;
  if (kind === "ATTENDANCE") {
    const clinic = request.meta.source === COACH_VERIFIED_PRACTICE_SOURCE && request.meta.practiceCategory === "weekend-clinic";
    const approved = base === "F8" && !clinic ? [...F8_SOURCE_XP_VALUES.combatPractice] : [5, 10, 15, 20];
    if (!approved.includes(amount)) throw new HttpsError("invalid-argument", `${base} practice amount is not approved`);
    return amount;
  }
  if (kind === "STRENGTH") {
    if (![5, 10].includes(amount)) throw new HttpsError("invalid-argument", "STRENGTH amount must be 5 or 10");
    return amount;
  }
  if (kind === "HONOR") {
    const approved = base === "F8" ? [5] : [5, 10];
    if (!approved.includes(amount)) throw new HttpsError("invalid-argument", "HONOR amount is not approved");
    return amount;
  }
  if (!(kind in ARENA_AMOUNTS)) throw new HttpsError("invalid-argument", `Unsupported kind: ${kind}`);
  if (amount !== ARENA_AMOUNTS[kind]) throw new HttpsError("invalid-argument", `${kind} amount is not approved`);
  if (base === "F8") {
    if (["ARENA/DUAL_READY", "ARENA/DUAL_WRESTLED_WIN", "ARENA/LEAGUE_WRESTLED"].includes(kind)) return amount;
    if (kind === "ARENA/BATTLE") return 10;
    if (kind === "ARENA/WEEKEND_BATTLE") return 15;
    if (kind === "ARENA/STYLEIQ") return 0;
    if (!["ARENA/PODIUM", "ARENA/SECOND_DIVISION"].includes(kind)) {
      throw new HttpsError("invalid-argument", `F8 competition kind is not approved: ${kind}`);
    }
  }
  return amount;
}

export function buildAwardPlan(args: {
  athlete: any;
  athleteId: string;
  request: NormalizedXpRequest;
  monthly: any;
  championshipAwarded?: number;
  practiceState?: { count?: number; xp?: number; evidenceKeys?: string[] };
  arenaEventState?: { xp?: number; kinds?: Record<string, boolean> };
}): AwardPlan {
  const { athlete, athleteId, request } = args;
  const base = classifyAthlete(athlete, athleteId);
  const tier = athleteTier(athlete, base);
  const xpCap = activeXpCap(athlete, base);
  const beforeXp = resolveAuthoritativeActiveRankXp(athlete);
  if (!Number.isFinite(beforeXp) || beforeXp < 0) {
    throw new HttpsError("failed-precondition", "INVALID_ACTIVE_XP");
  }
  const lane = laneFor(request.kind);
  const source = String(request.meta.source ?? (lane === "championship" ? "championship-arena" : "engine"));
  let requestedDelta = validateAndResolveAmount(base, request);
  let championshipTarget: number | null = null;
  let practiceStateAfter: AwardPlan["practiceStateAfter"] = null;
  let arenaEventStateAfter: AwardPlan["arenaEventStateAfter"] = null;

  if (lane === "championship") {
    const result = request.kind.split("/")[1] as ChampionshipResult;
    championshipTarget = CHAMPIONSHIP_TOTALS[result] ?? null;
    if (championshipTarget === null) throw new HttpsError("invalid-argument", "Unknown championship result");
    const matchCount = Number(request.meta.matchCount);
    if ((result === "PLACE" || result === "CHAMPION") && (!Number.isInteger(matchCount) || matchCount < 3)) {
      throw new HttpsError("failed-precondition", "CHAMPIONSHIP_REQUIRES_THREE_MATCHES");
    }
    requestedDelta = remainingChampionshipDelta(championshipTarget, Number(args.championshipAwarded ?? 0));
    if (requestedDelta === 0) throw new HttpsError("already-exists", "CHAMPIONSHIP_TARGET_ALREADY_AWARDED");
  }

  const m = args.monthly && typeof args.monthly === "object" ? args.monthly : {};
  const strength = Number(m.strength ?? 0);
  const honor = Number(m.honor ?? 0);
  let monthlyField: AwardPlan["monthlyField"] = null;
  let monthlyAfter: number | null = null;

  if (request.kind === "ATTENDANCE") {
    const clinic = request.meta.source === COACH_VERIFIED_PRACTICE_SOURCE
      && request.meta.practiceCategory === "weekend-clinic";
    if (!clinic && (base === "F4" || base === "ADULT") && tier === "T0" && requestedDelta > 10) {
      throw new HttpsError("failed-precondition", "APPRENTICE_PRACTICE_XP_CEILING");
    }
    monthlyField = "attendance";
    monthlyAfter = Number(m.attendance ?? 0) + requestedDelta;
    if (monthlyAfter > 225) throw new HttpsError("failed-precondition", "MONTHLY_ATTENDANCE_CAP_REACHED");
    const count = Number(args.practiceState?.count ?? 0);
    const dailyXp = Number(args.practiceState?.xp ?? 0);
    const durationMinutes = Number(request.meta.durationMinutes ?? 60);
    const dailyLimit = base === "F8" ? 20 : durationMinutes >= 120 ? 20 : durationMinutes >= 90 ? 15 : 10;
    if (count >= 2 || dailyXp + requestedDelta > 20 || (!clinic && requestedDelta > dailyLimit)) {
      throw new HttpsError("failed-precondition",
        base === "F8" ? "F8_DAILY_PRACTICE_LIMIT_REACHED" : "DAILY_GRIND_XP_LIMIT");
    }
    const evidenceKey = requiredString(request.meta.practiceEvidenceKey, "attendance practice evidence");
    const priorEvidence = Array.isArray(args.practiceState?.evidenceKeys)
      ? args.practiceState.evidenceKeys.map(String).filter(Boolean) : [];
    practiceStateAfter = {
      count: count + 1,
      xp: dailyXp + requestedDelta,
      evidenceKeys: [...new Set([...priorEvidence, evidenceKey])],
    };
  } else if (lane === "arena") {
    monthlyField = "arena";
    monthlyAfter = Number(m.arena ?? 0) + requestedDelta;
    const cap = base === "F8"
      ? resolveF8CompetitionMonthlyCap(tier as F8RankReference)
      : base === "F4" ? 80 : 40;
    if (monthlyAfter > cap) throw new HttpsError("failed-precondition", "MONTHLY_ARENA_CAP_REACHED");
    if (base === "F8") {
      const eventXp = Number(args.arenaEventState?.xp ?? 0);
      const kinds = { ...(args.arenaEventState?.kinds ?? {}) };
      const layerKey = arenaLayerKey(request.kind);
      const conflictingBonusKind = conflictingArenaBonusKind(request.kind);
      if (conflictingBonusKind && kinds[arenaLayerKey(conflictingBonusKind)]) {
        throw new HttpsError(
          "already-exists",
          "ARENA_PODIUM_SECOND_DIVISION_MUTUALLY_EXCLUSIVE"
        );
      }
      if (request.kind !== "ARENA/STYLEIQ" && kinds[layerKey]) {
        throw new HttpsError("already-exists", "F8_TOURNAMENT_LAYER_ALREADY_AWARDED");
      }
      if (eventXp + requestedDelta > F8_SOURCE_XP_VALUES.tournament.maximum) {
        throw new HttpsError("failed-precondition", "F8_TOURNAMENT_XP_MAX_REACHED");
      }
      kinds[layerKey] = true;
      arenaEventStateAfter = { xp: eventXp + requestedDelta, kinds };
    }
  } else if (lane === "strength" || lane === "honor") {
    monthlyField = lane;
    monthlyAfter = Number(m[lane] ?? 0) + requestedDelta;
    if (base === "F8") {
      const cap = resolveF8CombinedStrengthHonorMonthlyCap(tier as F8RankReference);
      if (strength + honor + requestedDelta > cap) {
        throw new HttpsError("failed-precondition", "MONTHLY_STRENGTH_HONOR_CAP_REACHED");
      }
    } else if (monthlyAfter > 120) {
      throw new HttpsError("failed-precondition", `MONTHLY_${lane.toUpperCase()}_CAP_REACHED`);
    }
  }

  const affectsMainXp = lane !== "strength" && lane !== "honor" || base === "F8";
  const unclamped = affectsMainXp ? beforeXp + requestedDelta : beforeXp;
  const afterXp = Math.max(0, Math.min(xpCap, unclamped));
  const delta = affectsMainXp ? afterXp - beforeXp : requestedDelta;
  if (affectsMainXp && requestedDelta > 0 && delta === 0) {
    throw new HttpsError("failed-precondition", "XP_CAP_REACHED");
  }
  const bucketField = request.kind === "ATTENDANCE" ? "xpDaily"
    : lane === "arena" ? (request.kind === "ARENA/STYLEIQ" ? "xpFightIQ" : "xpArena")
      : lane === "strength" ? "xpStrength" : lane === "honor" ? "xpHonor" : null;

  return {
    base, tier, kind: request.kind, lane, source, beforeXp, afterXp, xpCap, delta,
    stripeCount: persistedStripeCount(base, tier, afterXp, xpCap),
    monthlyField, monthlyAfter,
    monthlyStrengthAfter: strength + (lane === "strength" ? requestedDelta : 0),
    monthlyHonorAfter: honor + (lane === "honor" ? requestedDelta : 0),
    championshipTarget, bucketField, practiceStateAfter, arenaEventStateAfter,
  };
}

function monthKey(ts: Timestamp): string {
  const d = ts.toDate();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function championshipEventKey(uid: string, tournamentId: string, source: string): string {
  return createHash("sha256").update(`${uid}|${tournamentId}|${source}`).digest("hex").slice(0, 32);
}

function pacificDayKey(ts: Timestamp): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(ts.toDate());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function stateKey(parts: unknown[]): string {
  return createHash("sha256").update(parts.map((part) => String(part ?? "")).join("|")).digest("hex").slice(0, 32);
}

function validationObservationFullCredit(observation: any): boolean {
  if (!observation || typeof observation !== "object") return false;

  const fear = observation.fear || {};
  const total = Number(
    fear.total ??
    (
      Number(fear.focus || 0) +
      Number(fear.effort || 0) +
      Number(fear.attitude || 0) +
      Number(fear.respect || 0)
    )
  );

  const shirt = String(observation.shirt || "").trim().toLowerCase();
  const execution = String(observation.execution || "").trim().toLowerCase();

  return (
    total >= 16 &&
    ["plain_white", "academy"].includes(shirt) &&
    observation.correctSkills === true &&
    observation.knowHow === true &&
    ["clean", "smooth"].includes(execution)
  );
}


export async function awardXpAuthoritatively(coachUid: string, input: any) {
  return awardWithEvidence(coachUid, input);
}

// Kept separate from the general XP dispatcher. Only the authenticated
// Spartan review handler can select this evidence contract.
export async function verifySpartanStrengthXp(coachUid: string, athleteId: string, sessionN: number, revision: number) {
  return awardWithEvidence(coachUid, {
    uid: athleteId, kind: "STRENGTH", note: "Coach verified Spartan Training",
    meta: { source: SPARTAN_SOURCE, key: `spartan-session-${sessionN}` },
  }, { sessionN: spartanSessionNumber(sessionN), revision });
}

/** Staging pilot. Never callable through the user-facing XP dispatcher. */
export async function autoAwardStagingSpartan(
  athleteId: string, sessionN: number, revision: number
) {
  return awardWithEvidence("system:session-auto-award", {
    uid: athleteId, kind: "STRENGTH", note: "Spartan session completed",
    meta: { source: SPARTAN_SOURCE, key: `spartan-session-${sessionN}` },
  }, { sessionN: spartanSessionNumber(sessionN), revision, automatic: true });
}

/** Staging pilot. The authoritative Honor receipt is shared with coaching. */
export async function autoAwardStagingHonor(athleteId: string, key: string, submittedAtMs: number) {
  return awardWithEvidence("system:session-auto-award", {
    uid: athleteId, kind: "HONOR", note: "Honor session completed",
    meta: { source: "honor_lane_review", key },
  }, undefined, { submittedAtMs });
}

/** Structured Iron Work logs exclude the "latest" projection from award identity. */
export async function autoAwardStagingIron(athleteId: string, logKey: string, submittedAtMs: number) {
  if (!/^\d{4}-\d{2}-\d{2}_\d{4}$/.test(logKey)) {
    throw new HttpsError("invalid-argument", "Invalid Iron Work log identity.");
  }
  return awardWithEvidence("system:session-auto-award", {
    uid: athleteId, kind: "STRENGTH", note: "Iron Work session completed",
    meta: { source: "lane-review", key: `iron-log-${logKey}` },
  }, undefined, undefined, { logKey, submittedAtMs });
}

async function validateCompetitionAward(
  tx: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  request: NormalizedXpRequest,
  coachUid: string,
  athlete: FirebaseFirestore.DocumentData
) {
  const id = requiredString(request.meta.tournamentId, "meta.tournamentId");
  if (request.meta.eventId && request.meta.eventId !== id) {
    throw new HttpsError("invalid-argument", "Competition identities disagree.");
  }
  const event = (await tx.get(db.collection("events").doc(id))).data();
  const format = event?.competitionFormat;
  const dual = format === "dual-meet";
  const league = format === "league-round-robin";
  const ready = request.kind === "ARENA/DUAL_READY";
  const win = request.kind === "ARENA/DUAL_WRESTLED_WIN";
  const wrestled = request.kind === "ARENA/LEAGUE_WRESTLED";
  const sportsmanship = request.kind === "ARENA/SPORTSMANSHIP";
  const matchIq = request.kind === "ARENA/STYLEIQ";
  const ancillary = sportsmanship || matchIq;
  const permitted = dual ? ready || win || ancillary : league ? wrestled || sportsmanship : ancillary;
  if ((dual || league || ready || win || wrestled || request.meta.source === "duel-arena" || request.meta.duelLogic
    || ["ARENA/NO_OPP_DAY", "ARENA/FORFEIT_WIN"].includes(request.kind)) && !permitted) {
    throw new HttpsError("failed-precondition", "Award does not match the scheduled competition format.");
  }
  if (dual || league) {
    if (event?.eventType !== "competition" || event.visibility !== "internal" || event.disciplineId !== "wrestling"
      || !event.programScopes?.includes("wrestling") || !["active", "completed"].includes(event.status)
      || (league && event.endDate && event.endDate !== event.startDate) || request.meta.eventId !== id) {
      throw new HttpsError("failed-precondition", "A valid scheduled wrestling event is required.");
    }
    const staff = (await tx.get(db.collection("staff").doc(coachUid))).data() || {};
    const locations = event.locationIds || [];
    if (normalizeStaffRole(staff.role) !== "admin" && (locations.length
      ? !locations.includes(athlete.locationId) || !staffHasLocation(staff, athlete.locationId)
      : event.createdBy !== coachUid)) {
      throw new HttpsError("permission-denied", "Competition outside Coach location or ownership.");
    }
    const teams = normalizeStaffList(athlete.teamIds, athlete.teams, athlete.teamId);
    if ((event.teamIds?.length && !event.teamIds.some((id: string) => teams.includes(id)))
      || !athleteScheduleDisciplineIds(athlete).includes("wrestling")) {
      throw new HttpsError("failed-precondition", "Athlete outside scheduled wrestling scope.");
    }
    request.meta.competitionFormat = format;
    if (ancillary) return event;
    const outcome = request.meta.outcome;
    if (ready ? !["ready", "forfeit"].includes(outcome) : outcome !== (win ? "wrestled-win" : "wrestled")) {
      throw new HttpsError("invalid-argument", "Coach must confirm the selected athlete's outcome.");
    }
    const legacyLayers = [...new Set(Object.keys(ARENA_AMOUNTS)
      .filter(kind => !["ARENA/DUAL_READY", "ARENA/DUAL_WRESTLED_WIN", "ARENA/LEAGUE_WRESTLED",
        "ARENA/SPORTSMANSHIP", "ARENA/STYLEIQ"].includes(kind))
      .map(arenaLayerKey))];
    const receipt = (layer: string) => db.collection("xpAwardReceipts").doc(awardReceiptKey(request.uid, `arena:${id}:${layer}`));
    const prior = await tx.getAll(...legacyLayers.map(receipt),
      ...["championship-arena", "declared-championship"].map(source => db.collection("championshipXpState")
        .doc(championshipEventKey(request.uid, id, source))));
    if (prior.some(snapshot => snapshot.exists)) {
      throw new HttpsError("failed-precondition", "Prior competition credit exists. Review the original receipts.");
    }
    if (win) {
      const base = await tx.get(receipt("ARENA/DUAL_READY"));
      if (base.data()?.outcome !== "ready") {
        throw new HttpsError("failed-precondition", "Wrestled wins require prior participation credit without a forfeit.");
      }
    }
  }
  return event;
}

async function awardWithEvidence(
  coachUid: string,
  input: any,
  spartan?: { sessionN: number; revision: number; automatic?: true },
  autoHonor?: { submittedAtMs: number },
  autoIron?: { logKey: string; submittedAtMs: number },
) {
  if (!String(coachUid ?? "").trim()) throw new HttpsError("unauthenticated", "coachUid required");
  const request = normalizeXpRequest(input);
  delete request.meta.sessionAwardMode;
  if (request.kind === "ATTENDANCE"
    && String(request.meta.source ?? "") === COACH_VERIFIED_PRACTICE_SOURCE) {
    request.meta.verifiedCoachUid = requiredString(coachUid, "verified coach identity");
  } else {
    delete request.meta.verifiedCoachUid;
  }
  const db = getFirestore();
  const now = Timestamp.now();
  if ((spartan?.automatic || autoHonor || autoIron || (request.kind === "STRENGTH" && /^iron-log-/.test(String(request.meta.key)))) && (getApp().options.projectId ?? process.env.GCLOUD_PROJECT) !== "sandman-combat-staging") {
    throw new HttpsError("failed-precondition", "Automatic session awards are disabled outside staging.");
  }
  const mk = monthKey(now);
  const athleteRef = db.doc(`athletes/${request.uid}`);
  const canonicalLogRef = db.collection("xpLogs").doc();

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(athleteRef);
    if (!snap.exists) throw new HttpsError("not-found", `athlete not found: ${request.uid}`);
    const athlete = snap.data() || {};
    const testingState = String(athlete?.testing?.state ?? "").toUpperCase();
    if (["COOLDOWN", "FREEZE"].includes(testingState) || String(athlete?.status ?? "").toUpperCase() === "FROZEN") {
      throw new HttpsError("failed-precondition", testingState || "FROZEN");
    }

    const provisionalBase = classifyAthlete(athlete, request.uid);
    const progressionCycleId = String(athlete?.progressionCycle?.id ?? "").trim()
      || `legacy:${athleteTier(athlete, provisionalBase)}`;
    let trustedDiscipline = "";
    let trustedPracticeDayKey = "";
    let exactCoachVerifiedOverlap: Record<string, any> | null = null;
    let validationPinRef: FirebaseFirestore.DocumentReference | null = null;
    let validationPracticeDaysAfter: string[] | null = null;
    let validationPracticeNumber: number | null = null;
    let validationFullCreditEligible: boolean | null = null;
    let validationRequestedAmount: number | null = null;
    if (request.kind === "ATTENDANCE") {
      if (String(request.meta.source ?? "") === COACH_VERIFIED_PRACTICE_SOURCE) {
        trustedPracticeDayKey = requiredString(
          request.meta.sessionDateKey, "meta.sessionDateKey"
        );
        if (request.meta.practiceCategory === "weekend-clinic") {
          if (trustedPracticeDayKey !== pacificDayKey(now)) {
            throw new HttpsError("failed-precondition", "CLINIC_REQUIRES_CURRENT_PACIFIC_DATE");
          }
          request.amount = weekendClinicXp(trustedPracticeDayKey, request.meta.durationMinutes);
          Object.assign(request.meta, await requireClinicAwardAccess(tx, db, coachUid, request.uid, athlete, request.meta, now.toDate()));
        } else if (!isPracticeDayAllowed(trustedPracticeDayKey)) {
          throw new HttpsError(
            "failed-precondition", "COACH_VERIFIED_PRACTICE_BLOCKED_SUNDAY"
          );
        }
        if (trustedPracticeDayKey > pacificDayKey(now)) {
          throw new HttpsError(
            "invalid-argument", "COACH_VERIFIED_PRACTICE_DATE_IN_FUTURE"
          );
        }
        try {
          trustedDiscipline = normalizeLifetimeCombatDiscipline(
            requiredString(request.meta.discipline, "meta.discipline")
          );
        } catch (error: any) {
          throw new HttpsError(
            "invalid-argument",
            String(error?.message || "INVALID_COACH_VERIFIED_DISCIPLINE")
          );
        }
        request.meta.practiceKey = coachVerifiedPracticeKey(
          request.meta.practiceKey
        );
        delete request.meta.attendanceSessionId;
        delete request.meta.sessionId;
        delete request.meta.schema;
        delete request.meta.academyId;
        delete request.meta.roomId;
        request.meta.discipline = trustedDiscipline;
        request.meta.sessionDateKey = trustedPracticeDayKey;
        if (request.meta.practiceCategory !== "weekend-clinic") request.meta.durationMinutes = 60;
        request.meta.practiceEvidenceKey = attendancePracticeEvidenceKey(
          trustedPracticeDayKey, trustedDiscipline, request.meta.practiceKey
        );
      } else {
        const attendanceSessionId = requiredString(
          request.meta.attendanceSessionId, "meta.attendanceSessionId"
        );
        const attendanceSnap = await tx.get(db.doc(`attendance_sessions/${attendanceSessionId}`));
        if (!attendanceSnap.exists) {
          throw new HttpsError("failed-precondition", "TRUSTED_ATTENDANCE_SESSION_REQUIRED");
        }
        const session = attendanceSnap.data() || {};
        if (String(session.status ?? "").toLowerCase() !== "finalized" || session.finalized !== true) {
          throw new HttpsError("failed-precondition", "ATTENDANCE_SESSION_NOT_FINALIZED");
        }
        const presentIds = Array.isArray(session.presentIds) ? session.presentIds.map(String) : [];
        if (!presentIds.includes(request.uid)) {
          throw new HttpsError("failed-precondition", "ATHLETE_NOT_PRESENT_IN_ATTENDANCE_SESSION");
        }
        const trustedSessionId = String(session.sessionId || session.liveSessionId || attendanceSessionId);
        if (requiredString(request.meta.sessionId, "meta.sessionId") !== trustedSessionId) {
          throw new HttpsError("failed-precondition", "ATTENDANCE_SESSION_ID_MISMATCH");
        }
        trustedDiscipline = requiredString(session.discipline, "attendance discipline").toLowerCase();
        trustedPracticeDayKey = requiredString(session.sessionDateKey, "attendance sessionDateKey");
        if (!isPracticeDayAllowed(trustedPracticeDayKey)) {
          throw new HttpsError("failed-precondition", "ATTENDANCE_BLOCKED_SUNDAY");
        }
        request.meta.discipline = trustedDiscipline;
        request.meta.sessionDateKey = trustedPracticeDayKey;
        request.meta.durationMinutes = Number(session.durationMinutes ?? request.meta.durationMinutes ?? 60);
        const canonicalPracticeId = String(session.practiceId || "").trim();
        if (canonicalPracticeId && canonicalPracticeId !== attendanceSessionId) {
          throw new HttpsError("failed-precondition", "ATTENDANCE_PRACTICE_ID_MISMATCH");
        }
        if (canonicalPracticeId) {
          const practiceSnap = await tx.get(db.doc(`practiceSessions/${canonicalPracticeId}`));
          if (!practiceSnap.exists) throw new HttpsError("failed-precondition", "CANONICAL_PRACTICE_REQUIRED");
          const practice = practiceSnap.data() || {};
          const practiceDiscipline = normalizeLifetimeCombatDiscipline(
            requiredString(practice.discipline, "practice discipline")
          );
          const practiceDayKey = requiredString(practice.sessionDateKey || session.sessionDateKey, "practice sessionDateKey");
          if (practiceDiscipline !== normalizeLifetimeCombatDiscipline(trustedDiscipline)
            || practiceDayKey !== trustedPracticeDayKey) {
            throw new HttpsError("failed-precondition", "ATTENDANCE_PRACTICE_CONTEXT_MISMATCH");
          }
          trustedDiscipline = practiceDiscipline;
          request.meta.discipline = practiceDiscipline;
          request.meta.canonicalEntryMode = String(practice.entryMode || "normal");
          const practiceKey = String(practice.practiceKey || "").trim();
          request.meta.practiceEvidenceKey = practiceKey
            ? attendancePracticeEvidenceKey(trustedPracticeDayKey, trustedDiscipline, practiceKey)
            : attendancePracticeEvidenceKey(trustedPracticeDayKey, trustedDiscipline, `attendance-${canonicalPracticeId}`);
          if (practiceKey && String(practice.coachUid || "").trim()) {
            const coachIdentity = [
              "coach-practice", String(practice.coachUid), trustedPracticeDayKey,
              trustedDiscipline, coachVerifiedPracticeKey(practiceKey),
            ].join(":");
            const overlapSnap = await tx.get(db.collection("xpAwardReceipts").doc(
              awardReceiptKey(request.uid, coachIdentity)
            ));
            exactCoachVerifiedOverlap = overlapSnap.exists ? (overlapSnap.data()?.result || {}) : null;
          }
        } else {
          request.meta.practiceEvidenceKey = attendancePracticeEvidenceKey(
            trustedPracticeDayKey, normalizeLifetimeCombatDiscipline(trustedDiscipline), `attendance-${attendanceSessionId}`
          );
        }
      }
    }

    if (request.kind === "ATTENDANCE") {
      const assessmentQuery =
        db.collection("athleteAssessmentPins")
          .where("athleteUid", "==", request.uid)
          .limit(10);

      const assessmentSnapshot =
        await tx.get(assessmentQuery);

      const activeValidationDoc =
        assessmentSnapshot.docs.find((docSnap) => {
          const pin = docSnap.data() || {};
          const status =
            String(pin.status || "")
              .trim()
              .toUpperCase();

          const claimed =
            String(
              pin.claimedExperience?.priorExperience ||
              ""
            )
              .trim()
              .toLowerCase();

          return (
            claimed === "yes" &&
            [
              "ASSESSMENT_NEEDED",
              "IN_ASSESSMENT"
            ].includes(status)
          );
        });

      if (activeValidationDoc) {
        const pin =
          activeValidationDoc.data() || {};

        const priorDays =
          Array.isArray(pin.validationPracticeDays)
            ? [
                ...new Set(
                  pin.validationPracticeDays
                    .map(String)
                    .filter(Boolean)
                )
              ]
            : [];

        const existingIndex =
          priorDays.indexOf(
            trustedPracticeDayKey
          );

        const practiceNumber =
          existingIndex >= 0
            ? existingIndex + 1
            : priorDays.length + 1;

        if (practiceNumber === 1) {
          const observation =
            pin.validationObservations &&
            typeof pin.validationObservations === "object"
              ? pin.validationObservations[
                  trustedPracticeDayKey
                ]
              : null;

          validationPinRef =
            activeValidationDoc.ref;

          validationPracticeNumber =
            practiceNumber;

          validationFullCreditEligible =
            validationObservationFullCredit(
              observation
            );

          validationRequestedAmount =
            Number(request.amount);

          if (
            !validationFullCreditEligible &&
            Number(request.amount) > 5
          ) {
            request.amount = 5;
          }

          request.meta.validationGuardrail = {
            active: true,
            practiceNumber,
            halfCreditXp: 5,
            fullCreditEligible:
              validationFullCreditEligible,
            requestedAmount:
              validationRequestedAmount,
            authoritativeAmount:
              Number(request.amount)
          };

          validationPracticeDaysAfter =
            existingIndex >= 0
              ? priorDays
              : [
                  ...priorDays,
                  trustedPracticeDayKey
                ];
        }
      }
    }

    let spartanCompletion: ReturnType<typeof spartanRefs> | undefined;
    let spartanAlreadyApproved = false;
    let ironAutoCompletion: { ref: FirebaseFirestore.DocumentReference; logKey: string; mirrorLatest: boolean } | undefined;
    let honorAutoCompletion: { ref: FirebaseFirestore.DocumentReference; key: string } | undefined;
    if (spartan) {
      if (!spartan.automatic) {
        await requireSpartanCoach(tx, db, coachUid, athlete);
        if (coachUid === (athlete.authUid ?? request.uid)) {
          throw new HttpsError("permission-denied", "Athletes cannot verify their own Spartan evidence.");
        }
      }
      const refs = spartanRefs(db, request.uid, spartan.sessionN);
      const [sessionSnap, progressSnap] = await Promise.all([tx.get(refs.session), tx.get(refs.progress)]);
      const session = sessionSnap.data();
      const expectedTrack = provisionalBase === "F8" ? "f8" : "f4";
      if (expectedTrack === "f8") requireSpartanYouthEligibility(athlete);
      if (!session || session.revision !== spartan.revision || session.track !== expectedTrack || session.sessionN !== spartan.sessionN
        || !["submitted", "approved"].includes(session.status)
        || typeof session.evidence !== "string" || !session.evidence.trim()
        || !session.submittedAt || !session.submittedBy) {
        throw new HttpsError("failed-precondition", "Coach verification requires submitted Spartan evidence.");
      }
      spartanAlreadyApproved = session.status === "approved";
      if (!spartanAlreadyApproved && (progressSnap.data()?.nextSessionN ?? 1) !== spartan.sessionN) {
        throw new HttpsError("failed-precondition", "This Spartan session is not next in the athlete's progression.");
      }
      request.amount = spartanAward();
      if (spartan.automatic && !spartanAlreadyApproved) {
        const settings = (await tx.get(db.doc("sessionAutoAwardSettings/staging"))).data();
        const decision = pendingSessionAutoAward({
          program: "spartan",
          status: session.status,
          complete: session.submittedBy === (athlete.authUid ?? request.uid),
          flagged: session.flagged === true || session.reviewHold === true,
          submittedAtMs: session.submittedAt?.toMillis?.(),
          enabledSinceMs: settings?.enabledSince?.toMillis?.(),
          nowMs: now.toMillis(),
          alreadyAwarded: false,
        });
        if (settings?.enabled !== true || !Array.isArray(settings?.syntheticAthleteIds)
            || !settings.syntheticAthleteIds.includes(request.uid) || !decision) {
          throw new HttpsError("failed-precondition", "No currently eligible staging Spartan award.");
        }
        request.amount = decision.amount;
      }
      request.meta.sessionAwardMode = spartan.automatic ? "automatic" : "coach";
      request.meta.authoritativeAmount = request.amount;
      spartanCompletion = refs;
    } else if (request.kind === "STRENGTH" || request.kind === "HONOR") {
      const expectedSource = request.kind === "STRENGTH" ? "lane-review" : "honor_lane_review";
      if (String(request.meta.source ?? "") !== expectedSource) {
        throw new HttpsError("failed-precondition", `TRUSTED_${request.kind}_SOURCE_REQUIRED`);
      }
      const key = requiredString(request.meta.key, "meta.key");
      const submissionRef = db.doc(`laneSubmissions/${request.uid}`);
      const submissionSnap = await tx.get(submissionRef);
      const submissionData = submissionSnap.data() || {};
      const ironLog = /^iron-log-(\d{4}-\d{2}-\d{2}_\d{4})$/.exec(key)?.[1];
      const entry = ironLog ? submissionData.strength_iron_logs?.[ironLog] : submissionData[key];
      if (!entry || typeof entry !== "object") {
        throw new HttpsError("failed-precondition", "TRUSTED_LANE_SUBMISSION_REQUIRED");
      }
      const isYouthAssignment = String(entry.lane ?? "").toLowerCase() === "conditioning"
        && String(entry.track ?? "").toLowerCase() === "f8"
        && String(entry.assignmentId ?? "").trim().length > 0;
      if (isYouthAssignment) {
        const assignment = submissionData.conditioning_assignment;
        request.amount = deriveYouthAssignmentAward(entry, request.kind, assignment);
        request.meta.authoritativeAmount = request.amount;
        request.meta.submissionLane = String(entry.lane ?? "");
        request.meta.primaryLane = String(assignment?.primaryLane ?? "");
        request.meta.assignmentId = String(assignment?.assignmentId ?? "");
      } else if (request.kind === "STRENGTH") {
        if (provisionalBase === "F8" && !resolveF8RemoteAccess(athlete).strength && entry.status !== "closed" && entry.status !== "approved") {
          throw new HttpsError("failed-precondition", "Youth remote Strength eligibility required.");
        }
        if (ironLog) {
          if (entry.kind !== "iron" || entry.lane !== "strength" || entry.completedPrescribedWork !== true
              || ![entry.day, entry.setsCompleted, entry.repsCompleted, entry.topSetReps, entry.topSetWeight]
                .every(value => typeof value === "number" && Number.isFinite(value) && value > 0)
              || ![entry.phase, entry.topMovement, entry.note].every(value => typeof value === "string" && value.trim())) {
            throw new HttpsError("failed-precondition", "Complete structured Iron Work evidence is required.");
          }
          const settings = (await tx.get(db.doc("sessionAutoAwardSettings/staging"))).data();
          if (!Array.isArray(settings?.syntheticAthleteIds) || !settings.syntheticAthleteIds.includes(request.uid)
              || !(athlete.synthetic === true || athlete.isSynthetic === true || athlete.testOnly === true)) {
            throw new HttpsError("failed-precondition", "Iron Work pilot is limited to approved synthetic athletes.");
          }
          request.meta.sessionAwardMode = autoIron ? "automatic" : "coach";
          if (entry.status === "pending") {
            const submittedAtMs = entry.submittedAt?.toMillis?.();
            if (autoIron) {
              const decision = pendingSessionAutoAward({
                program: "iron", status: entry.status, complete: true,
                flagged: entry.flagged === true || entry.reviewHold === true,
                submittedAtMs, enabledSinceMs: settings?.enabledSince?.toMillis?.(),
                nowMs: now.toMillis(), alreadyAwarded: false,
              });
              if (settings?.enabled !== true || !Array.isArray(settings?.syntheticAthleteIds)
                  || !settings.syntheticAthleteIds.includes(request.uid)
                  || autoIron.logKey !== ironLog || submittedAtMs !== autoIron.submittedAtMs || !decision) {
                throw new HttpsError("failed-precondition", "No currently eligible staging Iron Work award.");
              }
            } else if (entry.flagged === true || entry.reviewHold === true) {
              throw new HttpsError("failed-precondition", "Iron Work submission is on hold.");
            }
            ironAutoCompletion = { ref: submissionRef, logKey: ironLog,
              mirrorLatest: Number.isSafeInteger(submittedAtMs) &&
                submissionData.strength_iron_latest?.submittedAt?.toMillis?.() === submittedAtMs };
          }
        }
        request.amount = deriveTrustedStrengthAmount(entry);
        request.meta.authoritativeAmount = request.amount;
        request.meta.submissionLane = String(entry.lane ?? "");
      } else if (String(entry.lane ?? "").toLowerCase() !== "honor" || !honorSessionIdentity(key)) {
        throw new HttpsError("failed-precondition", "TRUSTED_HONOR_SUBMISSION_REQUIRED");
      } else {
        if (provisionalBase === "F8" && !resolveF8RemoteAccess(athlete).honor && entry.status !== "closed" && entry.status !== "approved") {
          throw new HttpsError("failed-precondition", "Youth remote Honor eligibility required.");
        }
        request.meta.sessionAwardMode = autoHonor ? "automatic" : "coach";
        if (autoHonor && entry.status !== "closed") {
          const settings = (await tx.get(db.doc("sessionAutoAwardSettings/staging"))).data();
          const submittedAtMs = entry.submittedAt?.toMillis?.();
          const decision = pendingSessionAutoAward({
            program: "honor", status: entry.status,
            complete: entry.athleteUid === request.uid && Number.isSafeInteger(entry.submissionRevision)
              && entry.submissionRevision >= 1 && typeof entry.body === "string"
              && !!entry.body.trim() && entry.body.length <= 12000,
            flagged: entry.flagged === true || entry.reviewHold === true,
            submittedAtMs, enabledSinceMs: settings?.enabledSince?.toMillis?.(),
            nowMs: now.toMillis(), alreadyAwarded: false,
          });
          if (settings?.enabled !== true || !Array.isArray(settings?.syntheticAthleteIds)
              || !settings.syntheticAthleteIds.includes(request.uid)
              || submittedAtMs !== autoHonor.submittedAtMs || !decision) {
            throw new HttpsError("failed-precondition", "No currently eligible staging Honor award.");
          }
          request.amount = decision.amount;
          honorAutoCompletion = { ref: submissionRef, key };
        }
      }
    }

    const competitionEvent = request.kind.startsWith("ARENA/") || request.kind.startsWith("CHAMPIONSHIP/")
      ? await validateCompetitionAward(tx, db, request, coachUid, athlete) : undefined;
    const awardIdentity = requestAwardIdentity(request);
    const receiptRef = db.collection("xpAwardReceipts").doc(
      awardReceiptKey(request.uid, awardIdentity)
    );
    const receiptSnap = await tx.get(receiptRef);
    if (spartan && receiptSnap.exists !== spartanAlreadyApproved) {
      throw new HttpsError("failed-precondition", "Spartan completion and its award receipt disagree.");
    }
    if (receiptSnap.exists) {
      const prior = receiptSnap.data()?.result || {};
      return {
        ...prior, ok: true, idempotent: true, duplicate: true,
        awardedAmount: Number(prior.awardedAmount ?? prior.amount ?? 0),
        delta: 0, amount: 0, lifetimeXpDelta: 0,
      };
    }
    if (request.kind === "STRENGTH" && String(request.meta.key).startsWith("iron-log-") && !ironAutoCompletion) {
      throw new HttpsError("failed-precondition", "Iron Work submission is already closed or not eligible.");
    }
    if (autoHonor && !honorAutoCompletion) {
      throw new HttpsError("failed-precondition", "Honor is already closed or is not eligible.");
    }
    if (exactCoachVerifiedOverlap) {
      const prior = exactCoachVerifiedOverlap;
      const aliasResult = {
        ...prior, ok: true, idempotent: true, duplicate: true,
        awardedAmount: Number(prior.awardedAmount ?? prior.amount ?? 0),
        delta: 0, amount: 0, lifetimeXpDelta: 0,
      };
      tx.create(receiptRef, {
        uid: request.uid, awardIdentity, progressionCycleId,
        kind: request.kind, source: "attendance-coach-verified-overlap",
        createdAt: now, logId: prior.logId || "", result: aliasResult,
      });
      return aliasResult;
    }

    if (shouldSuppressCombatAwardForRecovery({
      decay: athlete?.decay,
      awardKind: request.kind,
      attendanceSessionId: request.meta.attendanceSessionId,
    })) {
      throw new HttpsError(
        "failed-precondition",
        "DECAY_RECOVERY_PRACTICE_NO_XP"
      );
    }

    let canonicalCombatDiscipline: string | null = null;
    if (resolveLifetimeDomain(request.kind) === "COMBAT") {
      let storedEventDiscipline: string | null = null;
      if (request.kind.startsWith("ARENA/") || request.kind.startsWith("CHAMPIONSHIP/")) {
        try { storedEventDiscipline = competitionEventCombatDiscipline(competitionEvent); }
        catch (error: any) { throw new HttpsError("failed-precondition", String(error?.message)); }
      }
      try {
        canonicalCombatDiscipline = resolveAuthoritativeLifetimeCombatDiscipline({
          athlete,
          requestedDiscipline: request.meta.discipline,
          storedEventDiscipline,
        });
      } catch (error: any) {
        throw new HttpsError("failed-precondition",
          String(error?.message || "UNKNOWN_LIFETIME_COMBAT_DISCIPLINE"));
      }
      request.meta.discipline = canonicalCombatDiscipline;
    }

    const conflictingBonusKind = conflictingArenaBonusKind(request.kind);
    if (conflictingBonusKind) {
      const tournamentId = requiredString(request.meta.tournamentId, "meta.tournamentId");
      const conflictingIdentity = `arena:${tournamentId}:${arenaLayerKey(conflictingBonusKind)}`;
      const conflictingReceiptRef = db.collection("xpAwardReceipts").doc(
        awardReceiptKey(request.uid, conflictingIdentity)
      );
      if ((await tx.get(conflictingReceiptRef)).exists) {
        throw new HttpsError(
          "already-exists",
          "ARENA_PODIUM_SECOND_DIVISION_MUTUALLY_EXCLUSIVE"
        );
      }
    }

    const monthlyRoot = athlete.monthly && typeof athlete.monthly === "object" ? athlete.monthly : {};
    const monthly = monthlyRoot[mk] && typeof monthlyRoot[mk] === "object" ? monthlyRoot[mk] : {};
    let championshipAwarded = 0;
    let championshipLogId = "";
    let championshipKey = "";
    let championshipStateRef: FirebaseFirestore.DocumentReference | null = null;
    let practiceStateRef: FirebaseFirestore.DocumentReference | null = null;
    let practiceState: any = {};
    let disciplineState: FirebaseFirestore.DocumentData = {};
    let arenaEventStateRef: FirebaseFirestore.DocumentReference | null = null;
    let arenaEventState: any = {};
    if (request.kind.startsWith("CHAMPIONSHIP/")) {
      const tournamentId = requiredString(request.meta.tournamentId, "meta.tournamentId");
      const source = String(request.meta.source ?? "championship-arena");
      if (!new Set(["championship-arena", "declared-championship"]).has(source)) {
        throw new HttpsError("invalid-argument", "Invalid championship source");
      }
      championshipKey = championshipEventKey(request.uid, tournamentId, source);
      championshipStateRef = db.collection("championshipXpState").doc(championshipKey);
      const championshipState = await tx.get(championshipStateRef);
      championshipAwarded = Number(championshipState.data()?.awarded ?? 0);
      championshipLogId = String(championshipState.data()?.logId ?? "");
    }

    if (request.kind === "ATTENDANCE") {
      practiceStateRef = db.collection("f8PracticeDayState").doc(
        stateKey([request.uid, trustedPracticeDayKey, trustedDiscipline])
      );
      disciplineState = (await tx.get(practiceStateRef)).data() || {};
      // Every award also locks the athlete document. Sum all discipline counters
      // in that transaction so existing days and concurrent submissions share a cap.
      const dayStates = await tx.get(db.collection("f8PracticeDayState")
        .where("uid", "==", request.uid).where("dayKey", "==", trustedPracticeDayKey));
      const totals = dayStates.docs.reduce((sum, doc) => ({
        count: sum.count + Number(doc.get("count") || 0),
        xp: sum.xp + Number(doc.get("xp") || 0),
      }), { count: 0, xp: 0 });
      practiceState = { ...disciplineState, count: totals.count, xp: totals.xp };
      const evidenceKeys = Array.isArray(practiceState.evidenceKeys)
        ? practiceState.evidenceKeys.map(String).filter(Boolean) : [];
      const evidenceKey = requiredString(request.meta.practiceEvidenceKey, "attendance practice evidence");
      if (evidenceKeys.includes(evidenceKey)) {
        throw new HttpsError("already-exists", "ATTENDANCE_PRACTICE_ALREADY_AWARDED");
      }
      if (Number(disciplineState.count || 0) > 0 && evidenceKeys.length === 0
        && ["coach-directed", "after-the-fact"].includes(String(request.meta.canonicalEntryMode || ""))) {
        throw new HttpsError("failed-precondition", "AMBIGUOUS_LEGACY_COACH_VERIFIED_PRACTICE_OVERLAP");
      }
    }
    if (provisionalBase === "F8" && request.kind.startsWith("ARENA/")) {
      const tournamentId = requiredString(request.meta.tournamentId, "meta.tournamentId");
      arenaEventStateRef = db.collection("f8ArenaEventState").doc(stateKey([request.uid, tournamentId]));
      arenaEventState = (await tx.get(arenaEventStateRef)).data() || {};
    }

    if (request.kind.startsWith("CHAMPIONSHIP/")) {
      const target = CHAMPIONSHIP_TOTALS[request.kind.split("/")[1] as ChampionshipResult];
      if (target <= championshipAwarded) {
        return {
          ok: true, blocked: false, idempotent: true, duplicate: true,
          uid: request.uid, kind: request.kind, delta: 0, amount: 0, awardedAmount: 0,
          beforeXp: Number(athlete.xp ?? 0), afterXp: Number(athlete.xp ?? 0),
          lifetimeXpBefore: Number(athlete.lifetimeXp ?? 0),
          lifetimeXpAfter: Number(athlete.lifetimeXp ?? 0), lifetimeXpDelta: 0,
          xpCap: activeXpCap(athlete, provisionalBase),
          stripeCount: Number(athlete.stripeCount ?? 0),
          beforeStripeCount: Number(athlete.stripeCount ?? 0),
          earnedStripe: false, becameEligible: false,
          athleteName: athlete.publicName || athlete.fullName || athlete.name || request.uid,
          parentUid: athlete.parentUid || null, base: provisionalBase,
          tier: athleteTier(athlete, provisionalBase), monthKey: mk,
          logId: championshipLogId,
        };
      }
    }

    const plan = buildAwardPlan({ athlete, athleteId: request.uid, request, monthly,
      championshipAwarded, practiceState, arenaEventState });
    const lifetimeAward = buildLifetimeAwardUpdate(
      athlete,
      plan,
      canonicalCombatDiscipline
    );
    const lifetimeXp = lifetimeAward.effects;
    const beforeStripeCount = persistedStripeCount(plan.base, plan.tier, plan.beforeXp, plan.xpCap);
    const athletePatch: Record<string, any> = {
      xp: plan.afterXp,
      xpCap: plan.xpCap,
      stripeCount: plan.stripeCount,
      trackBase: plan.base,
      updatedAt: now,
    };
    if (plan.base === "F8") {
      const remoteAccess = resolveF8RemoteAccess({
        ...athlete,
        progressionTier: plan.tier,
        stripeCount: plan.stripeCount,
      });
      if (remoteAccess.strengthReached) athletePatch["unlocks.strength"] = true;
      if (remoteAccess.honorReached) athletePatch["unlocks.honor"] = true;
    }
    Object.assign(athletePatch, lifetimeAward.patch);
    if (plan.monthlyField && plan.monthlyAfter !== null) {
      athletePatch[`monthly.${mk}.${plan.monthlyField}`] = plan.monthlyAfter;
    }
    if (plan.bucketField && plan.delta !== 0) {
      athletePatch[plan.bucketField] = FieldValue.increment(plan.delta);
    }
    const ratio = plan.xpCap > 0 ? plan.afterXp / plan.xpCap : 0;
    const currentState = String(athlete?.testing?.state ?? "ACTIVE").toUpperCase();
    if ((currentState === "ACTIVE" || currentState === "TEMPLE") && ratio >= 1) {
      athletePatch["testing.state"] = "ELIGIBLE";
      athletePatch.tierStatus = "eligible";
      athletePatch["testing.testEligibleAt"] = now;
    } else if (currentState === "ACTIVE" && ratio >= 0.9) {
      athletePatch["testing.state"] = "TEMPLE";
      athletePatch.tierStatus = "temple";
      athletePatch["testing.templeEnteredAt"] = now;
    }
    tx.set(athleteRef, athletePatch, { merge: true });

    if (
      validationPinRef &&
      validationPracticeDaysAfter
    ) {
      tx.set(
        validationPinRef,
        {
          validationPracticeDays:
            validationPracticeDaysAfter,

          validationAttendanceLast: {
            dayKey:
              trustedPracticeDayKey,
            practiceNumber:
              validationPracticeNumber,
            fullCreditEligible:
              validationFullCreditEligible,
            requestedAmount:
              validationRequestedAmount,
            awardedAmount:
              plan.delta,
            updatedAt:
              now
          },

          updatedAt:
            now
        },
        {
          merge: true
        }
      );
    }

    const log = {
      createdAt: now, monthKey: mk, uid: request.uid, coachUid,
      kind: plan.kind, lane: plan.lane, amount: plan.delta,
      beforeXp: plan.beforeXp, afterXp: plan.afterXp, xpCap: plan.xpCap,
      lifetimeXpBefore: lifetimeXp.combinedBefore, lifetimeXpAfter: lifetimeXp.combinedAfter,
      lifetimeXpDelta: lifetimeXp.combinedLifetimeDelta,
      lifetimeXpDomain: lifetimeXp.domain,
      lifetimeXpSemantic: lifetimeXp.semantic,
      lifetimeXpComponentField: lifetimeXp.componentField,
      lifetimeXpComponentBefore: lifetimeXp.componentBefore,
      lifetimeXpComponentAfter: lifetimeXp.componentAfter,
      canonicalLifetimeCombatDiscipline:
        lifetimeAward.combatDiscipline?.canonicalDiscipline ?? null,
      disciplineMapApplied:
        lifetimeAward.combatDiscipline?.disciplineMapApplied ?? false,
      disciplineLifetimeBefore:
        lifetimeAward.combatDiscipline?.disciplineLifetimeBefore ?? null,
      disciplineLifetimeAfter:
        lifetimeAward.combatDiscipline?.disciplineLifetimeAfter ?? null,
      base: plan.base, tier: plan.tier, note: request.note,
      meta: { ...request.meta, source: plan.source, championshipTarget: plan.championshipTarget },
    };
    tx.set(canonicalLogRef, { ...log, awardIdentity, progressionCycleId });
    tx.set(db.collection("xp_logs").doc(canonicalLogRef.id), {
      ...log, awardIdentity, progressionCycleId, compatibilityMirror: true,
    });
    tx.set(db.collection("xp_monthly").doc(`${request.uid}_${mk}`), {
      uid: request.uid, month: mk,
      ...(plan.monthlyField && plan.monthlyAfter !== null ? { [plan.monthlyField]: plan.monthlyAfter } : {}),
      updatedAt: now, compatibilityMirror: true,
    }, { merge: true });
    if (championshipStateRef && plan.championshipTarget !== null) {
      tx.set(championshipStateRef, {
        uid: request.uid,
        tournamentId: request.meta.tournamentId,
        source: plan.source,
        awarded: plan.championshipTarget,
        logId: canonicalLogRef.id,
        updatedAt: now,
      }, { merge: true });
    }
    if (practiceStateRef && plan.practiceStateAfter) {
      const { xp, evidenceKeys } = plan.practiceStateAfter;
      tx.set(practiceStateRef, { uid: request.uid, dayKey: trustedPracticeDayKey,
        discipline: trustedDiscipline,
        count: Number(disciplineState.count || 0) + 1, evidenceKeys,
        xp: Number(disciplineState.xp || 0) + xp - practiceState.xp, updatedAt: now }, { merge: true });
    }
    if (arenaEventStateRef && plan.arenaEventStateAfter) {
      tx.set(arenaEventStateRef, { uid: request.uid, tournamentId: request.meta.tournamentId,
        ...plan.arenaEventStateAfter, updatedAt: now }, { merge: true });
    }
    const becameEligible = (currentState === "ACTIVE" || currentState === "TEMPLE") && ratio >= 1;
    const awardResult = { ok: true, blocked: false, idempotent: false, duplicate: false,
      uid: request.uid, kind: plan.kind,
      delta: plan.delta, amount: plan.delta, awardedAmount: plan.delta,
      beforeXp: plan.beforeXp, afterXp: plan.afterXp,
      lifetimeXpBefore: lifetimeXp.combinedBefore, lifetimeXpAfter: lifetimeXp.combinedAfter,
      lifetimeXpDelta: lifetimeXp.combinedLifetimeDelta,
      lifetimeXpDomain: lifetimeXp.domain,
      lifetimeXpSemantic: lifetimeXp.semantic,
      lifetimeXpComponentField: lifetimeXp.componentField,
      lifetimeXpComponentBefore: lifetimeXp.componentBefore,
      lifetimeXpComponentAfter: lifetimeXp.componentAfter,
      canonicalLifetimeCombatDiscipline:
        lifetimeAward.combatDiscipline?.canonicalDiscipline ?? null,
      disciplineMapApplied:
        lifetimeAward.combatDiscipline?.disciplineMapApplied ?? false,
      disciplineLifetimeBefore:
        lifetimeAward.combatDiscipline?.disciplineLifetimeBefore ?? null,
      disciplineLifetimeAfter:
        lifetimeAward.combatDiscipline?.disciplineLifetimeAfter ?? null,
      xpCap: plan.xpCap, stripeCount: plan.stripeCount, beforeStripeCount,
      earnedStripe: plan.stripeCount > beforeStripeCount, becameEligible,
      athleteName: athlete.publicName || athlete.fullName || athlete.name || request.uid,
      parentUid: athlete.parentUid || null,
      base: plan.base, tier: plan.tier, monthKey: mk, logId: canonicalLogRef.id,
      awardIdentity, progressionCycleId };
    tx.create(receiptRef, {
      uid: request.uid, awardIdentity, progressionCycleId,
      kind: plan.kind, source: plan.source,
      ...(request.meta.sessionAwardMode ? { sessionAwardMode: request.meta.sessionAwardMode } : {}),
      ...(request.kind === "ARENA/DUAL_READY" ? { outcome: request.meta.outcome } : {}),
      createdAt: now, logId: canonicalLogRef.id, result: awardResult,
    });
    if (ironAutoCompletion) {
      const { ref, logKey, mirrorLatest } = ironAutoCompletion;
      const fields = { status: "closed", closedAt: now, awardMode: autoIron ? "automatic" : "coach",
        awardedXp: awardResult.delta, awardReceiptId: receiptRef.id };
      const prefixes = [`strength_iron_logs.${logKey}`, ...(mirrorLatest ? ["strength_iron_latest"] : [])];
      tx.update(ref, Object.fromEntries(prefixes.flatMap(prefix =>
        Object.entries(fields).map(([key, value]) => [`${prefix}.${key}`, value]))));
    }
    if (honorAutoCompletion) {
      const { ref, key } = honorAutoCompletion;
      tx.update(ref, {
        [`${key}.status`]: "closed", [`${key}.closedAt`]: now,
        [`${key}.autoAwardedAt`]: now, [`${key}.awardMode`]: "automatic",
        [`${key}.awardedXp`]: awardResult.delta, [`${key}.awardReceiptId`]: receiptRef.id,
      });
    }
    if (spartan && spartanCompletion) {
      tx.update(spartanCompletion.session, {
        status: "approved", awardMode: spartan.automatic ? "automatic" : "coach",
        ...(spartan.automatic ? { autoAwardedAt: now } : { verifiedAt: now, verifiedBy: coachUid }),
        awardedXp: awardResult.delta, awardReceiptId: receiptRef.id,
      });
      tx.set(spartanCompletion.progress, { nextSessionN: spartan.sessionN + 1, updatedAt: now });
    }
    return awardResult;
  });

  if (shouldEmitAwardSideEffects(result)) try {
    const leaderboardTrack = result.base === "F8" ? "foundry8" : "foundry4";
    const entry = { uid: result.uid, xp: result.delta, kind: result.kind,
      base: result.base, tier: result.tier, sourceLogId: result.logId, createdAt: now };
    await Promise.all([
      db.collection("leaderboards").doc(leaderboardTrack).collection("months")
        .doc(result.monthKey).collection("entries").add(entry),
      db.collection("leaderboards").doc(leaderboardTrack).collection("lifetime")
        .doc("summary").collection("entries").add(entry),
    ]);
  } catch (error) {
    console.error("[authoritativeXpService] compatibility leaderboard write failed", error);
  }
  if (shouldEmitAwardSideEffects(result)) await emitParentSignalsBestEffort(result);
  return result;
}

export type AuthoritativeAwardFunction = typeof awardXpAuthoritatively;

export async function dispatchAuthoritativeXp(
  coachUid: string,
  payload: any,
  award: AuthoritativeAwardFunction = awardXpAuthoritatively
) {
  return award(coachUid, payload);
}
