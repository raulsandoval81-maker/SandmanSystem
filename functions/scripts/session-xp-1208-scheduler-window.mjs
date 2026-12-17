import assert from "node:assert/strict";

export const windowConfirmation = "SESSION_XP_1208_ONE_STAGING_SCHEDULER_TEST";
export const windowPermissions = Object.freeze(["cloudscheduler.jobs.enable", "cloudscheduler.jobs.pause"]);
const minute = 60_000;
const period = 4 * 60 * minute;
const minAfter = 5 * minute;
const minBefore = 12 * minute;

export function assertQuietWindow(now) {
  assert(Number.isSafeInteger(now) && now > 0);
  const elapsed = now % period; // pinned UTC cron: 00:00, 04:00, 08:00, ...
  assert(elapsed >= minAfter && period - elapsed >= minBefore,
    "Manual test window overlaps a natural UTC schedule boundary");
  return now + period - elapsed;
}

export async function runSchedulerWindow({ readJob, checkJob, resume, pause, execute,
  saveCheckpoint, now = Date.now }) {
  checkJob(await readJob(), "PAUSED");
  assertQuietWindow(now());
  saveCheckpoint("RESUME_REQUEST_PENDING");
  let outcome;
  let error;
  try {
    const resumed = await resume();
    checkJob(resumed, "ENABLED");
    const active = await readJob();
    checkJob(active, "ENABLED");
    const nextUtc = assertQuietWindow(now());
    const scheduleTime = Date.parse(active.scheduleTime ?? "");
    assert(scheduleTime === nextUtc, "Scheduler next execution is not the pinned future UTC boundary");
    saveCheckpoint("ENABLED_FOR_SYNTHETIC_DISPATCH");
    outcome = await execute();
  } catch (e) {
    error = e;
  } finally {
    // Attempt the pause even if the resume response was lost. On ambiguity
    // the caller retains its no-retry journal rather than assuming it worked.
    try {
      saveCheckpoint("PAUSE_REQUEST_PENDING");
    } catch (e) {
      error ??= e; // local receipt failure must not skip the pause attempt
    }
    const current = await readJob().catch(() => null);
    if (current?.state !== "PAUSED") {
      const stopped = await pause();
      checkJob(stopped, "PAUSED");
    }
    checkJob(await readJob(), "PAUSED");
    saveCheckpoint("PAUSED_VERIFIED_AFTER_WINDOW");
  }
  if (error) throw error;
  return outcome;
}
