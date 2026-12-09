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
  kind: "custom"; days: Day[]; paused: boolean; effectiveAt: number;
} | { kind: "paused"; effectiveAt: number } | { kind: "default"; effectiveAt: number };

export function normalizeSpartanScheduleOverride(
  input: unknown, track: Track, effectiveAt: number,
): SpartanScheduleOverride | null {
  if (!epoch(effectiveAt) || !input || typeof input !== "object") throw new RangeError("Invalid schedule change.");
  const row = input as Record<string, unknown>;
  if (row.kind === "default") return null;
  if (row.kind === "paused") return { kind: "paused", effectiveAt };
  if (row.kind !== "custom" || !Array.isArray(row.days) ||
      row.days.some(day => typeof day !== "string" || !days.includes(day)) ||
      new Set(row.days).size !== row.days.length ||
      row.days.length < 1 || row.days.length > (track === "f8" ? 3 : 4) ||
      (row.paused !== undefined && typeof row.paused !== "boolean")) {
    throw new RangeError("Choose up to three Youth or four Teen/Adult calendar days.");
  }
  return { kind: "custom", days: days.filter(day => row.days instanceof Array && row.days.includes(day)) as Day[],
    paused: row.paused === true, effectiveAt };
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
  if (override?.kind === "paused" || (override?.kind === "custom" && override.paused)) return answer("paused");
  const calendar = override?.kind === "custom" ? override.days : policy?.calendars[track];
  if (!policy || !epoch(policy.enabledAt) || !calendar?.length) return answer("unconfigured");
  let after = Math.max(policy.enabledAt, override?.effectiveAt ?? 0);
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
