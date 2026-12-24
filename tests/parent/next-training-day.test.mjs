import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
const source = readFileSync(new URL("../../public/parent/schedule/schedule-presentation.js", import.meta.url), "utf8");
const {splitNextTrainingDay,competitionAudienceStatus,splitParentCompetitions} = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const now = new Date("2026-12-23T03:50:00Z");
test("next training day includes all disciplines, with no duplicate next day in the accordion", () => {
  const rows = [{day:"Wednesday",id:"wrestling"},{day:"Wednesday",id:"boxing"},{day:"Thursday",id:"wrestling"},{day:"Tuesday",id:"boxing"}];
  const result = splitNextTrainingDay(rows, now);
  assert.deepEqual(result.nextDay,rows.slice(0,2));
  assert.deepEqual(result.remaining,rows.slice(2));
  assert.equal(result.dateLabel,"Wednesday, Dec 23");
});
test("same weekday means next week, and empty schedules are not invented", () => {
  assert.equal(splitNextTrainingDay([{day:"Tuesday"}],now).dateLabel,"Tuesday, Dec 29");
  assert.deepEqual(splitNextTrainingDay([],now), {nextDay:[],remaining:[],dateLabel:""});
});
test("explicit program groups separate the athlete's age band; no title-based age guessing", () => {
  const athlete={age:12};
  const matched={name:"Youth event",ageGroups:["Youth","12U"]};
  const review={name:"16U",ageGroups:["16U"]};
  const other={name:"High school",ageGroups:["Teen","16U"]};
  assert.deepEqual(splitParentCompetitions([matched,review,other],athlete),{matched:[matched],review:[review],other:[other]});
  assert.equal(competitionAudienceStatus({name:"High school event"},athlete).status,"review");
  assert.equal(competitionAudienceStatus({ageGroups:["Youth"]},{age:null}).status,"review");
  assert.equal(competitionAudienceStatus({ageGroups:["Adult"]},{age:16,programTrack:"quest2mastery"}).status,"match");
});
test("Parent-only split retains existing protected calls and member renderer; staff reuses ageGroups", () => {
  const html=readFileSync(new URL("../../public/parent/schedule/index.html",import.meta.url),"utf8");
  const js=readFileSync(new URL("../../public/parent/schedule/schedule.js",import.meta.url),"utf8");
  const staff=readFileSync(new URL("../../public/coaches/competition-schedule/competition-schedule.js",import.meta.url),"utf8");
  assert.ok(html.indexOf('id="next-training-day"') < html.indexOf('id="remaining-week"'));
  assert.ok(html.includes('id="competition-events-list"'));
  assert.ok(js.includes('getMyAthleteCall({})'));
  assert.ok(js.includes('getAthleteScheduleScopeCall({ athleteId: athlete.id })'));
  assert.ok(js.includes('listMyCompetitionEventsCall({ athleteId:athlete.id })'));
  assert.ok(js.includes('renderCompactSchedule(competitionUpcomingList, competitionEventsList, eventsList, matched, review'));
  assert.ok(staff.includes('ageGroups:Array.isArray(record.ageGroups)'));
  assert.ok(staff.includes('ageGroups:el("ageGroups").value.split(",")'));
});
