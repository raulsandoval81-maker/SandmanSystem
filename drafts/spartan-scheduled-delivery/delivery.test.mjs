import test from "node:test";
import assert from "node:assert/strict";
import { deliveryDecision, nextStrengthDrop } from "./delivery.mjs";

const schedule = ["Mon", "Wed", "Fri"];
const date = Date.parse;
const base = { eligible: true, sessionN: 1, sessionCount: 120, schedule,
  rolloutAnchor: date("2026-12-07T15:59:00Z"), serverNow: date("2026-12-07T16:00:00Z") };

test("first workout opens at the drop, not before", () => {
  assert.equal(deliveryDecision({...base, serverNow: base.serverNow - 1}).state, "scheduled");
  assert.deepEqual(deliveryDecision(base), {state: "ready", releaseAt: base.serverNow});
});
test("next drop is after first submission, independent of the review backlog", () => {
  assert.equal(deliveryDecision({...base, sessionN: 2}).state, "waiting");
  const pending = {...base, sessionN: 2, previousFirstSubmittedAt: base.serverNow,
    serverNow: date("2026-12-09T16:00:00Z") };
  assert.equal(deliveryDecision(pending).state, "ready");
});
test("missed drops never advance or close the workout", () => {
  assert.deepEqual(deliveryDecision({...base, serverNow: date("2027-01-01T21:00:00Z")}),
    {state: "ready", releaseAt: base.serverNow});
});
test("existing records stay intact; unverified eligibility/calendar do not open a workout", () => {
  assert.equal(deliveryDecision({...base, eligible: false}).state, "locked");
  assert.equal(deliveryDecision({...base, existing: true, schedule: []}).state, "preserve-existing");
  assert.equal(deliveryDecision({...base, schedule: []}).state, "unconfigured");
  assert.equal(deliveryDecision({...base, sessionN: 121}).state, "complete");
});
test("uses the supplied cohort calendar and local time across DST", () => {
  const friday = date("2026-03-06T16:00:00Z");
  assert.equal(nextStrengthDrop(friday, ["Mon", "Thu"]), date("2026-03-09T15:00:00Z"));
  assert.equal(nextStrengthDrop(date("2026-03-09T15:00:00Z"), ["Mon", "Thu"]), date("2026-03-12T15:00:00Z"));
});
