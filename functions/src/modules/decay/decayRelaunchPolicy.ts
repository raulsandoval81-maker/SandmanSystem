export const DECAY_RELAUNCH_ID = "2026-production-decay-relaunch";

export const DECAY_RELAUNCH_REASON = "2026 production decay relaunch";

export const DECAY_RELAUNCH_BASELINE = new Date("2026-09-23T07:00:00.000Z");

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (typeof (value as { toDate?: unknown }).toDate === "function") {
    const converted = (value as { toDate: () => Date }).toDate();
    return Number.isFinite(converted.getTime()) ? converted : null;
  }
  const converted = new Date(value as string | number | Date);
  return Number.isFinite(converted.getTime()) ? converted : null;
}

export function resolveDecayActivityAnchor(athlete: any): Date | null {
  const baseline = toDate(athlete?.decay?.decayBaselineAt);
  if (!baseline) return null;

  const candidates = [
    toDate(athlete?.lastAttendanceAt),
    toDate(athlete?.lastCombatActivityAt),
    // This is an administrative evidence boundary, not an attendance date.
    // It allows verified aggregate paper records to establish that inactivity
    // did not begin before the covered-through date without inventing a session.
    toDate(athlete?.decay?.administrativeResolution?.verifiedActiveThrough),
  ].filter((candidate): candidate is Date => Boolean(candidate));
  const activity = candidates.reduce<Date | null>(
    (latest, candidate) => !latest || candidate > latest ? candidate : latest,
    null
  );
  return activity && activity > baseline ? activity : baseline;
}
