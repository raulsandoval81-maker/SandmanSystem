import test from "node:test";
import assert from "node:assert/strict";
import { compactCountdown, compactDateRange, compactScheduleLists } from "../../public/assets/js/member-schedule-compact.js";
import { resolveLocationScheduleLiveState } from "../../public/assets/js/location-schedule-live-state.js";
import { splitNextTrainingDay, splitParentCompetitions } from "../../public/parent/schedule/schedule-presentation.js";
import { splitAuditedMemberCompetitionEvents } from "../../public/assets/js/competition-events.js";
const now = new Date("2026-12-24T06:15:00Z");
const event = (name,startDate,match="match",extra={}) => ({name,startDate,endDate:startDate,publicationStatus:"published",status:"active",stage1CompetitionReview:{match,organization:"SCWAY"},...extra});
test("countdowns switch at 30 and 45 calendar days, including long horizons",()=>{
  assert.match(compactCountdown(event("29","2027-01-21"),now),/m$/);
  assert.match(compactCountdown(event("30","2027-01-22"),now),/h$/);
  assert.match(compactCountdown(event("44","2027-02-05"),now),/h$/);
  assert.equal(compactCountdown(event("45","2027-02-06"),now),"45 days");
  assert.equal(compactCountdown(event("210","2027-07-21"),now),"210 days");
  assert.equal(compactCountdown(event("today","2026-12-23"),now),"Today");
});
test("same-day date is not repeated",()=>{
  assert.equal(compactDateRange("2027-02-07","2027-02-07"),"Feb 7");
  assert.equal(compactDateRange("2027-03-05","2027-03-07"),"Mar 5 – Mar 7");
});
test("two eligible highlights and one chronological list of review and matching events",()=>{
  const records=[event("Western","2027-05-06"),event("Cupid","2027-02-07"),event("Greco","2027-05-28"),event("State","2027-03-05"),event("Selma","2027-01-02","review"),event("Other age","2027-01-01","other"),event("Spectator","2027-02-27","spectator"),event("Old","2026-12-01"),event("Draft","2026-12-27","match",{publicationStatus:"draft"})];
  for (const {matched,review} of [splitParentCompetitions(records,{}),splitAuditedMemberCompetitionEvents(records)]) {
    const lists=compactScheduleLists(matched,review,[],now);
    assert.deepEqual(lists.highlighted.map(x=>x.event.name),["Cupid","State"]);
    assert.deepEqual(lists.competitions.map(x=>x.event.name),["Selma","Spectator","Western","Greco"]);
    assert.equal(lists.competitions[0].needsReview,true);
    assert.equal(lists.competitions[1].needsReview,true);
  }
});
test("ceremony can be highlighted; additional and undated notices remain accessible",()=>{
 const e=event("Cupid","2027-02-07");
 const lists=compactScheduleLists([e],[],[{title:"Ceremony",date:"2027-01-01"},{title:"Second ceremony",date:"2027-03-01"},{title:"Notice",date:"TBA"}],now);
 assert.deepEqual(lists.highlighted.map(x=>x.kind),["academy","competition"]);
 assert.deepEqual(lists.academy.map(x=>x.event.title),["Second ceremony","Notice"]);
});
test("Pacific time after evening practice and next training day",()=>{
 const rows=[{day:"Wednesday",start:"18:00",end:"19:00"},{day:"Wednesday",start:"19:00",end:"20:00"},{day:"Thursday",start:"17:00",end:"18:00"},{day:"Thursday",start:"19:00",end:"20:00"},{day:"Friday",start:"17:00",end:"18:00"}];
 assert.equal(resolveLocationScheduleLiveState(rows,now).state,"complete");
 assert.equal(resolveLocationScheduleLiveState(rows,new Date("2026-12-24T03:30:00Z")).state,"active");
 const p=splitNextTrainingDay([rows[2],rows[3],rows[4],rows[0],rows[1]],now);
 assert.equal(p.nextDay.length,2);
 assert.equal(p.remaining.length,3);
 assert.equal(p.dateLabel,"Thu, Dec 24".replace("Thu,","Thursday,"));
});
import { renderCompactSchedule } from "../../public/assets/js/member-schedule-compact.js";
test("compact rendering uses independent details, escapes content, and offers one more button",()=>{
 const oldInterval=globalThis.setInterval;
 globalThis.setInterval=()=>0;
 globalThis.window={location:{origin:"https://example.com"}};
 const make=()=>({innerHTML:"",hidden:false,classList:{add(){}},querySelectorAll:()=>[],querySelector:()=>null});
 const up=make(),competitions=make(),legacy=make();
 const safe = v => String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 try {
  const records=Array.from({length:8},(_,i)=>event(i===0?"<script>":"Event "+i,"2027-12-"+String(i+1).padStart(2,"0"),"match",{registrationUrl:"javascript:alert(1)",stage2CompetitionPlan:{level:"advanced",audience:"elite",invited:i===0}}));
  renderCompactSchedule(up,competitions,legacy,records,[],[],safe);
  assert.equal((up.innerHTML.match(/<details class="compact-event-row/g)||[]).length,2);
  assert.equal((competitions.innerHTML.match(/<details class="compact-event-row/g)||[]).length,6);
  assert.equal((competitions.innerHTML.match(/class="compact-more-button"/g)||[]).length,1);
  assert.match(up.innerHTML,/&lt;script&gt;/);
  assert.match(up.innerHTML,/Advanced · Elite invitation/);
  assert.doesNotMatch(competitions.innerHTML,/Elite invitation/);
  assert.doesNotMatch(up.innerHTML,/href="javascript:/);
  assert.equal(legacy.hidden,true);
 } finally {globalThis.setInterval=oldInterval;delete globalThis.window;}
});
