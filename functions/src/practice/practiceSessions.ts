import { createHash } from "node:crypto";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import { COACH_STAFF_ROLES, normalizeStaffRole, requireActiveStaff } from "../services/staffAuthorization";
import {
  classifyPracticeAthleteEligibility,
  athleteScheduleDisciplineIds,
  PracticeAthleteEligibility,
  staffLocationIds,
} from "../schedules/crossTrainingPolicy";
import { resolveQualifyingRecoveryPractice } from "../modules/decay/decayRecoveryPolicy";
import { awardReceiptKey, coachVerifiedPracticeKey, practiceDayStateKey } from "../services/authoritativeXpService";

const PRACTICE_STAFF_ROLES = COACH_STAFF_ROLES;
const EXECUTION_MODES = new Set(["auto", "manual", "hybrid", "quick", "checked-in"]);
const MEMORY_OPERATIONS = new Set(["plan", "worked", "reflection", "execution-observation", "execution-command", "execution-state", "actuals-draft", "actuals-verify"]);
const EXECUTION_ACTUALS_VERSION = "sandman-execution-actuals-v1";
const EXECUTION_ACTIONS = new Set([
  "start", "pause", "resume", "skip", "advance", "complete", "early-complete",
  "phase-complete", "drill-complete",
]);
const ACTUAL_OUTCOMES = new Set(["completed", "modified", "skipped", "not-observed"]);
const EXECUTION_COMMANDS = new Set([
  "start", "pause", "resume", "skip", "advance", "end", "adjust-current-time",
  "switch-drill", "switch-group", "substitute-drill", "adjust-future-block",
]);
const MAX_PLAN_VERSION = 10_000;
const PRACTICE_ENTRY_MODES = new Set(["normal", "coach-directed", "after-the-fact"]);
const CANONICAL_PRACTICE_PROGRAMS = Object.freeze([
  { program: "youth-z2h-wrestling", discipline: "wrestling", journey: "Z2H", locations: ["santa-ynez-valley"] },
  { program: "youth-z2h-muay-thai", discipline: "muay-thai", journey: "Z2H", locations: ["santa-ynez-valley"] },
  { program: "teen-p2l-wrestling", discipline: "wrestling", journey: "P2L", locations: ["santa-ynez-valley"] },
  { program: "teen-p2l-boxing", discipline: "boxing", journey: "P2L", locations: ["santa-ynez-valley"] },
  { program: "fitness-striking", discipline: "striking", journey: "", locations: ["santa-ynez-valley"] },
]);

function requireDocumentId(value: unknown, field: string): string {
  const id = requiredString(value, field);
  if (id.length > 160 || id.includes("/") || id === "." || id === ".." || /[\u0000-\u001f\u007f]/.test(id)) {
    throw new HttpsError("invalid-argument", `${field} is invalid.`);
  }
  return id;
}

function requireBoundedNumber(value: unknown, field: string, minimum: number, maximum: number, integer = false): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number < minimum || number > maximum || (integer && !Number.isInteger(number))) {
    throw new HttpsError("invalid-argument", `${field} is invalid.`);
  }
  return number;
}

function requiredString(value: unknown, field: string): string {
  const normalized = String(value ?? "").trim();
  if (!normalized) throw new HttpsError("invalid-argument", `${field} is required.`);
  return normalized;
}

function requirePracticeLocation(actor: Awaited<ReturnType<typeof requireActiveStaff>>, locationId: string) {
  if (["admin", "system_admin"].includes(actor.role)) return;
  if (!staffLocationIds(actor.staff).includes(locationId)) {
    throw new HttpsError("permission-denied", "Practice location is outside the staff member's authorized scope.");
  }
}

function pacificPracticeDayKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function requireSessionDateKey(value: unknown): string {
  const dateKey = requiredString(value, "sessionDateKey");
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) throw new HttpsError("invalid-argument", "sessionDateKey must use YYYY-MM-DD.");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw new HttpsError("invalid-argument", "sessionDateKey is not a valid calendar date.");
  }
  if (dateKey > pacificPracticeDayKey()) throw new HttpsError("invalid-argument", "sessionDateKey cannot be in the future.");
  return dateKey;
}

function requireCanonicalPracticeProgram(program: unknown, disciplineValue: unknown, locationId: string) {
  const programId = requiredString(program, "program");
  const discipline = normalizePracticeDiscipline(requiredString(disciplineValue, "discipline"));

  // Attendance-first practices intentionally defer route selection until the
  // checked-in roster is known. This sentinel remains location-scoped and does
  // not prescribe curriculum by itself.
  if (programId === "attendance-routed" && discipline === "unassigned") {
    return { program: programId, discipline, journey: "" };
  }

  const policy = CANONICAL_PRACTICE_PROGRAMS.find((item) => item.program === programId);
  if (!policy || policy.discipline !== discipline || !policy.locations.includes(locationId)) {
    throw new HttpsError("failed-precondition", "This program and discipline are not available at the selected location.");
  }
  return { program: programId, discipline, journey: policy.journey };
}

function canonicalPracticeIdentity(input: { entryMode: string; sessionDateKey: string; locationId: string; discipline: string; program: string; practiceKey: string; }) {
  return ["canonical-practice-v1", input.entryMode, input.sessionDateKey, input.locationId, input.discipline, input.program, input.practiceKey].join("|");
}

function canonicalPracticeId(identity: string) {
  return `practice_${createHash("sha256").update(identity).digest("hex").slice(0, 32)}`;
}

function compactString(value: unknown, max = 240): string {
  return String(value ?? "").trim().slice(0, max);
}

function attendanceAthleteSummary(athleteId: string, athlete: Record<string, any>, eligibility?: PracticeAthleteEligibility) {
  return {
    id: athleteId,
    uid: athlete.uid || athleteId,
    name: athlete.name || athlete.publicName || athlete.fullName || athleteId,
    publicName: athlete.publicName || "",
    fullName: athlete.fullName || "",
    program: athlete.program || "",
    journey: athlete.journey || "",
    profileType: athlete.profileType || "",
    ladderKey: athlete.ladderKey || "",
    tier: athlete.tier || "",
    rank: athlete.rank || "",
    homeLocationId: eligibility?.homeLocationId || "",
    attendanceLocationId: eligibility?.hostLocationId || "",
    attendanceEligibility: eligibility?.kind || "local",
    crossTrainingAssignmentId: eligibility?.assignmentId || "",
  };
}

async function resolvePracticeAthleteEligibility(
  reader: { get: (target: any) => Promise<any> },
  db: FirebaseFirestore.Firestore,
  args: { athleteId: string; athlete: Record<string, any>; hostLocationId: string; disciplineId: string; }
): Promise<PracticeAthleteEligibility> {
  const assignmentsSnap = await reader.get(
    db.collection("athleteCrossTrainingAssignments").where("athleteId", "==", args.athleteId)
  );
  return classifyPracticeAthleteEligibility({
    ...args,
    assignments: assignmentsSnap.docs.map((snap: any) => ({ id: snap.id, ...(snap.data() || {}) })),
  });
}

function compactCards(value: unknown, blockId = "") {
  if (!Array.isArray(value)) return [];
  if (value.length > 80) throw new HttpsError("invalid-argument", "Session memory cannot contain more than 80 cards.");
  const cards = value.map((item: any) => {
    const title = compactString(item?.title, 160);
    const href = compactString(item?.href, 500);
    const skillId = compactString(item?.skillId || item?.skill, 120);
    const familyId = compactString(item?.familyId || item?.family, 120);
    const cardId = compactString(item?.cardId || item?.id || href || skillId || familyId, 500);
    const groupId = compactString(item?.groupId, 120);
    const athleteIds = [...new Set((Array.isArray(item?.athleteIds) ? item.athleteIds : [])
      .map((athleteId: unknown) => compactString(athleteId, 160)).filter(Boolean))].slice(0, 100);
    if (!cardId) throw new HttpsError("invalid-argument", "Every session-memory card requires an identity.");
    return {
      cardId,
      blockId: compactString(item?.blockId || blockId, 120),
      title,
      href,
      skillId,
      familyId,
      discipline: normalizePracticeDiscipline(item?.discipline),
      groupId,
      athleteIds,
    };
  });
  const byId = new Map<string, (typeof cards)[number]>();
  cards.forEach((card) => byId.set(`${card.cardId}::${card.groupId}`, card));
  return [...byId.values()];
}

function compactPlanningContext(value: unknown) {
  const input: any = value && typeof value === "object" ? value : {};
  const sourceInput = input.planningSources && typeof input.planningSources === "object" ? input.planningSources : {};
  const planningSources = {
    tierWaves: sourceInput.tierWaves === true,
    systemSuggestions: sourceInput.systemSuggestions === true,
    coachInput: sourceInput.coachInput === true,
  };
  const groups = (Array.isArray(input.groups) ? input.groups : []).slice(0, 4).map((group: any) => ({
    groupId: compactString(group?.groupId, 120),
    waveKey: compactString(group?.waveKey, 120),
    waveState: compactString(group?.waveState, 40),
    systemSuggestionState: compactString(group?.systemSuggestionState, 80),
    coachDisposition: compactString(group?.coachDisposition, 40),
    originalCarryForwardNote: compactString(group?.originalCarryForwardNote, 1000),
    currentCoachNote: compactString(group?.currentCoachNote, 1000),
    coachAdjustment: compactString(group?.coachAdjustment, 2000),
  })).filter((group: any) => group.groupId);
  return { planningSources, groups, focus: compactString(input.focus, 2000), evidenceEffect: "none" };
}

function normalizePracticeDiscipline(value: unknown): string {
  const discipline = compactString(value, 80).toLowerCase().replace(/[\s_]+/g, "-");
  if (["kickboxing", "kick-boxing", "muaythai", "muay-thai"].includes(discipline)) return "muay-thai";
  return discipline;
}

function finalizedParticipants(attendance: Record<string, any>) {
  const present = Array.isArray(attendance.present) ? attendance.present : [];
  const byId = new Map<string, Record<string, any>>();
  present.forEach((athlete: any) => {
    const athleteId = requireDocumentId(athlete?.id || athlete?.uid, "present athleteId");
    byId.set(athleteId, athlete || {});
  });
  const presentIds = Array.isArray(attendance.presentIds) ? attendance.presentIds : [];
  presentIds.forEach((value: unknown) => {
    const athleteId = requireDocumentId(value, "present athleteId");
    if (!byId.has(athleteId)) byId.set(athleteId, {});
  });
  return [...byId.entries()].map(([athleteId, athlete]) => ({ athleteId, athlete }));
}

function athleteSessionWorkedMemory(practice: Record<string, any>, discipline: string, athleteId: string) {
  const source = Array.isArray(practice?.sessionMemory?.workedCards)
    ? practice.sessionMemory.workedCards
    : [];
  const cards = compactCards(source)
    .filter((card) => (!card.discipline || card.discipline === discipline)
      && (!card.groupId || !card.athleteIds.length || card.athleteIds.includes(athleteId)))
    .map(({ cardId, blockId, skillId, familyId, title, groupId }) => ({
      cardId, blockId, skillId, familyId, title, groupId,
    }));
  const skillMap = new Map<string, { skillId: string; familyId: string }>();
  cards.forEach(({ skillId, familyId }) => {
    if (!skillId && !familyId) return;
    const key = `${skillId}__${familyId}`;
    if (!skillMap.has(key)) skillMap.set(key, { skillId, familyId });
  });
  return { workedCards: cards, workedSkillRefs: [...skillMap.values()] };
}

function athleteSessionRecord(args: {
  practiceId: string;
  attendance: Record<string, any>;
  practice: Record<string, any>;
  athleteId: string;
  athlete: Record<string, any>;
  now: FirebaseFirestore.FieldValue;
}) {
  const discipline = normalizePracticeDiscipline(args.attendance.discipline || args.practice.discipline);
  const worked = athleteSessionWorkedMemory(args.practice, discipline, args.athleteId);
  return {
    practiceId: args.practiceId,
    attendanceSessionId: args.practiceId,
    athleteId: args.athleteId,
    attendance: { status: "present", finalizedAt: args.attendance.finalizedAt || args.now },
    sessionDate: compactString(args.attendance.sessionDateKey, 80),
    locationId: compactString(args.practice.locationId || args.practice.academyId, 160),
    roomId: compactString(args.practice.roomId, 160),
    discipline,
    journey: compactString(args.athlete.journey || args.practice.journey, 120),
    program: compactString(args.athlete.program || args.practice.program, 160),
    rankSnapshot: compactString(args.athlete.rank, 120),
    tierSnapshot: compactString(args.athlete.tier, 120),
    workedCards: worked.workedCards,
    workedSkillRefs: worked.workedSkillRefs,
    createdAt: args.now,
    updatedAt: args.now,
    finalizedAt: args.attendance.finalizedAt || args.now,
    sourceVersion: 1,
  };
}

function sameIds(left: unknown, right: unknown) {
  const normalize = (value: unknown) => [...new Set(
    (Array.isArray(value) ? value : []).map((item) => String(item || "").trim()).filter(Boolean)
  )].sort();
  const a = normalize(left);
  const b = normalize(right);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function qualifiesForDecayRecovery(practice: Record<string, any>) {
  const type = `${practice.journey || ""}-${practice.discipline || "practice"}`.toLowerCase();
  return ["attendance", "combat", "practice", "open_mat", "daily_grind", "tournament", "p2l", "z2h", "r2g", "q2m"]
    .some((token) => type.includes(token));
}

function compactBlocks(value: unknown) {
  if (!Array.isArray(value)) return [];
  if (value.length > 20) throw new HttpsError("invalid-argument", "Session memory cannot contain more than 20 blocks.");
  const blocks = value.map((item: any) => {
    const blockId = compactString(item?.blockId || item?.id || item?.slot, 120);
    if (!blockId) throw new HttpsError("invalid-argument", "Every session-memory block requires an identity.");
    const drillBlocks = (Array.isArray(item?.drillBlocks) ? item.drillBlocks : []).slice(0, 40).map((drill: any) => ({
      drillId: requireDocumentId(drill?.id, "drillId"),
      name: compactString(drill?.name, 160),
      groupIds: [...new Set((Array.isArray(drill?.innerDrill?.assignedGroupIds) ? drill.innerDrill.assignedGroupIds : [])
        .map((groupId: unknown) => compactString(groupId, 120)).filter(Boolean))],
      phases: (Array.isArray(drill?.innerDrill?.phases) ? drill.innerDrill.phases : []).slice(0, 100).map((phase: any) => ({
        phaseId: requireDocumentId(phase?.id, "phaseId"),
        kind: compactString(phase?.kind, 20),
        seconds: requireBoundedNumber(phase?.seconds, "phase seconds", 1, 14_400, true),
      })),
    }));
    return {
      blockId,
      title: compactString(item?.title || item?.label || item?.slot, 160),
      minutes: requireBoundedNumber(item?.minutes ?? 0, "block minutes", 0, 240),
      notes: compactString(item?.notes, 2000),
      cardIds: compactCards(item?.cards, blockId).map((card) => card.cardId),
      drillBlocks,
    };
  });
  const byId = new Map<string, (typeof blocks)[number]>();
  blocks.forEach((block) => byId.set(block.blockId, block));
  return [...byId.values()];
}

function compactExecutionObservation(value: any, practiceId: string, planVersion: number) {
  if (!value || value.contractVersion !== EXECUTION_ACTUALS_VERSION) {
    throw new HttpsError("invalid-argument", "Unsupported execution observation contract.");
  }
  if (requireDocumentId(value.practiceId, "observation practiceId") !== practiceId) {
    throw new HttpsError("invalid-argument", "Execution observation belongs to another practice.");
  }
  if (requireBoundedNumber(value.planVersion, "observation planVersion", 1, MAX_PLAN_VERSION, true) !== planVersion) {
    throw new HttpsError("failed-precondition", "Execution observation uses a stale practice plan.");
  }
  const action = compactString(value.action, 20).toLowerCase();
  if (!EXECUTION_ACTIONS.has(action)) throw new HttpsError("invalid-argument", "Unsupported execution observation action.");
  return {
    contractVersion: EXECUTION_ACTUALS_VERSION,
    eventId: requireDocumentId(value.eventId, "eventId"),
    sessionId: requireDocumentId(value.sessionId, "sessionId"),
    planVersion,
    action,
    blockId: requireDocumentId(value.blockId, "blockId"),
    drillId: value.drillId ? requireDocumentId(value.drillId, "drillId") : "",
    phaseId: value.phaseId ? requireDocumentId(value.phaseId, "phaseId") : "",
    phaseKind: compactString(value.phaseKind, 20),
    elapsedSeconds: requireBoundedNumber(value.elapsedSeconds, "elapsedSeconds", 0, 28_800, true),
    phaseElapsedSeconds: requireBoundedNumber(value.phaseElapsedSeconds, "phaseElapsedSeconds", 0, 14_400, true),
    observedOnly: true,
    athleteIds: [],
  };
}

function compactExecutionCommand(value: any, practiceId: string, sessionId: string, planVersion: number) {
  if (!value || value.contractVersion !== "sandman-execution-control-v1") {
    throw new HttpsError("invalid-argument", "Unsupported execution-control contract.");
  }
  if (requireDocumentId(value.practiceId, "command practiceId") !== practiceId
    || requireDocumentId(value.sessionId, "command sessionId") !== sessionId) {
    throw new HttpsError("invalid-argument", "Execution command belongs to another practice session.");
  }
  if (requireBoundedNumber(value.planVersion, "command planVersion", 1, MAX_PLAN_VERSION, true) !== planVersion) {
    throw new HttpsError("failed-precondition", "Execution command uses a stale practice plan.");
  }
  const type = compactString(value.type, 40).toLowerCase();
  if (!EXECUTION_COMMANDS.has(type)) throw new HttpsError("invalid-argument", "Unsupported execution command.");
  return {
    contractVersion: "sandman-execution-control-v1",
    commandId: requireDocumentId(value.commandId, "commandId"),
    practiceId, sessionId, planVersion, type,
    blockId: value.blockId ? requireDocumentId(value.blockId, "command blockId") : "",
    drillId: value.drillId ? requireDocumentId(value.drillId, "command drillId") : "",
    groupId: value.groupId ? requireDocumentId(value.groupId, "command groupId") : "",
    seconds: requireBoundedNumber(value.seconds ?? 0, "command seconds", 0, 28_800, true),
    replacementDrillId: value.replacementDrillId ? requireDocumentId(value.replacementDrillId, "replacement drillId") : "",
  };
}

function compactExecutionState(value: any, sessionId: string) {
  if (!value || value.contractVersion !== "sandman-execution-control-v1"
    || requireDocumentId(value.sessionId, "state sessionId") !== sessionId) {
    throw new HttpsError("invalid-argument", "Unsupported execution state.");
  }
  return {
    contractVersion: "sandman-execution-control-v1", sessionId,
    running: value.running === true, paused: value.paused === true, complete: value.complete === true,
    index: requireBoundedNumber(value.index ?? 0, "state index", 0, 100, true),
    blockId: value.blockId ? requireDocumentId(value.blockId, "state blockId") : "",
    drillId: value.drillId ? requireDocumentId(value.drillId, "state drillId") : "",
    groupId: value.groupId ? requireDocumentId(value.groupId, "state groupId") : "",
    elapsedSeconds: requireBoundedNumber(value.elapsedSeconds ?? 0, "state elapsedSeconds", 0, 28_800, true),
    remainingSeconds: requireBoundedNumber(value.remainingSeconds ?? 0, "state remainingSeconds", 0, 28_800, true),
  };
}

function compactActualEntries(value: unknown) {
  if (!Array.isArray(value) || value.length > 100) throw new HttpsError("invalid-argument", "Actuals require at most 100 entries.");
  return value.map((item: any) => {
    const outcome = compactString(item?.outcome, 20).toLowerCase();
    if (!ACTUAL_OUTCOMES.has(outcome)) throw new HttpsError("invalid-argument", "Unsupported actual-work outcome.");
    return {
      blockId: requireDocumentId(item?.blockId, "actual blockId"),
      drillId: item?.drillId ? requireDocumentId(item.drillId, "actual drillId") : "",
      phaseId: item?.phaseId ? requireDocumentId(item.phaseId, "actual phaseId") : "",
      outcome,
      executedSeconds: requireBoundedNumber(item?.executedSeconds ?? 0, "actual executedSeconds", 0, 28_800, true),
      groupIds: [...new Set((Array.isArray(item?.groupIds) ? item.groupIds : []).map((id: unknown) => requireDocumentId(id, "actual groupId")))],
      athleteIds: [...new Set((Array.isArray(item?.athleteIds) ? item.athleteIds : []).map((id: unknown) => requireDocumentId(id, "actual athleteId")))],
      note: compactString(item?.note, 500),
    };
  });
}

function requirePracticeOwner(actor: Awaited<ReturnType<typeof requireActiveStaff>>, practice: Record<string, any>) {
  requirePracticeLocation(actor, requiredString(practice.locationId || practice.academyId, "practice locationId"));
  if (normalizeStaffRole(actor.role) !== "admin" && String(practice.coachUid || "") !== actor.uid) {
    throw new HttpsError("permission-denied", "Only the Coach who opened this practice may update its session memory.");
  }
}

export const openPracticeSession = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(
    request.auth.uid,
    PRACTICE_STAFF_ROLES,
    "Active Coach or staff access required."
  );
  const input = request.data || {};
  const liveSessionId = requiredString(input.liveSessionId, "liveSessionId");
  const roomId = requiredString(input.roomId, "roomId");
  const locationId = requiredString(input.locationId || input.academyId, "locationId");
  requirePracticeLocation(actor, locationId);
  const discipline = requiredString(input.discipline, "discipline").toLowerCase();
  const sessionDateKey = input.sessionDateKey ? requireSessionDateKey(input.sessionDateKey) : "";
  const requestedPracticeId = input.practiceId ? requireDocumentId(input.practiceId, "practiceId") : "";
  const executionModeInput = String(input.executionMode || "").trim().toLowerCase();
  if (executionModeInput && !EXECUTION_MODES.has(executionModeInput)) {
    throw new HttpsError("invalid-argument", "executionMode is invalid.");
  }
  const db = getFirestore();
  const practiceRef = requestedPracticeId
    ? db.doc(`practiceSessions/${requestedPracticeId}`)
    : db.collection("practiceSessions").doc();
  const now = FieldValue.serverTimestamp();
  let idempotent = false;

  await db.runTransaction(async (tx) => {
    const existing = await tx.get(practiceRef);
    const current = existing.data() || {};
    if (requestedPracticeId && !existing.exists) {
      throw new HttpsError("not-found", "The supplied practiceId does not exist.");
    }
    if (existing.exists) {
      idempotent = true;
      requirePracticeLocation(actor, requiredString(current.locationId || current.academyId, "practice locationId"));
      if (normalizeStaffRole(actor.role) !== "admin" && String(current.coachUid || "") !== actor.uid) {
        throw new HttpsError("permission-denied", "Only the Coach who opened this practice may resume it.");
      }
      if (String(current.status || "").toLowerCase() !== "active") {
        throw new HttpsError("failed-precondition", "This practice is no longer active.");
      }
      if (String(current.locationId || current.academyId || "") !== locationId) {
        throw new HttpsError("failed-precondition", "Practice location cannot change while resuming.");
      }
      if (String(current.roomId || "") !== roomId) {
        throw new HttpsError("failed-precondition", "Practice room cannot change while resuming.");
      }
      if (String(current.liveSessionId || "") !== liveSessionId) {
        throw new HttpsError("failed-precondition", "Practice live-session identity cannot change while resuming.");
      }

      // Once athletes are checked in, the participation record owns the session
      // context. A resume may refresh planning details, but must not silently move
      // those athletes to a different discipline, journey, program, or focus tier.
      const attendanceSnap = await tx.get(db.doc(`attendance_sessions/${practiceRef.id}`));
      const attendance = attendanceSnap.data() || {};
      const hasParticipants = Number(attendance.checkedInCount || 0) > 0
        || (Array.isArray(attendance.checkedInIds) && attendance.checkedInIds.length > 0)
        || (Array.isArray(attendance.checkedIn) && attendance.checkedIn.length > 0);
      if (hasParticipants) {
        const stableContext = [
          ["discipline", String(current.discipline || "").toLowerCase(), discipline],
          ["journey", String(current.journey || ""), String(input.journey || "").trim()],
          ["program", String(current.program || ""), String(input.program || "").trim()],
          ["tier", String(current.tier || ""), String(input.tier || "").trim()],
          ["week", String(current.week || ""), String(input.week || "").trim()],
        ];
        const changed = stableContext.find(([field, before, after]) => {
          if (before === after) return false;
          const lateBindable = before === ""
            || (field === "discipline" && before === "unassigned");
          return !lateBindable;
        });
        if (changed) {
          throw new HttpsError("failed-precondition", `Practice ${changed[0]} cannot change after check-in begins.`);
        }
      }
    }

    const executionMode = executionModeInput || String(current.executionMode || "").trim().toLowerCase();
    const practice = {
      practiceId: practiceRef.id,
      liveSessionId,
      locationId,
      academyId: locationId,
      roomId,
      coachUid: existing.exists ? String(current.coachUid || actor.uid) : actor.uid,
      coachRole: existing.exists ? String(current.coachRole || actor.role) : actor.role,
      status: "active",
      entryMode: existing.exists ? String(current.entryMode || "normal") : "normal",
      ...(sessionDateKey ? { sessionDateKey } : {}),
      discipline,
      journey: String(input.journey || "").trim(),
      program: String(input.program || "").trim(),
      track: String(input.track || "").trim(),
      tier: String(input.tier || "").trim(),
      week: String(input.week || "").trim(),
      schema: String(input.schema || "").trim(),
      durationMinutes: requireBoundedNumber(input.durationMinutes ?? 0, "durationMinutes", 0, 480),
      ...(executionMode ? { executionMode } : {}),
      ...(existing.exists ? {} : { openedAt: now }),
      updatedAt: now,
      source: "session-builder",
    };

    if (existing.exists) tx.set(practiceRef, practice, { merge: true });
    else tx.create(practiceRef, practice);

    // Historical recovery may bind its route after attendance, but it must not
    // replace the current live-session pointer for the room.
    if (String(practice.entryMode || "normal") !== "after-the-fact") {
      tx.set(db.doc(`liveSessions/${liveSessionId}`), {
        practiceId: practiceRef.id,
        liveSessionId,
        locationId,
        academyId: locationId,
        roomId,
        coachUid: practice.coachUid,
        status: "ready",
        discipline,
        journey: practice.journey,
        ...(executionMode ? { executionMode } : {}),
        updatedAt: now,
      }, { merge: true });
    }
  });

  return { ok: true, practiceId: practiceRef.id, liveSessionId, status: "active", idempotent };
});

export const createOrRecoverCanonicalPractice = onCall((request) => handleCanonicalPractice(request));
export const recordCompletedPractice = onCall((request) => handleCanonicalPractice(request, true));

async function handleCanonicalPractice(request: CallableRequest, attendanceOnly = false) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach or Admin access required.");
  const input = request.data || {};
  const entryMode = compactString(input.entryMode, 40).toLowerCase();
  if (!PRACTICE_ENTRY_MODES.has(entryMode) || entryMode === "normal") {
    throw new HttpsError("invalid-argument", "entryMode must be coach-directed or after-the-fact.");
  }
  const locationId = requiredString(input.locationId, "locationId");
  requirePracticeLocation(actor, locationId);
  const sessionDateKey = requireSessionDateKey(input.sessionDateKey);
  const { program, discipline, journey } = requireCanonicalPracticeProgram(input.program, input.discipline, locationId);
  // A completed-practice entry may reuse a real practice already on record.
  // Never choose between ambiguous sessions on the Coach's behalf.
  if (attendanceOnly && entryMode !== "after-the-fact") {
    throw new HttpsError("invalid-argument", "Completed-practice entry must be after-the-fact.");
  }
  const durationMinutes = attendanceOnly && input.lookupOnly !== true
    ? requireBoundedNumber(input.durationMinutes, "durationMinutes", 1, 480, true) : undefined;
  const suppliedPracticeKey = compactString(input.practiceKey, 120);
  if (attendanceOnly && suppliedPracticeKey) coachVerifiedPracticeKey(suppliedPracticeKey);
  if (entryMode === "after-the-fact" && !suppliedPracticeKey) {
    throw new HttpsError("invalid-argument", "practiceKey is required for after-the-fact entry.");
  }
  if (suppliedPracticeKey && !/^[a-z0-9][a-z0-9._:-]{0,119}$/i.test(suppliedPracticeKey)) {
    throw new HttpsError("invalid-argument", "practiceKey is invalid.");
  }
  const practiceKey = suppliedPracticeKey || "coach-directed";
  const intendedSessionIdentity = canonicalPracticeIdentity({ entryMode, sessionDateKey, locationId, discipline, program, practiceKey });
  const practiceId = canonicalPracticeId(intendedSessionIdentity);
  const db = getFirestore();
  const practiceRef = db.doc(`practiceSessions/${practiceId}`);
  const matchingDay = db.collection("practiceSessions")
    .where("locationId", "==", locationId).where("sessionDateKey", "==", sessionDateKey);
  const candidateList = (rows: { id: string; data(): Record<string, any> }[]) => rows
    .flatMap((row) => {
      const p = row.data() || {};
      const status = String(p.status || "").toLowerCase();
      const existingDiscipline = normalizePracticeDiscipline(p.discipline);
      if (!["active", "closed"].includes(status) ||
        !["", "unassigned", discipline].includes(existingDiscipline)) return [];
      if (existingDiscipline === discipline &&
        p.program && !["attendance-routed", "manual-build", program].includes(String(p.program))) return [];
      return [{ practiceId: row.id, status, discipline: existingDiscipline, program: String(p.program || ""),
        key: String(p.practiceKey || ""), durationMinutes: Number(p.durationMinutes || 0),
        roomId: String(p.roomId || ""),
        openedAtLabel: p.openedAt?.toDate instanceof Function
          ? new Intl.DateTimeFormat("en-US", {timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit"}).format(p.openedAt.toDate())
          : "",
        usable: existingDiscipline === discipline && (status === "active" || status === "closed") }];
    });
  if (attendanceOnly && input.lookupOnly === true) {
    return { ok: true, candidates: candidateList((await matchingDay.get()).docs) };
  }
  let idempotent = false;
  let status = "active";

  await db.runTransaction(async (tx) => {
    const existing = await tx.get(practiceRef);
    if (existing.exists) {
      const current = existing.data() || {};
      if (String(current.intendedSessionIdentity || "") !== intendedSessionIdentity) {
        throw new HttpsError("already-exists", "The deterministic practice identity is already in use.");
      }
      requirePracticeLocation(actor, requiredString(current.locationId, "practice locationId"));
      status = requiredString(current.status, "practice status");
      idempotent = true;
      return;
    }
    if (attendanceOnly && candidateList((await tx.get(matchingDay)).docs).length) {
      throw new HttpsError("already-exists", "A practice may already exist. Look it up and choose the matching record.");
    }
    const now = FieldValue.serverTimestamp();
    tx.create(practiceRef, {
      practiceId, intendedSessionIdentity, sessionDateKey, entryMode, practiceKey,
      locationId, academyId: locationId, discipline, program,
      journey,
      roomId: compactString(input.roomId, 160),
      liveSessionId: compactString(input.liveSessionId, 160),
      coachUid: actor.uid, coachRole: actor.role,
      status: "active", source: "practice-entry", openedAt: now, updatedAt: now,
      ...(attendanceOnly ? { durationMinutes, attendanceOnly: true } : {}),
    });
  });

  return { ok: true, practiceId, status, entryMode, sessionDateKey, idempotent };
}

export const getPracticeAttendanceReview = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach or Admin access required.");
  const practiceId = requireDocumentId(request.data?.practiceId, "practiceId");
  const db = getFirestore();
  const practiceSnap = await db.doc(`practiceSessions/${practiceId}`).get();
  if (!practiceSnap.exists) throw new HttpsError("not-found", "Practice not found.");
  const practice = practiceSnap.data() || {};
  const locationId = requiredString(practice.locationId || practice.academyId, "practice locationId");
  requirePracticeLocation(actor, locationId);
  if (!["active", "closed"].includes(String(practice.status || "").toLowerCase())) {
    throw new HttpsError("failed-precondition", "Practice attendance is not available in this state.");
  }
  const [attendanceSnap, rosterSnap, athleteInputSnap] = await Promise.all([
    db.doc(`attendance_sessions/${practiceId}`).get(),
    db.collection("athletes").where("locationId", "==", locationId).get(),
    db.collection(`practiceSessions/${practiceId}/athletes`).get(),
  ]);
  const localRoster = rosterSnap.docs
    .map((snap): Record<string, any> => ({ athleteId: snap.id, ...(snap.data() || {}) }))
    .filter((athlete) => String(athlete.rosterStatus || "current").toLowerCase() === "current")
    .filter((athlete) => request.data?.includeXpStatus !== true ||
      athleteScheduleDisciplineIds(athlete).includes(normalizePracticeDiscipline(practice.discipline)) ||
      (attendanceSnap.data()?.presentIds || []).includes(athlete.athleteId))
    .map((athlete) => attendanceAthleteSummary(athlete.athleteId, athlete, {
      eligible: true, kind: "local", athleteId: athlete.athleteId,
      homeLocationId: locationId, hostLocationId: locationId, assignmentId: "", reason: "LOCAL_ENROLLMENT",
    }));
  const localIds = new Set(localRoster.map((athlete) => athlete.id));
  const checkedInVisitors = (Array.isArray(attendanceSnap.data()?.checkedIn) ? attendanceSnap.data()?.checkedIn : [])
    .filter((athlete: any) => athlete?.attendanceEligibility === "visitor" && !localIds.has(String(athlete.id || athlete.uid || "")))
    .map((athlete: any) => ({ ...athlete, id: String(athlete.id || athlete.uid || ""), uid: athlete.uid || athlete.id }));
  const roster = [...localRoster, ...checkedInVisitors];
  const athleteInputs = athleteInputSnap.docs.reduce<Record<string, any>>((result, snap) => {
    const input = snap.data()?.coachInput;
    if (input && typeof input === "object") result[snap.id] = input;
    return result;
  }, {});
  const attendance = attendanceSnap.data() || null;
  const xpStatus: Record<string, string> = {};
  if (request.data?.includeXpStatus === true && attendance?.finalized === true) {
    const ids = Array.isArray(attendance.presentIds) ? attendance.presentIds.map(String) : [];
    const practiceKey = String(practice.practiceKey || "").trim().toLowerCase();
    const discipline = normalizePracticeDiscipline(practice.discipline);
    const date = String(practice.sessionDateKey || "");
    const coachUid = String(practice.coachUid || "");
    const athletes = new Map(rosterSnap.docs.map((snap) => [snap.id, snap.data()]));
    const receiptReads = ids.map(async (id: string) => {
      const normal = db.doc(`xpAwardReceipts/${awardReceiptKey(id, `attendance:${practiceId}`)}`);
      const overlap = coachUid && practiceKey && date && discipline
        ? db.doc(`xpAwardReceipts/${awardReceiptKey(id, ["coach-practice", coachUid, date, discipline, practiceKey].join(":"))}`)
        : null;
      const creditOnDate = date && discipline
        ? db.doc(`f8PracticeDayState/${practiceDayStateKey(id, date, discipline)}`) : null;
      const [prior, standalone, dayState] = await Promise.all([normal.get(), overlap?.get(), creditOnDate?.get()]);
      if (prior.exists && prior.data()?.result?.ok === true) xpStatus[id] = "credited";
      else if (standalone?.exists && standalone.data()?.result?.ok === true) xpStatus[id] = "standalone";
      else {
        const decay = athletes.get(id)?.decay;
        if (String(decay?.recoveryCompletedAttendanceSessionId || "") === practiceId
          || ["DECAY_ACTIVE", "FROZEN"].includes(String(decay?.state || "").toUpperCase())) {
          xpStatus[id] = "recovery";
        } else if (Number(dayState?.data()?.count || 0) > 0) {
          xpStatus[id] = "review";
        }
      }
    });
    await Promise.all(receiptReads);
  }
  return { ok: true, practiceId, practice, attendance, roster, athleteInputs, xpStatus };
});

export const searchPracticeAttendanceAthletes = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach or Admin access required.");
  const practiceId = requireDocumentId(request.data?.practiceId, "practiceId");
  const search = compactString(request.data?.search, 120).toLowerCase();
  const guestLookupId = compactString(request.data?.guestLookupId, 160);
  const db = getFirestore();
  const practiceSnap = await db.doc(`practiceSessions/${practiceId}`).get();
  if (!practiceSnap.exists) throw new HttpsError("not-found", "Practice not found.");
  const practice = practiceSnap.data() || {};
  const hostLocationId = requiredString(practice.locationId || practice.academyId, "practice locationId");
  requirePracticeLocation(actor, hostLocationId);
  if (String(practice.status || "").toLowerCase() !== "active") {
    throw new HttpsError("failed-precondition", "Athlete search requires an active practice.");
  }
  const disciplineId = normalizePracticeDiscipline(practice.discipline);
  // An exact-ID guest lookup is discovery, never permission to check in.
  // Do not expose a cross-city name-search directory to location-scoped coaches.
  if (guestLookupId) {
    const id = requireDocumentId(guestLookupId, "guestLookupId");
    const visitorSnap = await db.doc(`athletes/${id}`).get();
    if (!visitorSnap.exists) return { ok: true, practiceId, guestCandidate: null };
    const visitor = visitorSnap.data() || {};
    const homeLocationId = String(visitor.locationId || visitor.academyLocationId || "").trim().toLowerCase();
    const tracks = athleteScheduleDisciplineIds(visitor);
    const current = String(visitor.rosterStatus || "current").trim().toLowerCase() === "current";
    if (!homeLocationId || homeLocationId === hostLocationId || !current || !tracks.includes(disciplineId)) {
      return { ok: true, practiceId, guestCandidate: null };
    }
    return { ok: true, practiceId, guestCandidate: {
      id, name: visitor.name || visitor.publicName || visitor.fullName || id,
      homeLocationId, discipline: disciplineId,
      journey: visitor.journey || visitor.programTrack || "",
      status: "approval-required",
    }};
  }
  const [localSnap, assignmentsSnap] = await Promise.all([
    db.collection("athletes").where("locationId", "==", hostLocationId).get(),
    db.collection("athleteCrossTrainingAssignments").where("hostLocationId", "==", hostLocationId).get(),
  ]);
  const assignmentsByAthlete = new Map<string, Array<Record<string, any> & { id: string }>>();
  assignmentsSnap.docs.forEach((snap) => {
    const assignment = { id: snap.id, ...(snap.data() || {}) } as Record<string, any> & { id: string };
    const athleteId = String(assignment.athleteId || assignment.athleteUid || "").trim();
    if (!athleteId) return;
    assignmentsByAthlete.set(athleteId, [...(assignmentsByAthlete.get(athleteId) || []), assignment]);
  });
  const local = localSnap.docs.map((snap) => ({ id: snap.id, data: snap.data() || {}, assignments: [] as Array<Record<string, any>> }));
  const visitorIds = [...assignmentsByAthlete.keys()].filter((athleteId) => !local.some((item) => item.id === athleteId));
  const visitorSnaps = visitorIds.length ? await db.getAll(...visitorIds.map((athleteId) => db.doc(`athletes/${athleteId}`))) : [];
  const candidates = [
    ...local,
    ...visitorSnaps.filter((snap) => snap.exists).map((snap) => ({
      id: snap.id, data: snap.data() || {}, assignments: assignmentsByAthlete.get(snap.id) || [],
    })),
  ];
  const athletes = candidates.flatMap((candidate) => {
    const eligibility = classifyPracticeAthleteEligibility({
      athleteId: candidate.id, athlete: candidate.data, hostLocationId, disciplineId,
      assignments: candidate.assignments,
    });
    if (!eligibility.eligible) return [];
    const summary = attendanceAthleteSummary(candidate.id, candidate.data, eligibility);
    const haystack = `${summary.name} ${summary.publicName} ${summary.fullName} ${summary.id}`.toLowerCase();
    return search && !haystack.includes(search) ? [] : [summary];
  }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return { ok: true, practiceId, hostLocationId, athletes };
});

export const updatePracticeCheckIn = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach or Admin access required.");
  const practiceId = requireDocumentId(request.data?.practiceId, "practiceId");
  const action = compactString(request.data?.action, 20).toLowerCase();
  if (!new Set(["start", "add", "remove", "submit", "request_guest", "approve_guest", "remove_guest"]).has(action)) {
    throw new HttpsError("invalid-argument", "Unsupported check-in action.");
  }
  const athleteId = ["add", "remove", "request_guest", "approve_guest", "remove_guest"].includes(action)
    ? requireDocumentId(request.data?.athleteId, "athleteId") : "";
  const db = getFirestore();
  const practiceRef = db.doc(`practiceSessions/${practiceId}`);
  const attendanceRef = db.doc(`attendance_sessions/${practiceId}`);
  let result: Record<string, any> = {};
  await db.runTransaction(async (tx) => {
    const practiceSnap = await tx.get(practiceRef);
    if (!practiceSnap.exists) throw new HttpsError("not-found", "Practice not found.");
    const practice = practiceSnap.data() || {};
    const locationId = requiredString(practice.locationId || practice.academyId, "practice locationId");
    requirePracticeLocation(actor, locationId);
    if (String(practice.status || "").toLowerCase() !== "active") {
      throw new HttpsError("failed-precondition", "Check-in requires an active practice.");
    }
    const attendanceSnap = await tx.get(attendanceRef);
    const existing = attendanceSnap.data() || {};
    if (["pending_review", "finalized"].includes(String(existing.status || "").toLowerCase())) {
      throw new HttpsError("failed-precondition", "This attendance record is already submitted.");
    }
    let athlete: Record<string, any> | null = null;
    let attendanceEligibility: PracticeAthleteEligibility | null = null;
    if (action === "add") {
      const athleteSnap = await tx.get(db.doc(`athletes/${athleteId}`));
      if (!athleteSnap.exists) throw new HttpsError("not-found", "Athlete not found.");
      athlete = athleteSnap.data() || {};
      attendanceEligibility = await resolvePracticeAthleteEligibility(tx, db, {
        athleteId, athlete, hostLocationId: locationId,
        disciplineId: normalizePracticeDiscipline(practice.discipline),
      });
      if (!attendanceEligibility.eligible) {
        throw new HttpsError("permission-denied", `Athlete is not authorized for this practice: ${attendanceEligibility.reason}`);
      }
    }
    // Arrival requests are not verified attendance. They carry no XP or group rights.
    const pendingGuests = new Map<string, Record<string, any>>(
      (Array.isArray(existing.pendingGuests) ? existing.pendingGuests : [])
        .map((item: any): [string, Record<string, any>] => [String(item.id || ""), item])
        .filter(([id]) => Boolean(id))
    );
    if (action === "request_guest") {
      const guestSnap = await tx.get(db.doc(`athletes/${athleteId}`));
      if (!guestSnap.exists) throw new HttpsError("not-found", "Athlete not found.");
      const guest = guestSnap.data() || {};
      const homeLocationId = String(guest.locationId || guest.academyLocationId || "").trim().toLowerCase();
      const tracks = athleteScheduleDisciplineIds(guest);
      const disciplineId = normalizePracticeDiscipline(practice.discipline);
      if (!homeLocationId || homeLocationId === locationId ||
          String(guest.rosterStatus || "current").toLowerCase() !== "current" ||
          !tracks.includes(disciplineId)) {
        throw new HttpsError("permission-denied", "Not eligible to request visiting check-in.");
      }
      if (pendingGuests.size >= 100 && !pendingGuests.has(athleteId)) {
        throw new HttpsError("resource-exhausted", "Guest arrival list is full.");
      }
      pendingGuests.set(athleteId, {
        id: athleteId,
        name: String(guest.name || guest.publicName || guest.fullName || athleteId).slice(0, 160),
        homeLocationId,
        status: "pending-verification",
        requestedAt: Timestamp.now(),
      });
    }
    if (action === "remove_guest") pendingGuests.delete(athleteId);
    if (action === "approve_guest") {
      if (!pendingGuests.has(athleteId)) throw new HttpsError("failed-precondition", "Guest arrival request not found.");
      const guestSnap = await tx.get(db.doc(`athletes/${athleteId}`));
      if (!guestSnap.exists) throw new HttpsError("not-found", "Athlete not found.");
      athlete = guestSnap.data() || {};
      attendanceEligibility = await resolvePracticeAthleteEligibility(tx, db, {
        athleteId, athlete, hostLocationId: locationId,
        disciplineId: normalizePracticeDiscipline(practice.discipline),
      });
      if (!attendanceEligibility.eligible || attendanceEligibility.kind !== "visitor") {
        throw new HttpsError("permission-denied", `Guest cannot be checked in: ${attendanceEligibility.reason}. Confirm an approved, active cross-training assignment for this practice location and discipline.`);
      }
      pendingGuests.delete(athleteId);
    }
    const checkedIn = new Map<string, Record<string, any>>(
      (Array.isArray(existing.checkedIn) ? existing.checkedIn : [])
        .map((item: any): [string, Record<string, any>] => [String(item.id || item.uid || ""), item])
        .filter(([id]) => Boolean(id))
    );
    const now = FieldValue.serverTimestamp();
    if ((action === "add" || action === "approve_guest") && athlete) {
      checkedIn.set(athleteId, {
        ...attendanceAthleteSummary(athleteId, athlete, attendanceEligibility || undefined),
        checkedInAt: Timestamp.now(),
      });
    }
    if (action === "remove") checkedIn.delete(athleteId);
    if (action === "submit" && checkedIn.size === 0) {
      throw new HttpsError("failed-precondition", "At least one athlete must be checked in before review.");
    }
    const sessionDateKey = practice.sessionDateKey || requireSessionDateKey(
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
    );
    const values = [...checkedIn.values()];
    const ids = [...checkedIn.keys()];
    result = {
      ...existing, practiceId, sessionId: practiceId,
      liveSessionId: practice.liveSessionId || "", locationId, academyId: locationId,
      roomId: practice.roomId || "", sessionDateKey,
      journey: practice.journey || "", discipline: normalizePracticeDiscipline(practice.discipline),
      type: `${practice.journey || "session"}-${practice.discipline || "practice"}`,
      coach: existing.coach || actor.uid, coachUid: actor.uid,
      notes: action === "start" ? compactString(request.data?.notes, 4000) : (existing.notes || ""),
      status: action === "submit" ? "pending_review" : "draft",
      readyForDailyGrind: false, finalized: false,
      checkedIn: values, checkedInIds: ids, checkedInCount: ids.length,
      pendingGuests: [...pendingGuests.values()],
      updatedAt: now, source: "athlete-check-in",
      ...(attendanceSnap.exists ? {} : { createdAt: now }),
      ...(action === "submit" ? { submittedAt: now, submittedBy: actor.uid } : {}),
    };
    tx.set(attendanceRef, result, { merge: true });
  });
  return { ok: true, practiceId, attendance: result };
});

export const finalizePracticeAttendance = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach or Admin access required.");
  const practiceId = requireDocumentId(request.data?.practiceId, "practiceId");
  const requestedPresentIds: string[] = [...new Set<string>(
    (Array.isArray(request.data?.presentIds) ? request.data.presentIds : [])
      .map((value: unknown) => requireDocumentId(value, "present athleteId"))
  )];
  if (!requestedPresentIds.length) throw new HttpsError("invalid-argument", "At least one verified participant is required.");
  const notes = compactString(request.data?.notes, 4000);
  const db = getFirestore();
  const practiceRef = db.doc(`practiceSessions/${practiceId}`);
  const attendanceRef = db.doc(`attendance_sessions/${practiceId}`);
  let idempotent = false;

  await db.runTransaction(async (tx) => {
    const [practiceSnap, attendanceSnap] = await Promise.all([tx.get(practiceRef), tx.get(attendanceRef)]);
    if (!practiceSnap.exists) throw new HttpsError("not-found", "Practice not found.");
    const practice = practiceSnap.data() || {};
    const locationId = requiredString(practice.locationId || practice.academyId, "practice locationId");
    requirePracticeLocation(actor, locationId);
    const practiceDiscipline = normalizePracticeDiscipline(practice.discipline);
    if (!practiceDiscipline || practiceDiscipline === "unassigned") {
      throw new HttpsError(
        "failed-precondition",
        "Choose the practice discipline before finalizing attendance for XP."
      );
    }
    const sessionDateKey = requireSessionDateKey(practice.sessionDateKey || attendanceSnap.data()?.sessionDateKey);
    const existing = attendanceSnap.data() || {};
    if (attendanceSnap.exists && String(existing.practiceId || practiceId) !== practiceId) {
      throw new HttpsError("failed-precondition", "Attendance identity does not match the canonical practice.");
    }
    const alreadyFinalized = String(existing.status || "").toLowerCase() === "finalized";
    if (alreadyFinalized && sameIds(existing.presentIds, requestedPresentIds) && String(existing.notes || "") === notes) {
      idempotent = true;
      return;
    }
    if (String(practice.status || "").toLowerCase() !== "active") {
      throw new HttpsError("failed-precondition", "Attendance can only be finalized while the practice remains active.");
    }

    const xpEvidence = await tx.get(
      db.collection("xpLogs").where("meta.attendanceSessionId", "==", practiceId).limit(1)
    );
    if (!xpEvidence.empty) {
      throw new HttpsError("failed-precondition", "Attendance cannot be corrected after attendance-linked XP has been awarded.");
    }
    if (alreadyFinalized) {
      throw new HttpsError("failed-precondition", "Finalized attendance cannot be materially changed in this workflow.");
    }

    const athleteRefs = requestedPresentIds.map((athleteId) => db.doc(`athletes/${athleteId}`));
    const athleteSnaps = await Promise.all(athleteRefs.map((ref) => tx.get(ref)));
    const athleteSessionRefs = requestedPresentIds.map((athleteId) => db.doc(`practiceSessions/${practiceId}/athletes/${athleteId}`));
    const athleteSessionSnaps = await Promise.all(athleteSessionRefs.map((ref) => tx.get(ref)));
    const assignmentSnaps = await Promise.all(requestedPresentIds.map((athleteId) => tx.get(
      db.collection("athleteCrossTrainingAssignments").where("athleteId", "==", athleteId)
    )));
    const athletes = athleteSnaps.map((snap, index) => {
      if (!snap.exists) throw new HttpsError("not-found", `Athlete not found: ${requestedPresentIds[index]}`);
      return snap.data() || {};
    });
    const now = FieldValue.serverTimestamp();
    const discipline = normalizePracticeDiscipline(practice.discipline);
    const eligibility = athletes.map((athlete, index) => classifyPracticeAthleteEligibility({
      athleteId: requestedPresentIds[index], athlete, hostLocationId: locationId, disciplineId: discipline,
      assignments: assignmentSnaps[index].docs.map((snap: any) => ({ id: snap.id, ...(snap.data() || {}) })),
    }));
    const deniedIndex = eligibility.findIndex((item) => !item.eligible);
    if (deniedIndex >= 0) {
      throw new HttpsError(
        "permission-denied",
        `Athlete is not authorized for this practice: ${requestedPresentIds[deniedIndex]} (${eligibility[deniedIndex].reason})`
      );
    }
    const present = athletes.map((athlete, index) => attendanceAthleteSummary(
      requestedPresentIds[index], athlete, eligibility[index]
    ));
    const checkedIn = Array.isArray(existing.checkedIn) ? existing.checkedIn : [];
    const checkedInIds = Array.isArray(existing.checkedInIds) ? existing.checkedInIds : [];
    const removedFromReviewIds = checkedInIds.filter((id: unknown) => !requestedPresentIds.includes(String(id)));
    const finalizedAttendance = {
      ...existing,
      practiceId, sessionId: practiceId, liveSessionId: practice.liveSessionId || existing.liveSessionId || "",
      locationId, academyId: locationId, roomId: practice.roomId || existing.roomId || "",
      sessionDateKey, journey: practice.journey || "", discipline,
      type: existing.type || `${practice.journey || "session"}-${discipline || "practice"}`,
      coach: existing.coach || actor.uid, coachUid: actor.uid, notes,
      checkedIn, checkedInIds, checkedInCount: checkedInIds.length,
      status: "finalized", readyForDailyGrind: true, finalized: true,
      finalizedAt: now, finalizedBy: actor.uid,
      present, presentIds: requestedPresentIds, presentCount: requestedPresentIds.length,
      removedFromReviewIds, updatedAt: now, source: "coach-attendance",
      ...(attendanceSnap.exists ? {} : { createdAt: now }),
    };
    tx.set(attendanceRef, finalizedAttendance, { merge: true });
    // Finalized participation becomes history evidence. Invalidate each
    // present athlete's discipline revision in the same transaction.
    for (const athleteId of requestedPresentIds) {
      tx.set(db.doc(`athletes/${athleteId}/historyRevisions/${discipline}`), {
        revision: FieldValue.increment(1),
        lastMutationKind: "attendance-finalization",
        lastPracticeId: practiceId,
        updatedAt: now,
      }, { merge: true });
    }

    athletes.forEach((athlete, index) => {
      const recovery = resolveQualifyingRecoveryPractice({
        decay: athlete.decay || {}, practiceKey: practiceId,
        qualifies: sessionDateKey === pacificPracticeDayKey() && qualifiesForDecayRecovery(practice),
      });
      const athletePatch: Record<string, any> = {
        // A historical attendance record is evidence for its own date. It must
        // not look like a fresh check-in or clear a newer inactivity lock.
        ...(sessionDateKey === pacificPracticeDayKey() ? {
          lastAttendanceAt: now, lastAttendanceType: finalizedAttendance.type,
          lastAttendanceCoach: actor.uid, lastAttendanceSessionId: practiceId,
        } : {}),
        updatedAt: now,
      };
      if (recovery.counts) {
        athletePatch["decay.recoveryDaysRequired"] = recovery.recoveryDaysRequired;
        athletePatch["decay.recoveryDaysCompleted"] = recovery.completedAfter;
        athletePatch["decay.recoveryLog"] = recovery.recoveryLogAfter;
        athletePatch["decay.lastRecoveryAt"] = now;
        athletePatch["decay.lastUpdatedAt"] = now;
        if (recovery.clearsRecoveryLock) {
          athletePatch["decay.state"] = "CLEAR";
          // Only release a tier freeze created by inactivity decay.
          if (String(athlete.decay?.state || "").toUpperCase() === "FROZEN"
            && String(athlete.tierStatus || "").toLowerCase() === "frozen") {
            athletePatch["tierStatus"] = "active";
          }
          athletePatch["decay.nextHitAt"] = null;
          athletePatch["decay.clearedAt"] = now;
          athletePatch["decay.resolutionStatus"] = "RECOVERY_REQUIREMENT_COMPLETED";
          athletePatch["decay.resolutionReason"] = "Recovered after 1 verified combat practice; historical decay retained.";
          athletePatch["decay.recoveryCompletedAttendanceSessionId"] = practiceId;
          athletePatch["decay.recoveryCompletedDateKey"] = sessionDateKey;
        }
      }
      tx.update(athleteRefs[index], athletePatch);
      if (!athleteSessionSnaps[index].exists) {
        tx.create(athleteSessionRefs[index], athleteSessionRecord({
          practiceId, attendance: finalizedAttendance, practice,
          athleteId: requestedPresentIds[index], athlete, now,
        }));
      }
    });
  });

  return { ok: true, practiceId, attendanceSessionId: practiceId, status: "finalized", idempotent };
});

export const completePracticeDailyGrind = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach or Admin access required.");
  const practiceId = requireDocumentId(request.data?.practiceId, "practiceId");
  const completedIds: string[] = [...new Set<string>(
    (Array.isArray(request.data?.athleteIds) ? request.data.athleteIds : [])
      .map((value: unknown) => requireDocumentId(value, "athleteId"))
  )];
  if (!completedIds.length) throw new HttpsError("invalid-argument", "At least one completed athlete is required.");
  const db = getFirestore();
  const practiceRef = db.doc(`practiceSessions/${practiceId}`);
  const attendanceRef = db.doc(`attendance_sessions/${practiceId}`);
  let remainingIds: string[] = [];
  let idempotent = false;
  await db.runTransaction(async (tx) => {
    const [practiceSnap, attendanceSnap] = await Promise.all([tx.get(practiceRef), tx.get(attendanceRef)]);
    if (!practiceSnap.exists) throw new HttpsError("not-found", "Practice not found.");
    const practice = practiceSnap.data() || {};
    requirePracticeLocation(actor, requiredString(practice.locationId || practice.academyId, "practice locationId"));
    if (!attendanceSnap.exists) throw new HttpsError("not-found", "Finalized attendance not found.");
    const attendance = attendanceSnap.data() || {};
    if (String(attendance.status || "").toLowerCase() !== "finalized" || attendance.finalized !== true) {
      throw new HttpsError("failed-precondition", "Attendance must be finalized before Daily Grind completion.");
    }
    const presentIds = Array.isArray(attendance.presentIds) ? attendance.presentIds.map(String) : [];
    if (completedIds.some((athleteId) => !presentIds.includes(athleteId))) {
      throw new HttpsError("failed-precondition", "Daily Grind completion includes an athlete not present in attendance.");
    }
    const receiptRefs = completedIds.map((athleteId) => db.doc(
      `xpAwardReceipts/${awardReceiptKey(athleteId, `attendance:${practiceId}`)}`
    ));
    const receiptSnaps = await Promise.all(receiptRefs.map((ref) => tx.get(ref)));
    if (receiptSnaps.some((snap) => !snap.exists || snap.get("result.ok") !== true)) {
      throw new HttpsError("failed-precondition", "Verified attendance XP receipts are required before clearing readiness.");
    }
    const priorCompleted = Array.isArray(attendance.dailyGrindCompletedIds)
      ? attendance.dailyGrindCompletedIds.map(String) : [];
    const mergedCompleted = [...new Set([...priorCompleted, ...completedIds])];
    remainingIds = presentIds.filter((athleteId) => !mergedCompleted.includes(athleteId));
    const alreadyComplete = sameIds(priorCompleted, mergedCompleted)
      && Boolean(attendance.readyForDailyGrind) === (remainingIds.length > 0);
    if (alreadyComplete) {
      idempotent = true;
      return;
    }
    const now = FieldValue.serverTimestamp();
    tx.update(attendanceRef, {
      dailyGrindCompletedIds: mergedCompleted,
      dailyGrindRemainingIds: remainingIds,
      readyForDailyGrind: remainingIds.length > 0,
      dailyGrindUpdatedAt: now,
      ...(remainingIds.length === 0 ? { dailyGrindCompletedAt: now, dailyGrindCompletedBy: actor.uid } : {}),
    });
  });
  return { ok: true, practiceId, readyForDailyGrind: remainingIds.length > 0, remainingIds, idempotent };
});

export const savePracticeAthleteInput = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach or Admin access required.");
  const practiceId = requireDocumentId(request.data?.practiceId, "practiceId");
  const athleteId = requireDocumentId(request.data?.athleteId, "athleteId");
  const coachObservation = compactString(request.data?.coachObservation, 4000);
  const developmentNote = compactString(request.data?.developmentNote, 4000);
  const db = getFirestore();
  const practiceRef = db.doc(`practiceSessions/${practiceId}`);
  const attendanceRef = db.doc(`attendance_sessions/${practiceId}`);
  const athleteSessionRef = practiceRef.collection("athletes").doc(athleteId);

  await db.runTransaction(async (tx) => {
    const [practiceSnap, attendanceSnap, athleteSessionSnap] = await Promise.all([
      tx.get(practiceRef), tx.get(attendanceRef), tx.get(athleteSessionRef),
    ]);
    if (!practiceSnap.exists) throw new HttpsError("not-found", "Practice not found.");
    const practice = practiceSnap.data() || {};
    requirePracticeOwner(actor, practice);
    if (!attendanceSnap.exists) throw new HttpsError("failed-precondition", "Finalized attendance is required before athlete input.");
    const attendance = attendanceSnap.data() || {};
    if (String(attendance.practiceId || "") !== practiceId
      || String(attendance.status || "").toLowerCase() !== "finalized"
      || attendance.finalized !== true) {
      throw new HttpsError("failed-precondition", "Matching finalized attendance is required before athlete input.");
    }
    const presentIds = Array.isArray(attendance.presentIds) ? attendance.presentIds.map(String) : [];
    if (!presentIds.includes(athleteId)) {
      throw new HttpsError("failed-precondition", "Athlete input is limited to verified present athletes.");
    }
    if (!athleteSessionSnap.exists) {
      throw new HttpsError("failed-precondition", "Canonical athlete-session memory is required before athlete input.");
    }
    const now = FieldValue.serverTimestamp();
    tx.set(athleteSessionRef, {
      coachInput: {
        coachObservation,
        developmentNote,
        savedAt: now,
        coachUid: actor.uid,
      },
      updatedAt: now,
    }, { merge: true });
  });
  return { ok: true, practiceId, athleteId };
});

export const getPracticeSession = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach or staff access required.");
  const practiceId = requireDocumentId(request.data?.practiceId, "practiceId");
  const snap = await getFirestore().doc(`practiceSessions/${practiceId}`).get();
  if (!snap.exists) throw new HttpsError("not-found", "Practice not found.");
  requirePracticeLocation(actor, requiredString(snap.data()?.locationId || snap.data()?.academyId, "practice locationId"));
  return { ok: true, practiceId: snap.id, practice: snap.data() || {} };
});

export const savePracticeSessionMemory = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(
    request.auth.uid,
    PRACTICE_STAFF_ROLES,
    "Active Coach or Admin access required."
  );
  const input = request.data || {};
  const practiceId = requireDocumentId(input.practiceId, "practiceId");
  const operation = compactString(input.operation, 40).toLowerCase();
  if (!MEMORY_OPERATIONS.has(operation)) {
    throw new HttpsError("invalid-argument", "Unsupported session-memory operation.");
  }

  const db = getFirestore();
  const ref = db.doc(`practiceSessions/${practiceId}`);
  let idempotent = false;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Practice not found.");
    const practice = snap.data() || {};
    requirePracticeOwner(actor, practice);
    const status = String(practice.status || "").toLowerCase();
    if (operation !== "reflection" && status !== "active") {
      throw new HttpsError("failed-precondition", "Closed practices cannot change plan or worked memory.");
    }
    if (operation === "reflection" && !["active", "closed"].includes(status)) {
      throw new HttpsError("failed-precondition", "Practice reflection cannot be saved in this state.");
    }

    const now = FieldValue.serverTimestamp();
    if (operation === "plan") {
      if (practice.sessionMemory?.executionStartedAt) {
        throw new HttpsError("failed-precondition", "The practice plan cannot change after execution starts.");
      }
      const planVersion = requireBoundedNumber(input.planVersion ?? 1, "planVersion", 1, MAX_PLAN_VERSION, true);
      const plannedBlocks = compactBlocks(input.plannedBlocks);
      const plannedCards = compactCards(input.plannedCards);
      const planningContext = compactPlanningContext(input.planningContext);
      const currentVersion = Number(practice.sessionMemory?.planVersion || 0);
      if (planVersion === currentVersion) {
        const exactRetry = JSON.stringify(practice.sessionMemory?.plannedBlocks || []) === JSON.stringify(plannedBlocks)
          && JSON.stringify(practice.sessionMemory?.plannedCards || []) === JSON.stringify(plannedCards)
          && JSON.stringify(practice.sessionMemory?.planningContext || {}) === JSON.stringify(planningContext);
        if (exactRetry) { idempotent = true; return; }
        throw new HttpsError("failed-precondition", "Practice plan version is stale or already belongs to different content.");
      }
      if (planVersion !== currentVersion + 1) {
        throw new HttpsError("failed-precondition", "Practice plan version must advance exactly once from the canonical plan.");
      }
      tx.update(ref, {
        "sessionMemory.planVersion": planVersion,
        "sessionMemory.plannedBlocks": plannedBlocks,
        "sessionMemory.plannedCards": plannedCards,
        "sessionMemory.planningContext": planningContext,
        "sessionMemory.planSavedAt": now,
        "sessionMemory.planSavedBy": actor.uid,
        updatedAt: now,
      });
      return;
    }

    if (operation === "worked") {
      const memory: any = practice.sessionMemory || {};
      const completedAt = Timestamp.now();
      const priorBlocks = Array.isArray(memory.workedBlocks) ? memory.workedBlocks : [];
      const priorCards = Array.isArray(memory.workedCards) ? memory.workedCards : [];
      const incomingBlocks = compactBlocks(input.workedBlocks);
      const incomingCards = compactCards(input.workedCards);
      const plannedBlocks = new Set(
        (Array.isArray(memory.plannedBlocks) ? memory.plannedBlocks : []).map((block: any) => String(block.blockId || ""))
      );
      const plannedCards = new Set(
        (Array.isArray(memory.plannedCards) ? memory.plannedCards : []).map((card: any) => `${String(card.cardId || "")}::${String(card.groupId || "")}`)
      );
      if (incomingBlocks.some((block) => !plannedBlocks.has(block.blockId))
        || incomingCards.some((card) => !plannedCards.has(`${card.cardId}::${card.groupId}`))) {
        throw new HttpsError("failed-precondition", "Worked memory must reference the saved practice plan.");
      }
      const blockMap = new Map(priorBlocks.map((block: any) => [String(block.blockId || ""), block]));
      incomingBlocks.forEach((block) => {
        if (!blockMap.has(block.blockId)) blockMap.set(block.blockId, { ...block, completedAt });
      });
      const cardMap = new Map(priorCards.map((card: any) => [`${String(card.cardId || "")}::${String(card.groupId || "")}`, card]));
      incomingCards.forEach((card) => {
        const key = `${card.cardId}::${card.groupId}`;
        if (!cardMap.has(key)) cardMap.set(key, { ...card, completedAt });
      });
      const patch: Record<string, any> = {
        "sessionMemory.workedBlocks": [...blockMap.values()].slice(0, 20),
        "sessionMemory.workedCards": [...cardMap.values()].slice(0, 80),
        "sessionMemory.executionUpdatedAt": now,
        updatedAt: now,
      };
      if (input.executionStarted === true && !memory.executionStartedAt) {
        patch["sessionMemory.executionStartedAt"] = now;
      }
      if (input.executionCompleted === true && !memory.executionCompletedAt) {
        patch["sessionMemory.executionCompletedAt"] = now;
      }
      tx.update(ref, patch);
      return;
    }

    if (operation === "execution-observation") {
      const memory: any = practice.sessionMemory || {};
      const planVersion = requireBoundedNumber(memory.planVersion, "saved planVersion", 1, MAX_PLAN_VERSION, true);
      const observation = compactExecutionObservation(input.observation, practiceId, planVersion);
      if (String(practice.liveSessionId || "") !== observation.sessionId) {
        throw new HttpsError("failed-precondition", "Execution observation belongs to another live session.");
      }
      const plannedBlock = (Array.isArray(memory.plannedBlocks) ? memory.plannedBlocks : [])
        .find((block: any) => String(block.blockId || "") === observation.blockId);
      if (!plannedBlock) throw new HttpsError("failed-precondition", "Execution observation must reference the saved practice plan.");
      const plannedDrill = observation.drillId
        ? (Array.isArray(plannedBlock.drillBlocks) ? plannedBlock.drillBlocks : [])
          .find((drill: any) => String(drill.drillId || "") === observation.drillId)
        : null;
      if (observation.drillId && !plannedDrill) throw new HttpsError("failed-precondition", "Execution drill must reference the saved practice plan.");
      if (observation.phaseId && !(Array.isArray(plannedDrill?.phases) ? plannedDrill.phases : [])
        .some((phase: any) => String(phase.phaseId || "") === observation.phaseId)) {
        throw new HttpsError("failed-precondition", "Execution phase must reference the saved practice plan.");
      }
      const prior = Array.isArray(memory.executionObservations) ? memory.executionObservations : [];
      const existing = prior.find((item: any) => String(item.eventId || "") === observation.eventId);
      if (existing) {
        const comparable = ({ observedAt: _observedAt, observedBy: _observedBy, sequence: _sequence, ...rest }: any) => rest;
        if (JSON.stringify(comparable(existing)) !== JSON.stringify(observation)) {
          throw new HttpsError("already-exists", "Execution event identity is already in use.");
        }
        idempotent = true;
        return;
      }
      if (prior.length >= 200) throw new HttpsError("resource-exhausted", "Execution observation limit reached.");
      tx.update(ref, {
        "sessionMemory.executionObservations": [...prior, {
          ...observation, sequence: prior.length + 1, observedAt: Timestamp.now(), observedBy: actor.uid,
        }],
        "sessionMemory.executionUpdatedAt": now,
        updatedAt: now,
      });
      return;
    }

    if (operation === "execution-command") {
      const memory: any = practice.sessionMemory || {};
      const planVersion = requireBoundedNumber(memory.planVersion, "saved planVersion", 1, MAX_PLAN_VERSION, true);
      const sessionId = requireDocumentId(practice.liveSessionId, "liveSessionId");
      const command = compactExecutionCommand(input.command, practiceId, sessionId, planVersion);
      const control: any = memory.executionControl || {};
      const version = Number(control.version || 0);
      const expectedVersion = requireBoundedNumber(input.expectedVersion ?? 0, "expected command version", 0, MAX_PLAN_VERSION, true);
      if (control.command?.commandId === command.commandId) { idempotent = true; return; }
      // Single outstanding command: never accept another until the controller acknowledges it.
      // This rejects rapid commands rather than silently overwriting an accepted instruction.
      if (Number(control.appliedVersion || 0) < version) {
        throw new HttpsError("failed-precondition", "Previous execution command is awaiting Big Clock acknowledgment. Retry after it is applied.");
      }
      if (expectedVersion !== version) {
        throw new HttpsError("aborted", "Execution command is stale. Reload the authoritative session state.");
      }
      const plannedBlocks = Array.isArray(memory.plannedBlocks) ? memory.plannedBlocks : [];
      const targetBlock = command.blockId
        ? plannedBlocks.find((item: any) => String(item.blockId || "") === command.blockId) : null;
      if (command.blockId && !targetBlock) throw new HttpsError("failed-precondition", "Command block is outside the approved plan.");
      const knownDrills = plannedBlocks.flatMap((block: any) => block.drillBlocks || []);
      if (command.drillId && !knownDrills.some((item: any) => String(item.drillId || "") === command.drillId)) {
        throw new HttpsError("failed-precondition", "Command drill is outside the approved plan.");
      }
      if (command.replacementDrillId && !knownDrills.some((item: any) => String(item.drillId || "") === command.replacementDrillId)) {
        throw new HttpsError("failed-precondition", "Replacement drill is outside the approved plan.");
      }
      const selectedDrillId = command.replacementDrillId || command.drillId;
      if (targetBlock && selectedDrillId && !(targetBlock.drillBlocks || [])
        .some((item: any) => String(item.drillId || "") === selectedDrillId)) {
        throw new HttpsError("failed-precondition", "Command drill does not belong to the selected practice block.");
      }
      const knownGroups = new Set((memory.planningContext?.groups || []).map((group: any) => String(group.groupId || "")));
      if (command.groupId && !knownGroups.has(command.groupId)) {
        throw new HttpsError("failed-precondition", "Command group is outside the approved plan.");
      }
      tx.update(ref, {
        "sessionMemory.executionControl": {
          ...control, version: version + 1,
          command: { ...command, issuedAt: Timestamp.now(), issuedBy: actor.uid },
          adjustments: [
            ...(Array.isArray(control.adjustments) ? control.adjustments : []),
            ...(["adjust-current-time", "switch-drill", "switch-group", "substitute-drill", "adjust-future-block"].includes(command.type)
              ? [{ ...command, commandVersion: version + 1, adjustedAt: Timestamp.now(), adjustedBy: actor.uid }] : []),
          ].slice(-100),
        },
        updatedAt: now,
      });
      return;
    }

    if (operation === "execution-state") {
      const memory: any = practice.sessionMemory || {};
      const sessionId = requireDocumentId(practice.liveSessionId, "liveSessionId");
      const control: any = memory.executionControl || {};
      const commandVersion = requireBoundedNumber(input.commandVersion ?? 0, "commandVersion", 0, MAX_PLAN_VERSION, true);
      if (commandVersion !== Number(control.version || 0)) {
        throw new HttpsError("aborted", "Execution state does not acknowledge the current command version.");
      }
      const state = compactExecutionState(input.state, sessionId);
      tx.update(ref, {
        "sessionMemory.executionControl.state": { ...state, acceptedAt: Timestamp.now(), acceptedBy: actor.uid },
        "sessionMemory.executionControl.appliedVersion": commandVersion,
        updatedAt: now,
      });
      return;
    }

    if (operation === "actuals-draft" || operation === "actuals-verify") {
      const memory: any = practice.sessionMemory || {};
      if (input.contractVersion !== EXECUTION_ACTUALS_VERSION) {
        throw new HttpsError("invalid-argument", "Unsupported actuals contract.");
      }
      const planVersion = requireBoundedNumber(input.planVersion, "planVersion", 1, MAX_PLAN_VERSION, true);
      if (planVersion !== Number(memory.planVersion || 0)) {
        throw new HttpsError("failed-precondition", "Actuals use a stale practice plan.");
      }
      if (input.practiceId !== practiceId || input.verifiedAt || input.verifiedBy || input.coachUid) {
        throw new HttpsError("invalid-argument", "Actuals identity and verification metadata are server-owned.");
      }
      const entries = compactActualEntries(input.entries);
      const plannedBlocks = Array.isArray(memory.plannedBlocks) ? memory.plannedBlocks : [];
      const plannedCards = Array.isArray(memory.plannedCards) ? memory.plannedCards : [];
      const planningGroups = Array.isArray(memory.planningContext?.groups) ? memory.planningContext.groups : [];
      const knownGroups = new Set([
        ...plannedCards.map((card: any) => String(card.groupId || "")),
        ...planningGroups.map((group: any) => String(group.groupId || "")),
        ...plannedBlocks.flatMap((block: any) => (block.drillBlocks || []).flatMap((drill: any) => drill.groupIds || [])),
      ].filter(Boolean));
      for (const entry of entries) {
        const block = plannedBlocks.find((item: any) => String(item.blockId || "") === entry.blockId);
        if (!block) throw new HttpsError("failed-precondition", "Actual work must reference the saved practice plan.");
        const drill = entry.drillId ? (block.drillBlocks || []).find((item: any) => item.drillId === entry.drillId) : null;
        if (entry.drillId && !drill) throw new HttpsError("failed-precondition", "Actual drill must reference the saved practice plan.");
        if (entry.phaseId && !(drill?.phases || []).some((phase: any) => phase.phaseId === entry.phaseId)) {
          throw new HttpsError("failed-precondition", "Actual phase must reference the saved practice plan.");
        }
        if (entry.groupIds.some((id: unknown) => !knownGroups.has(String(id)))) {
          throw new HttpsError("failed-precondition", "Actual group attribution is outside the approved plan.");
        }
      }
      const attendanceSnap = await tx.get(db.doc(`attendance_sessions/${practiceId}`));
      const attendance: any = attendanceSnap.data() || {};
      const authorizedAthletes = new Set([
        ...(Array.isArray(attendance.checkedInIds) ? attendance.checkedInIds : []),
        ...(Array.isArray(attendance.presentIds) ? attendance.presentIds : []),
      ].map(String));
      if (entries.some((entry: any) => entry.athleteIds.some((id: string) => !authorizedAthletes.has(id)))) {
        throw new HttpsError("failed-precondition", "Actual athlete attribution requires an athlete on the authorized practice roster.");
      }
      const verificationId = operation === "actuals-verify" ? requireDocumentId(input.verificationId, "verificationId") : "";
      if (operation === "actuals-verify" && verificationId !== `${practiceId}-${planVersion}-coach-actuals`) {
        throw new HttpsError("invalid-argument", "Verification identity does not match this practice plan.");
      }
      const record = {
        contractVersion: EXECUTION_ACTUALS_VERSION, practiceId,
        sessionId: compactString(practice.liveSessionId, 160),
        executionMode: compactString(practice.executionMode, 40),
        planVersion, entries,
        coachVerified: operation === "actuals-verify", xpEligible: false, progressionEligible: false,
        attendanceAuthority: false, closeoutFinalized: false,
      };
      if (operation === "actuals-draft") {
        if (memory.verifiedActuals) throw new HttpsError("failed-precondition", "Verified actuals cannot be overwritten by a draft.");
        tx.update(ref, {
          "sessionMemory.actualsDraft": { ...record, savedAt: now, savedBy: actor.uid }, updatedAt: now,
        });
        return;
      }
      if (memory.verifiedActuals) {
        if (memory.verifiedActuals.verificationId === verificationId
          && memory.verifiedActuals.verifiedBy === actor.uid
          && JSON.stringify(memory.verifiedActuals.entries || []) === JSON.stringify(entries)) {
          idempotent = true;
          return;
        }
        throw new HttpsError("failed-precondition", "Coach-verified actuals are immutable.");
      }
      tx.update(ref, {
        "sessionMemory.verifiedActuals": {
          ...record, verificationId, verifiedAt: now, verifiedBy: actor.uid,
        },
        "sessionMemory.actualsDraft": FieldValue.delete(),
        updatedAt: now,
      });
      return;
    }

    const memory: any = practice.sessionMemory || {};
    const reflection = {
      fearRating: compactString(input.reflection?.fearRating, 10),
      worked: compactString(input.reflection?.worked, 4000),
      needsWork: compactString(input.reflection?.needsWork, 4000),
      standout: compactString(input.reflection?.standout, 4000),
      coachNote: compactString(input.reflection?.coachNote, 4000),
    };
    if (status === "closed" && memory.reflectionFinalizedAt) {
      const stored = memory.reflection || {};
      const isExactRetry = stored.coachUid === actor.uid
        && stored.fearRating === reflection.fearRating
        && stored.worked === reflection.worked
        && stored.needsWork === reflection.needsWork
        && stored.standout === reflection.standout
        && String(stored.coachNote || "") === reflection.coachNote;
      if (isExactRetry) {
        idempotent = true;
        return;
      }
      throw new HttpsError("failed-precondition", "The final closed-practice reflection has already been saved.");
    }
    tx.update(ref, {
      "sessionMemory.reflection": {
        ...reflection,
        savedAt: now,
        coachUid: actor.uid,
      },
      ...(status === "closed" ? { "sessionMemory.reflectionFinalizedAt": now } : {}),
      updatedAt: now,
    });
  });

  return { ok: true, practiceId, operation, idempotent };
});

export const closePracticeSession = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach or staff access required.");
  const practiceId = requireDocumentId(request.data?.practiceId, "practiceId");
  const attendanceSessionId = requireDocumentId(request.data?.attendanceSessionId, "attendanceSessionId");
  if (attendanceSessionId !== practiceId) {
    throw new HttpsError("invalid-argument", "attendanceSessionId must match the canonical practiceId.");
  }
  const db = getFirestore();
  let idempotent = false;
  await db.runTransaction(async (tx) => {
    const ref = db.doc(`practiceSessions/${practiceId}`);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Practice not found.");
    const practice = snap.data() || {};
    requirePracticeLocation(actor, requiredString(practice.locationId || practice.academyId, "practice locationId"));
    const liveSessionId = String(practice.liveSessionId || "").trim();
    const liveRef = liveSessionId ? db.doc(`liveSessions/${liveSessionId}`) : null;
    const liveSnap = liveRef ? await tx.get(liveRef) : null;
    const attendanceRef = db.doc(`attendance_sessions/${attendanceSessionId}`);
    const attendanceSnap = await tx.get(attendanceRef);
    const attendance: any = attendanceSnap.data() || {};
    const attendanceDiscipline = normalizePracticeDiscipline(attendance.discipline);
    const practiceDiscipline = normalizePracticeDiscipline(practice.discipline);
    const canSeedAthleteMemory = attendanceSessionId === practiceId
      && attendanceSnap.exists
      && String(attendance.practiceId || "") === practiceId
      && String(attendance.status || "").toLowerCase() === "finalized"
      && attendance.finalized === true
      && Boolean(attendanceDiscipline)
      && attendanceDiscipline === practiceDiscipline;
    if (!attendanceSnap.exists || !canSeedAthleteMemory) {
      throw new HttpsError("failed-precondition", "Matching finalized attendance is required before closing this practice.");
    }
    const participants = canSeedAthleteMemory ? finalizedParticipants(attendance) : [];
    const athleteMemoryRefs = participants.map(({ athleteId }) =>
      db.doc(`practiceSessions/${practiceId}/athletes/${athleteId}`)
    );
    const receiptRefs = participants.map(({ athleteId }) => db.doc(
      `xpAwardReceipts/${awardReceiptKey(athleteId, `attendance:${practiceId}`)}`
    ));
    const [athleteMemorySnaps, receiptSnaps] = await Promise.all([
      Promise.all(athleteMemoryRefs.map((athleteRef) => tx.get(athleteRef))),
      Promise.all(receiptRefs.map((receiptRef) => tx.get(receiptRef))),
    ]);
    if (participants.length > 0) {
      const unresolvedReadiness = attendance.readyForDailyGrind !== false
        || (Array.isArray(attendance.dailyGrindRemainingIds) && attendance.dailyGrindRemainingIds.length > 0);
      const missingReceipt = receiptSnaps.some((receiptSnap) => !receiptSnap.exists || receiptSnap.get("result.ok") !== true);
      if (unresolvedReadiness || missingReceipt) {
        throw new HttpsError("failed-precondition", "Daily Grind must be completed for every verified participant before final close.");
      }
    }
    if (String(practice.status || "").toLowerCase() === "closed") {
      idempotent = true;
    } else {
      const now = FieldValue.serverTimestamp();
      tx.update(ref, {
        status: "closed",
        attendanceSessionId,
        closedAt: now,
        closedBy: actor.uid,
        closedByRole: actor.role,
        updatedAt: now,
      });
      if (liveRef && String(liveSnap?.data()?.practiceId || "") === practiceId) {
        tx.set(liveRef, {
          practiceId,
          status: "closed",
          closedAt: now,
          updatedAt: now,
        }, { merge: true });
      }
    }

    if (!canSeedAthleteMemory) return;
    participants.forEach(({ athleteId, athlete }, index) => {
      const now = FieldValue.serverTimestamp();
      const record = athleteSessionRecord({
        practiceId,
        attendance,
        practice,
        athleteId,
        athlete,
        now,
      });
      if (athleteMemorySnaps[index].exists) {
        // Attendance creates the immutable session identity before practice runs.
        // Closeout adds only what was actually worked; it does not rewrite attendance,
        // verification, XP, rank, or promotion history.
        tx.set(athleteMemoryRefs[index], {
          workedCards: record.workedCards,
          workedSkillRefs: record.workedSkillRefs,
          finalizedAt: record.finalizedAt,
          updatedAt: now,
        }, { merge: true });
      } else {
        tx.create(athleteMemoryRefs[index], record);
      }
    });
  });
  return { ok: true, practiceId, status: "closed", idempotent };
});


/** Coach-owned, practice-scoped working log. Separate from immutable plan and final reflection. */
export const saveDailyPracticeLog = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Staff authentication required.");
  const actor = await requireActiveStaff(request.auth.uid, PRACTICE_STAFF_ROLES, "Active Coach access required.");
  const practiceId = requireDocumentId(request.data?.practiceId, "practiceId");
  const input = request.data?.log || {};
  const notes: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.blockNotes || {})) {
    if (/^[a-z0-9_-]{1,40}$/i.test(key)) notes[key] = compactString(value, 4000);
  }
  const individualNotes: Record<string, string> = {};
  for (const [id, value] of Object.entries(input.individualNotes || {})) {
    if (/^[a-zA-Z0-9_-]{1,160}$/.test(id)) individualNotes[id] = compactString(value, 4000);
  }
  const db = getFirestore();
  const ref = db.doc(`practiceSessions/${practiceId}`);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Practice not found.");
    const practice = snap.data() || {};
    requirePracticeOwner(actor, practice);
    if (practice.status !== "active") throw new HttpsError("failed-precondition", "Closed practice logs cannot be edited.");
    tx.update(ref, {
      dailyPracticeLog: {
        blockNotes: notes,
        focus: compactString(input.focus, 4000),
        teamNotes: compactString(input.teamNotes, 4000),
        eventNotes: compactString(input.eventNotes, 4000),
        generalNotes: compactString(input.generalNotes, 4000),
        individualNotes,
        savedBy: actor.uid,
        updatedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { ok: true, practiceId };
});
