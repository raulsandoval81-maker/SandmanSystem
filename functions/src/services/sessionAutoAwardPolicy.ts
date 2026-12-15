/** A session is due based on the server-recorded submission time, not its drop. */
export const SESSION_REVIEW_MS = 24 * 60 * 60 * 1000;

export type SessionAwardProgram = "spartan" | "iron" | "honor";
const AUTO_XP = { spartan: 5, iron: 10, honor: 5 } as const;

export function pendingSessionAutoAward(input: {
  program: SessionAwardProgram;
  status: unknown;
  complete: boolean;
  flagged: boolean;
  submittedAtMs: number;
  enabledSinceMs: number;
  nowMs: number;
  alreadyAwarded: boolean;
}): { amount: number; dueAtMs: number } | null {
  const { program, status, complete, flagged, submittedAtMs, enabledSinceMs, nowMs, alreadyAwarded } = input;
  if (![submittedAtMs, enabledSinceMs, nowMs].every(Number.isSafeInteger)
      || enabledSinceMs <= 0 || submittedAtMs < enabledSinceMs
      || status !== (program === "spartan" ? "submitted" : "pending")
      || !complete || flagged || alreadyAwarded) return null;
  const dueAtMs = submittedAtMs + SESSION_REVIEW_MS;
  if (!Number.isSafeInteger(dueAtMs) || nowMs < dueAtMs) return null;
  return { amount: AUTO_XP[program], dueAtMs };
}
