import assert from "node:assert/strict";
import { test } from "node:test";
import { assertQuietWindow, runSchedulerWindow, windowConfirmation, windowPermissions }
  from "../scripts/session-xp-1208-scheduler-window.mjs";
import { checkWindowAuthorization } from "../scripts/session-xp-1208-live-acceptance.mjs";
import { interruptedRuns } from "../scripts/session-xp-1208-cleanup-plan.mjs";

const now = () => Date.parse("2026-12-17T01:00:00.000Z");
const scheduleTime = "2026-12-17T04:00:00.000Z";
const fixture = ({ starting = "PAUSED", resumeError, dispatchError, pauseError, failCheck, ...overrides } = {}) => {
  let state = starting;
  const calls = [];
  const api = {
    now,
    readJob: async () => { calls.push("get:" + state); return { state, scheduleTime }; },
    checkJob: (job, expected) => assert.equal(job.state, expected),
    resume: async () => { calls.push("resume"); state = "ENABLED"; if (resumeError) throw resumeError; return { state }; },
    pause: async () => { calls.push("pause"); if (pauseError) throw pauseError; state = "PAUSED"; return { state }; },
    execute: async () => { calls.push("dispatch"); if (dispatchError) throw dispatchError; return "complete"; },
    saveCheckpoint: checkpoint => { calls.push(checkpoint); if (checkpoint === failCheck) throw Error("journal"); },
    ...overrides,
  };
  return { api, calls };
};

test("quiet window rejects both sides of the real UTC schedule boundary", () => {
  assert.equal(assertQuietWindow(now()), Date.parse(scheduleTime));
  for (const time of ["2026-12-17T00:00:00Z", "2026-12-17T00:04:59Z", "2026-12-17T03:48:01Z"]) {
    assert.throws(() => assertQuietWindow(Date.parse(time)), /natural UTC schedule boundary/);
  }
});

test("one enabled dispatch is bracketed by authoritative paused readbacks", async () => {
  const { api, calls } = fixture();
  assert.equal(await runSchedulerWindow(api), "complete");
  assert.deepEqual(calls, ["get:PAUSED", "RESUME_REQUEST_PENDING", "resume", "get:ENABLED",
    "ENABLED_FOR_SYNTHETIC_DISPATCH", "dispatch", "PAUSE_REQUEST_PENDING", "get:ENABLED",
    "pause", "get:PAUSED", "PAUSED_VERIFIED_AFTER_WINDOW"]);
});

test("enabled starting state and unsafe clock both stop before job actions", async () => {
  for (const options of [{ starting: "ENABLED" }, { now: () => Date.parse("2026-12-17T04:01:25Z") }]) {
    const { api, calls } = fixture(options);
    await assert.rejects(runSchedulerWindow(api));
    assert(!calls.some(x => ["resume", "pause", "dispatch"].includes(x)));
  }
});

test("uncertain resume still re-pauses and never dispatches", async () => {
  const { api, calls } = fixture({ resumeError: Error("lost resume response") });
  await assert.rejects(runSchedulerWindow(api), /lost resume response/);
  assert(!calls.includes("dispatch"));
  assert.equal(calls.at(-1), "PAUSED_VERIFIED_AFTER_WINDOW");
});

test("a wrong or pending natural schedule time refuses dispatch and re-pauses", async () => {
  for (const scheduleTime of [undefined, "2026-12-17T01:00:01.000Z"]) {
    const { api, calls } = fixture();
    const read = api.readJob;
    api.readJob = async () => ({ ...await read(), scheduleTime });
    await assert.rejects(runSchedulerWindow(api), /pinned future UTC boundary/);
    assert(!calls.includes("dispatch"));
    assert.equal(calls.at(-1), "PAUSED_VERIFIED_AFTER_WINDOW");
  }
});

test("dispatch failure and local receipt failure still close the window", async () => {
  for (const options of [{ dispatchError: Error("dispatch rejected") }, { failCheck: "PAUSE_REQUEST_PENDING" }]) {
    const { api, calls } = fixture(options);
    await assert.rejects(runSchedulerWindow(api));
    assert.equal(calls.filter(x => x === "dispatch").length, 1);
    assert.equal(calls.at(-1), "PAUSED_VERIFIED_AFTER_WINDOW");
  }
});

test("a failed pause never reports a completed test", async () => {
  const { api, calls } = fixture({ pauseError: Error("pause not confirmed") });
  await assert.rejects(runSchedulerWindow(api), /pause not confirmed/);
  assert(!calls.includes("PAUSED_VERIFIED_AFTER_WINDOW"));
});

test("new live path requires exact cleanup evidence, opt-in, and existing pause and resume permissions", () => {
  const receipt = { project: "sandman-combat-staging", status: "PASS_STAGING_CLEANUP_VERIFIED",
    digest: "ed0765c2345db1ad4b02df9357f9bba05375a9b4ceb48be14be7fae31950607a",
    reconciles: interruptedRuns, documents: Array(96).fill("verified"), authUsers: [] };
  const env = { XP1208_SCHEDULER_WINDOW_CONFIRMATION: windowConfirmation };
  assert.doesNotThrow(() => checkWindowAuthorization(env, receipt));
  assert.throws(() => checkWindowAuthorization({}, receipt));
  assert.throws(() => checkWindowAuthorization(env, { ...receipt, project: "sandmandashboard" }));
  assert.throws(() => checkWindowAuthorization(env, { ...receipt, authUsers: ["unexpected"] }));
  assert.deepEqual(windowPermissions, ["cloudscheduler.jobs.enable", "cloudscheduler.jobs.pause"]);
});
