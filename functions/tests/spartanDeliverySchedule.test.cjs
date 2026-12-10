const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resolveScheduledSpartanDelivery: delivery, spartanScheduleFromRecord,
  spartanProgramCadence } = require("../lib/services/spartanDeliverySchedule.js");
const at = Date.parse;
const monday = at("2026-12-07T16:00:00Z");
const wednesday = at("2026-12-09T16:00:00Z");
const friday = at("2026-12-11T16:00:00Z");
const baseline = { now: monday, track: "f4", eligible: true, supervisedDelivery: false,
  sessionCount: 120, nextWorkoutN: 1,
  policy: { enabledAt: monday - 1, calendars: { f4: ["Mon","Wed","Fri"], f8: ["Mon","Thu"] } } };

test("a coach selection respects the drop and cannot skip its sequential session", () => {
  const input = {...baseline, coachSelectedSessionN: 1};
  assert.deepEqual(delivery({...input, now: monday - 1}), {state:"scheduled", sessionN:1, opensAt:monday});
  assert.equal(delivery(input).state, "ready");
  assert.equal(delivery({...input, coachSelectedSessionN:2}).state, "hold");
});
test("a missed drop keeps the unfinished workout; first submission anchors the following drop", () => {
  const prior = { sessionN: 1, track: "f4", status: "assigned" };
  const current = {...baseline, now: wednesday + 1, current: prior};
  assert.equal(delivery(current).state, "existing");
  const next = {...baseline, now: wednesday + 1, nextWorkoutN: 2, previous: prior};
  assert.equal(delivery(next).state, "hold");
  const submitted = {...prior, status: "submitted", firstSubmittedAt: wednesday + 1};
  assert.deepEqual(delivery({...next, previous: submitted}), {state:"scheduled", sessionN:2, opensAt:friday});
  assert.equal(delivery({...next, now: friday, previous: submitted}).state, "ready");
});
test("review timing does not change the drop after the original submission", () => {
  for (const status of ["submitted","needs_revision","approved"]) {
    assert.deepEqual(delivery({...baseline, nextWorkoutN: 2, now: wednesday, previous: {
      sessionN: 1, track: "f4", status, firstSubmittedAt: monday,
    }}), {state:"ready", sessionN:2, opensAt:wednesday});
  }
});
test("preserves cohort and supervision; missing policy never substitutes a different calendar", () => {
  assert.equal(delivery({...baseline, eligible:false}).state,"locked");
  assert.equal(delivery({...baseline, track:"f8"}).state,"locked");
  assert.equal(delivery({...baseline, policy:undefined}).state,"unconfigured");
  assert.deepEqual(delivery({...baseline, now:wednesday, track:"f8", supervisedDelivery:true,
    nextWorkoutN:2, previous:{track:"f8", sessionN:1, status:"submitted", firstSubmittedAt:monday}}),
    {state:"scheduled", sessionN:2, opensAt:at("2026-12-10T16:00:00Z")});
});
test("legacy assignments remain available even when automatic delivery is disabled", () => {
  assert.equal(delivery({...baseline, policy:undefined, current:{track:"f4",status:"assigned",sessionN:1}}).state,"existing");
  assert.equal(delivery({...baseline, current:{track:"f8",status:"assigned",sessionN:1}}).state,"hold");
});

const { normalizeSpartanScheduleOverride: override } = require("../lib/services/spartanDeliverySchedule.js");

test("Coach can switch Youth to Tuesday, Thursday, Saturday", () => {
  const change = override({kind:"custom", days:["Sat","Thu","Tue"]}, "f8", monday);
  assert.deepEqual(change.days, ["Tue","Thu","Sat"]);
  const tuesday = at("2026-12-08T16:00:00Z");
  const input = {...baseline, track:"f8", supervisedDelivery:true, override:change, now:tuesday};
  assert.deepEqual(delivery(input), {state:"ready", sessionN:1, opensAt:tuesday});
});

test("Coach can pause future drops but cannot revoke an already-open workout", () => {
  const change = override({kind:"paused",endsAt:friday}, "f4", monday);
  assert.equal(delivery({...baseline, override:change}).state,"paused");
  assert.equal(delivery({...baseline, override:change, current:{
    track:"f4", sessionN:1, status:"assigned",
  }}).state,"existing");
});

test("a new calendar never applies retroactively; Wednesday is selectable", () => {
  const change = override({kind:"custom", days:["Wed"]}, "f4", wednesday + 1);
  assert.deepEqual(delivery({...baseline, override: change, now: wednesday + 1}),
    {state:"scheduled",sessionN:1,opensAt:at("2026-12-16T16:00:00Z")});
  assert.throws(() => override({kind:"custom",days:["Mon","Tue","Wed","Thu"]},"f8",monday));
  assert.throws(() => override({kind:"custom",days:["Wed","Wed"]},"f4",monday));
});

test("temporary cadence and pause revert to the program default at their end", () => {
  const pacificFridayEnd = at("2026-12-12T07:59:59.999Z");
  const temporary = override({kind:"custom", days:["Mon","Wed","Fri"], endsAt:pacificFridayEnd}, "f8", monday);
  assert.deepEqual(delivery({...baseline, track:"f8", supervisedDelivery:true, override:temporary,
    policy:{...baseline.policy,calendars:{f8:spartanProgramCadence("f8")}},now:wednesday}),
    {state:"ready",sessionN:1,opensAt:wednesday});
  assert.deepEqual(delivery({...baseline, track:"f8", supervisedDelivery:true, override:temporary,
    policy:{...baseline.policy,calendars:{f8:spartanProgramCadence("f8")}},now:pacificFridayEnd - 1}),
    {state:"ready",sessionN:1,opensAt:wednesday});
  assert.deepEqual(delivery({...baseline, track:"f8", supervisedDelivery:true, override:temporary,
    policy:{...baseline.policy,calendars:{f8:spartanProgramCadence("f8")}},now:pacificFridayEnd}),
    {state:"ready",sessionN:1,opensAt:monday});
  const pause = override({kind:"paused",endsAt:pacificFridayEnd},"f8",monday);
  assert.equal(delivery({...baseline,track:"f8",supervisedDelivery:true,override:pause,now:pacificFridayEnd - 1}).state,"paused");
  const nextMonday = at("2026-12-14T16:00:00Z");
  const youth = {...baseline,track:"f8",supervisedDelivery:true,override:pause};
  for (const now of [pacificFridayEnd, pacificFridayEnd + 1, nextMonday - 1]) {
    assert.deepEqual(delivery({...youth, now}), {state:"scheduled",sessionN:1,opensAt:nextMonday});
  }
  assert.deepEqual(delivery({...youth, now:nextMonday}), {state:"ready",sessionN:1,opensAt:nextMonday});
  const nextThursday = at("2026-12-17T16:00:00Z");
  assert.deepEqual(delivery({...youth, now:nextMonday + 1, nextWorkoutN:2,
    previous:{track:"f8",sessionN:1,status:"submitted",firstSubmittedAt:nextMonday + 1}}),
    {state:"scheduled",sessionN:2,opensAt:nextThursday});
  const teenPause = override({kind:"paused",endsAt:pacificFridayEnd},"f4",monday);
  assert.deepEqual(delivery({...baseline,override:teenPause,now:pacificFridayEnd}),
    {state:"ready",sessionN:1,opensAt:monday});
  assert.throws(() => override({kind:"paused"},"f8",monday), /end date/);
});

test("v2 Spartan cadence is independent from the legacy Honor hook", () => {
  assert.equal(spartanScheduleFromRecord({schemaVersion:2,kind:"paused",spartan:{kind:"default",effectiveAt:monday}}),null);
  assert.deepEqual(spartanScheduleFromRecord({schemaVersion:2,kind:"paused",spartan:{
    kind:"custom",days:["Mon","Wed","Fri"],paused:false,effectiveAt:monday,
  }}).days,["Mon","Wed","Fri"]);
  assert.equal(spartanScheduleFromRecord({kind:"paused",effectiveAt:monday}).kind,"paused");
  assert.deepEqual(spartanProgramCadence("f8"),["Mon","Thu"]);
  assert.deepEqual(spartanProgramCadence("f8",["Tue","Thu"]),["Tue","Thu"]);
});
