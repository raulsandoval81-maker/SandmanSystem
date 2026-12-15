/**
 * Sprint 4 Spartan XP proposal policy — PURE / NOT AN AWARD AUTHORITY.
 *
 * This function is intentionally side-effect-free. All inputs are untrusted
 * unless a future server-side Coach-authorized transaction reads the canonical
 * athlete, assignment, approved completion and immutable award receipt.
 * Never call the XP endpoint using client-provided values from this adapter.
 *
 * Spartan completion earns a fixed 5 Strength XP regardless of duration.
 */
export function proposeSpartanStrengthXp({
  track,
  level,
  sessionN,
  coachVerified,
  completionStatus,
} = {}) {
  const normalizedTrack = String(track ?? "").toLowerCase();
  if (!["f8", "f4"].includes(normalizedTrack)) return null;
  if (!Number.isInteger(level) || level < 1 || level > 3) return null;
  if (!Number.isInteger(sessionN) || sessionN < 1) return null;
  if (coachVerified !== true || completionStatus !== "approved") return null;

  return Object.freeze({
    program: "spartan",
    xpLane: "strength",
    xpKind: "STRENGTH",
    track: normalizedTrack, level, sessionN,
    proposalXp: 5,
    sourceIdentity: `spartan:${normalizedTrack}:level${level}:session${sessionN}`,
  });
}
