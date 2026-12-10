/**
 * Scheduled Spartan delivery decision. Pure: does not open a session, send
 * evidence, grant XP, or change the existing coach verification counter.
 */
type Track = "f4" | "f8";
type Day = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
type State = "assigned" | "submitted" | "needs_revision" | "approved";
type Session = { sessionN: number; track: Track; status: State; firstSubmittedAt?: number };
type Policy = { enabledAt: number; calendars: Partial<Record<Track, readonly Day[]>> };
type DeliveryContext = {
  now: number;
  policy?: Policy;
  override?: SpartanScheduleOverride | null;
  track: Track;
  eligible: boolean;
  supervisedDelivery: boolean;
  sessionCount: number;
  nextWorkoutN: number;
  coachSelectedSessionN?: number;
  current?: Session;
  previous?: Session;
};
export type SpartanScheduleOverride = {
  kind: "custom"; days: Day[]; paused: boolean; effectiveAt: number; endsAt?: number;
} | { kind: "paused"; effectiveAt: number; endsAt?: number }
  | { kind: "default"; effectiveAt: number; endsAt?: undefined };

export function spartanProgramCadence(track: Track, configured?: unknown): Day[] {
  const fallback: Day[] = track === "f8" ? ["Mon", "Thu"] : ["Mon", "Tue", "Thu", "Fri"];
  if (!Array.isArray(configured) || configured.length < 1 || configured.length > (track === "f8" ? 3 : 4) ||
      configured.some(day => typeof day !== "string" || !days.includes(day)) ||
      new Set(configured).size !== configured.length) return fallback;
  return days.filter(day => configured.includes(day)) as Day[];
}

export function spartanScheduleFromRecord(input: unknown): SpartanScheduleOverride | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, any>;
  // V2 separates new Spartan exceptions from the legacy shared Honor hook.
  // A stored default marker is intentional and must not fall back to legacy.
  const value = row.schemaVersion === 2 ? row.spartan : row;
  if (!value || typeof value !== "object" || value.kind === "default") return null;
  return value as SpartanScheduleOverride;
}

export function normalizeSpartanScheduleOverride(
  input: unknown, track: Track, effectiveAt: number,
): SpartanScheduleOverride | null {
  if (!epoch(effectiveAt) || !input || typeof input !== "object") throw new RangeError("Invalid schedule change.");
  const row = input as Record<string, unknown>;
  if (row.kind === "default") return null;
  const endsAt = row.endsAt;
  if (endsAt !== undefined && (!epoch(endsAt) || endsAt <= effectiveAt || endsAt > effectiveAt + 366 * 24 * hourMs)) {
    throw new RangeError("The exception end date must be within the next 366 days.");
  }
  if (row.kind === "paused") {
    if (endsAt === undefined) throw new RangeError("A pause must have an end date.");
    return { kind: "paused", effectiveAt, endsAt };
  }
  const limit = track === "f8" ? 3 : 4;
  if (row.kind !== "custom" || !Array.isArray(row.days) ||
      row.days.some(day => typeof day !== "string" || !days.includes(day)) ||
      new Set(row.days).size !== row.days.length ||
      row.days.length < 1 || row.days.length > limit ||
      (row.paused !== undefined && typeof row.paused !== "boolean")) {
    throw new RangeError(track === "f8"
      ? "Youth Spartan allows 1–3 sessions per week."
      : "Teen/Adult Spartan allows 1–4 sessions per week.");
  }
  return { kind: "custom", days: days.filter(day => row.days instanceof Array && row.days.includes(day)) as Day[],
    paused: row.paused === true, effectiveAt, ...(endsAt === undefined ? {} : { endsAt }) };
}

type Result = { state: "locked" | "complete" | "existing" | "unconfigured" | "paused" | "hold" | "scheduled" | "ready";
  sessionN: number; opensAt?: number };

const hourMs = 3600000;
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const localClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", weekday: "short", hour: "2-digit", hourCycle: "h23",
});

const epoch = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < 8.64e15 - 8 * 24 * hourMs;

function nextDrop(after: number, calendar: readonly Day[]): number | undefined {
  if (!calendar.length || calendar.some(day => !days.includes(day))) return undefined;
  for (let at = (Math.floor(after / hourMs) + 1) * hourMs; at <= after + 8 * 24 * hourMs; at += hourMs) {
    const parts = localClock.formatToParts(at);
    const day = parts.find(p => p.type === "weekday")?.value as Day | undefined;
    if (day && calendar.includes(day) && parts.find(p => p.type === "hour")?.value === "08") return at;
  }
  return undefined;
}

export function resolveScheduledSpartanDelivery(input: DeliveryContext): Result {
  const { now, policy, track, current, previous, nextWorkoutN: n } = input;
  const answer = (state: Result["state"]): Result => ({ state, sessionN: n });
  if (!input.eligible || (track === "f8" && !input.supervisedDelivery)) return answer("locked");
  if (!Number.isSafeInteger(n) || n < 1 || !Number.isSafeInteger(input.sessionCount) ||
      input.sessionCount < 1 || !epoch(now)) return answer("hold");
  if (n > input.sessionCount) return answer("complete");
  // Prevent a stale selection from skipping work, and keep legacy/manual
  // records intact even when a deployment is disabled.
  if (current) return answer(current.sessionN === n && current.track === track ? "existing" : "hold");
  if (input.coachSelectedSessionN !== undefined && input.coachSelectedSessionN !== n) return answer("hold");

  const override = input.override;
  if (override && (!epoch(override.effectiveAt) || override.effectiveAt > now)) return answer("hold");
  const activeOverride = override?.endsAt !== undefined && now >= override.endsAt ? null : override;
  if (activeOverride?.kind === "paused" || (activeOverride?.kind === "custom" && activeOverride.paused)) return answer("paused");
  const calendar = activeOverride?.kind === "custom" ? activeOverride.days : policy?.calendars[track];
  if (!policy || !epoch(policy.enabledAt) || !calendar?.length) return answer("unconfigured");
  // Youth resumes on the first regular drop after the pause, not a missed slot.
  const youthPauseEndedAt = track === "f8" && !activeOverride && epoch(override?.endsAt)
    && (override?.kind === "paused" || (override?.kind === "custom" && override.paused))
    ? override.endsAt : 0;
  let after = Math.max(policy.enabledAt, activeOverride?.effectiveAt ?? 0, youthPauseEndedAt);
  if (n > 1) {
    const submittedAt = previous?.firstSubmittedAt;
    if (previous?.sessionN !== n - 1 || previous.track !== track ||
        !["submitted", "approved", "needs_revision"].includes(previous.status) ||
        !epoch(submittedAt) || submittedAt > now) return answer("hold");
    after = Math.max(after, submittedAt);
  }
  const opensAt = nextDrop(after, calendar);
  if (opensAt === undefined) return answer("unconfigured");
  return { state: now >= opensAt ? "ready" : "scheduled", sessionN: n, opensAt };
}
