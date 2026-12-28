import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const read=p=>readFileSync(new URL('../../public/'+p,import.meta.url),'utf8');
const schedule=read('management/schedule/index.html'),scheduleCss=read('management/schedule/schedule.css'),comp=read('management/competition/index.html'),att=read('management/attendance/index.html'),attCss=read('management/attendance/attendance.css');
test('Schedule keeps location, current view, category and calendar controls',()=>{
 for(const id of ['scheduleLocation','scheduleLocationStatus','scheduleLocationName','scheduleRows','scheduleEmptyState','scheduleTableWrap','scheduleViewLabel','scheduleViewSummary','addClassBtn','printScheduleBtn'])assert.match(schedule,new RegExp('id="'+id+'"'));
 for(const f of ['daily','weekly'])assert.match(schedule,new RegExp('data-view="'+f+'"'));
 for(const f of ['all','combat','fitness'])assert.match(schedule,new RegExp('data-filter="'+f+'"'));
 assert.match(schedule,/src="\/management\/schedule\/schedule.js"/);
 assert.match(scheduleCss,/@media print\{/);
});
test('Draft and publish tools are secondary, with status and errors visible',()=>{
 assert.match(schedule,/<p id="scheduleMessage">[\s\S]*?<details class="schedule-publish-tools">\s*<summary>Draft &amp; publish tools<\/summary>/);
 const tools=schedule.slice(schedule.indexOf('<details class="schedule-publish-tools">'),schedule.indexOf('</details>',schedule.indexOf('<details class="schedule-publish-tools">')));
 for(const id of ['scheduleNoticeBtn','saveDraftBtn','previewScheduleBtn','publishScheduleBtn'])assert.match(tools,new RegExp('id="'+id+'"'));
 assert.ok(schedule.indexOf('id="addClassBtn"')<schedule.indexOf('<details class="schedule-publish-tools">'));
 assert.match(scheduleCss,/\.schedule-publish-tools summary/);
});
test('Competition retains Coach ownership, upcoming default and existing hidden editor',()=>{
 assert.match(comp,/data-competition-portal="management"/);
 assert.match(comp,/Coach owns the competitive plan/);
 assert.match(comp,/id="competitionProtected" hidden/);
 assert.match(comp,/id="upcomingFilter" class="active"/);
 for(const id of ['disciplineFilter','historyFilter','schedulePublicationStatus','schedulePublicationButton','newEventButton','eventEditor','competitionForm','cancelEditButton','eventCount','eventList','eventDiscipline','seasonYear','startDate','endDate','timePrecision','eventStatus'])assert.match(comp,new RegExp('id="'+id+'"'));
 assert.match(comp,/id="eventEditor" class="panel" hidden/);
 assert.match(comp,/New events are drafts. Saving never changes publication status/);
 assert.match(comp,/src="\/coaches\/competition-schedule\/competition-schedule.js\?v=(?:1|8)"/);
});
test('Attendance stays read-only with original open, pending and finalized queues',()=>{
 const order=['openSessions','pendingSessions','finalizedSessions'].map(id=>att.indexOf('id="'+id+'"'));assert.ok(order.every(x=>x>=0));assert.deepEqual(order,[...order].sort((a,b)=>a-b));
 for(const id of ['attendanceScope','attendanceStatus','openCount','pendingCount','finalizedCount'])assert.match(att,new RegExp('id="'+id+'"'));
 assert.match(att,/Management does not use this page to independently award or alter XP/);
 assert.match(att,/src="\.\/attendance.js"/);
 assert.match(attCss,/\.attendance-wrap \.session-card summary:focus-visible/);
});
