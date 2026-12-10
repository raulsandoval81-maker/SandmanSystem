import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import { pacificCalendarDate, pacificEndOfDay } from "../../public/assets/js/pacific-calendar-date.js";

const html=await readFile(new URL("../../public/coaches/lanes/conditioning/index.html",import.meta.url),"utf8");
const js=await readFile(new URL("../../public/coaches/lanes/conditioning/review.js",import.meta.url),"utf8");

test("Conditioning Review previews and records a per-athlete cadence exception",()=>{
  for(const text of ["Current cadence:","New cadence:","Last changed by","Return to program default","Reason for exception","End date"]){
    assert.match(html+js,new RegExp(text));
  }
  assert.match(js,/reason:\s*scheduleReason\.value/);
  assert.match(js,/kind === "coach-schedule-default"|action === "coach-schedule-default"/);
});

test("the editor states the protected scope and keeps season programming separate",()=>{
  assert.match(html,/Open workouts, revisions, Honor, and optional Iron Work are unchanged/);
  assert.doesNotMatch(js,/honor-open|honor-submit|preseason|inseason|postseason/);
});

test("cadence end dates round-trip through the end of their Pacific day",()=>{
  const cases = new Map([
    ["2026-03-07", "2026-03-08T07:59:59.999Z"],
    ["2026-03-09", "2026-03-10T06:59:59.999Z"],
    ["2026-10-31", "2026-11-01T06:59:59.999Z"],
    ["2026-11-02", "2026-11-03T07:59:59.999Z"],
    ["2026-12-11", "2026-12-12T07:59:59.999Z"],
  ]);
  for(const [selected, expected] of cases){
    const endsAt=pacificEndOfDay(selected);
    assert.equal(new Date(endsAt).toISOString(),expected);
    assert.equal(pacificCalendarDate(endsAt),selected);
  }
});
