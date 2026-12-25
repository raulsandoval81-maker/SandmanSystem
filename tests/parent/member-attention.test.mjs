import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {linkedRoster,scheduledTest,unreadConversations,attentionLabel,pinnedNoticeCount,teamNoticeVisible} from "../../public/assets/js/member-attention-policy.js";
const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
test("Parent Home retains exactly four direct cards and shows Updates in Home and drawer",()=>{
 const home=read("public/parent/index.html"),nav=read("public/assets/js/parent-nav.js");
 assert.equal((home.match(/<a class="card family-priority-card"/g)||[]).length,4);
 for(const href of ["/parent/my-athlete/","/parent/updates/","/communications/parent/announcements-feed.html","/parent/schedule/"])assert.ok(home.includes('href="'+href+'"'));
 assert.doesNotMatch(home,/parentUnreadBadge|const unread =|doc\(db, "system", "schedule"\)/);
 assert.match(nav,/Parent Menu/);assert.match(nav,/parent-drawer-close/);assert.match(nav,/Family Resources/);assert.match(nav,/Athlete Updates/);
 assert.equal((nav.match(/href:\s*"\/parent\/settings\//g)||[]).length,0);
 const messages=read("public/parent/messages/index.html");
 assert.doesNotMatch(messages,/Team Bulletin|Athlete Updates|Communication Center/);
 assert.match(home,/data-member-alert="updates"/);assert.doesNotMatch(home,/href="\/parent\/messages\/"|data-member-alert="progress"/);assert.match(nav,/data-member-alert="drawer"/);
 const ui=read("public/parent/messages/conversations.js");
 for(const label of ["New Conversation","Teen conversations","Conversation history"])assert.ok(ui.includes(label));
});
test("Counts are based on verified real sources only",()=>{
 assert.deepEqual(linkedRoster({ok:true,linked:true,athletes:[{id:"f8_a"},{uid:"F8_A"},{id:"f4_b"}]}).map(a=>a.id),["F8_A","F4_B"]);
 assert.equal(linkedRoster({ok:true,linked:false,athletes:[{id:"foreign"}]}).length,0);
 assert.equal(unreadConversations([{verified:true,exists:true,parentHasUnread:true},{verified:false,exists:true,parentHasUnread:true},{verified:true,exists:false,parentHasUnread:true}]),1);
 assert.equal(scheduledTest({testing:{state:"READY",scheduledDate:"2027-01-01"}},"","2026-12-23"),1);
 assert.equal(scheduledTest({testing:{state:"ELIGIBLE"}},"","2026-12-23"),0);
 assert.equal(scheduledTest({testing:{state:"READY",scheduledDate:"2026-11-01"}},"","2026-12-23"),0);
 assert.equal(attentionLabel("messages",2),"2 unread conversations");
 assert.equal(attentionLabel("arsenal",1),"1 session ready");
 assert.equal(attentionLabel("updates",0),"");
 const base={teamId:"law",audienceType:"parents",scope:"discipline",discipline:"wrestling",pinned:true};
 assert.equal(teamNoticeVisible({...base,audienceType:"athletes",scope:"all"},"athletes","wrestling","F8_A",true),true);
 assert.equal(teamNoticeVisible({...base,audienceType:"athletes",scope:"all",athleteId:"F8_A"},"athletes","wrestling","F8_A",true),false);
 assert.equal(teamNoticeVisible({...base,audienceType:"athletes",scope:"all",kind:"lane"},"athletes","wrestling","F8_A",true),false);
 assert.equal(pinnedNoticeCount([base,{...base,archived:true},{...base,teamId:"other"},{...base,audienceType:"athletes"},{...base,kind:"lane"},{...base,athleteId:"OTHER"},{...base,pinned:false}],"parents","wrestling","F8_A"),1);
});
test("Youth stays at two cards and Arsenal badges respect existing gates",()=>{
 const y=read("public/athletes/hub/mini-hub.html"),nav=read("public/assets/js/athlete-nav.js"),logic=read("public/assets/js/athlete-attention.js");
 assert.equal((y.match(/class="athlete-journey-card athlete-status-card"/g)||[]).length,2);
 assert.match(y,/id="journeyArsenal" data-member-alert="arsenal"/);
 assert.match(logic,/youth\?resolveF8RemoteAccess\(athlete\)/);
 assert.match(logic,/access.strength\?loadSpartanDelivery/);
 assert.match(logic,/access.honor\?loadHonorCardContext/);
 assert.match(nav,/!isAdult\(resolved.athlete\)/);
 assert.deepEqual([...nav.matchAll(/\["Home", "\/athletes\/hub\/"\]/g)].length,2);
});

test("schedule has no event-count ping and pinning does not label unread badges",()=>{
 for(const source of ["parent-attention","athlete-attention"]){
   assert.doesNotMatch(read("public/assets/js/"+source+".js"),/listMyCompetitionEvents|pinnedNoticeCount|setInterval/);
 }
 assert.equal(attentionLabel("schedule",4),"4 schedule changes");
 assert.equal(attentionLabel("bulletin",1),"1 unread notice");
 assert.match(read("public/parent/index.html"),/Building stronger athletes\. Strengthening families together\./);
 assert.match(read("public/parent/schedule/schedule.css"),/schedule-state--next .status-row/);
 for(const key of ["messages","bulletin"])assert.ok(read("public/coaches/hub/index.html").includes('data-member-alert="'+key+'"'));
 const nav=read("public/assets/js/athlete-nav.js");
 assert.match(nav,/if\(messageAllowed\)items=\[\.\.\.items,\["Message Coach"/);
 assert.match(nav,/experience === "full" && iqAccess.age !== null && iqAccess.age >= 14/);
});

test("safety reporting never passes private context to a coach or academy mailbox",()=>{
  for(const path of ["communications/coach/coach-thread","management/hub/messages"]){
    const html=read("public/"+path+".html");
    assert.ok(html.includes('href="/communications/safety.html" referrerpolicy="no-referrer"'));
    assert.doesNotMatch(html,/mailto:|Independent of your coach/);
  }
  for(const path of ["parent/messages/index","communications/athlete/messages"]){assert.doesNotMatch(read("public/"+path+".html"),/Report a safety concern|communications\/safety\.html/);}
  const publicFooter=read("public/components/footer.html");
  assert.match(publicFooter,/href="\/connect\/message\.html">Contact Management/);
  assert.match(publicFooter,/href="\/communications\/safety\.html" referrerpolicy="no-referrer"/);
  for(const path of ["public/assets/js/parent-shell.js","public/assets/js/athlete-nav.js"]){assert.doesNotMatch(read(path),/Report a safety concern|Contact Management|Safety & Support|Safety &amp; Support|communications\/safety\.html|connect\/message\.html/);}
  const page=read("public/communications/safety.html");
  assert.doesNotMatch(page,/mailto:|<script|<form|firebase/i);
  assert.match(page,/www\.cdss\.ca\.gov/);
  assert.match(page,/uscenterforsafesport\.org/);
});

test("Parent cards follow the approved order; schedule badges use actual notices",()=>{
 const home=read("public/parent/index.html"),nav=read("public/assets/js/parent-nav.js"),attention=read("public/assets/js/parent-attention.js");
 assert.deepEqual([...home.matchAll(/<a class="card family-priority-card" href="([^"]+)"/g)].map(x=>x[1]),["/parent/my-athlete/","/parent/updates/","/communications/parent/announcements-feed.html","/parent/schedule/"]);
 assert.doesNotMatch(attention,/publishAttention\("progress"/);
 assert.match(attention,/scheduleUnreadCount/);
 assert.match(nav,/href: "\/parent\/schedule\/", alert:"schedule"/);
});

import {academyNoticeExpiry} from "../../public/assets/js/schedule-notice-date.js";
test("schedule notice expiration uses academy-local midnight including DST",()=>{
 assert.equal(academyNoticeExpiry("2027-03-14","America/Los_Angeles"),"2027-03-15T07:00:00.000Z");
 assert.equal(academyNoticeExpiry("2026-12-24","America/Los_Angeles"),"2026-12-25T08:00:00.000Z");
 assert.throws(()=>academyNoticeExpiry("2027-02-30"));
});

test("Drawer mirrors Home, then Message Coach and Family Resources",()=>{
 const nav=read("public/assets/js/parent-nav.js");
 const labels=[...nav.matchAll(/label: "([^"]+)", href:/g)].map(m=>m[1]);
 assert.deepEqual(labels,["Home","My Athlete","Athlete Updates","Bulletin","Schedule","Message Coach","Family Resources"]);
 assert.match(nav,/Family Resources", href: "\/parent\/system\/", alert:"resources"/);
 assert.equal(attentionLabel("resources",1),"1 new resource");
 assert.match(read("public/parent/system/index.html"),/family-resource-notices/);
});

test("Athlete homes have no raw duplicate links; Youth messaging remains parent-led",()=>{
 const mini=read("public/athletes/hub/mini-hub.html"),full=read("public/athletes/hub/full-hub.html"),nav=read("public/assets/js/athlete-nav.js"),logic=read("public/assets/js/athlete-attention.js"),attention=read("public/assets/js/notice-attention.js");
 for(const h of [mini,full])assert.doesNotMatch(h,/aria-label="Communications"|href="\/communications\/athlete\/messages.html"|data-member-alert="messages"/);
 assert.equal((mini.match(/class="athlete-journey-card athlete-status-card"/g)||[]).length,2);
 assert.equal((full.match(/class="athlete-journey-card athlete-status-card"/g)||[]).length,4);
 assert.match(full,/id="journeyComms" data-member-alert="bulletin"/);
 assert.match(full,/set\("journeyComms", "\/athletes\/bulletin\/announcements.html"\)/);
 assert.match(nav,/\["Bulletin", "\/athletes\/bulletin\/announcements.html"\]/);
 assert.match(nav,/if\(messageAllowed\)items=\[\.\.\.items,\["Message Coach"/);
 assert.match(logic,/refreshCommunications\("athlete",athleteId,\{messages,schedule:experience==="full"\}\)/);
 assert.match(attention,/if\(messages\)tasks.push/);
});
test("Sandman Method is visible beneath overview with accessible working pillar links",()=>{
 const h=read("public/parent/system/handouts/how-the-system-works.html");
 assert.doesNotMatch(h,/<details class="parent-method"|<summary>/);
 assert.match(h,/<section class="parent-method" aria-labelledby="parentMethodTitle">/);
 assert.match(h,/Tap Combat, Strength, or Honor to explore each pillar/);
 for(const pillar of ["combat","strength","honor"])assert.match(h,new RegExp('parent-method-hotspot '+pillar+'[\\s\\S]*?href="/pillars/'+pillar+'\\.html'));
 assert.ok(h.indexOf('class="system-page-hero"')<h.indexOf('class="parent-method"') && h.indexOf('class="parent-method"')<h.indexOf('class="system-page-grid"'));
});

test("Scoped repairs keep original XP summary, weekly schedule and existing eligibility",()=>{
 const css=read("public/parent/my-athlete/my-athlete.css");
 assert.doesNotMatch(css,/parent-my-athlete \.athlete-hero__summary\{grid-template-columns:repeat\(2/);
 const schedule=read("public/parent/schedule/index.html");assert.doesNotMatch(schedule,/schedule-notice-archive/);
 const nav=read("public/assets/js/athlete-nav.js");assert.match(nav,/section\("Training Tools",tools\)\+section\("Communications",comms\)/);
 const notices=read("public/communications/athlete/announcements-feed.js");assert.match(notices,/slice\(0,2\)/);assert.match(notices,/n\.pinned\|\|n\.unread\|\|recent\.has/);
 const receipts=read("public/assets/js/notice-attention.js");assert.match(receipts,/data-explicit-read/);assert.match(receipts,/readButton\.addEventListener\("click",markRead\)/);
 for(const p of ["public/athletes/arsenal/combat/p2l/path2legend-simplified-skill-tree.js","public/assets/js/youth-simplified-skill-tree.js"]){const source=read(p);assert.match(source,/<details class="rank-tree completed-rank"/);assert.match(source,/locked-rank/);assert.doesNotMatch(source,/<details class="rank-tree completed-rank" open/);}
});


test("Parent presentation polish preserves existing filters and accessible Method links",()=>{
  const page=read("public/parent/updates/index.html"),js=read("public/parent/updates/updates.js");
  assert.match(page,/id="recent-updates" type="radio" name="update-period" value="recent" checked/);
  assert.match(page,/id="archive-updates" type="radio" name="update-period" value="archive"/);
  for(const id of ["athlete-filter","only-unread","milestones","read-all"])assert.match(page,new RegExp('id="'+id+'"'));
  assert.match(js,/archive\.onchange = \(\) => \{ if\(archive\.checked\) unread\.checked=false; unread\.disabled=archive\.checked; load\(\); \}/);
  assert.match(js,/if \(recent\) recent\.onchange = archive\.onchange/);
  assert.match(js,/archive: archive\.checked/);
  const method=read("public/parent/system/handouts/how-the-system-works.html");
  for(const phrase of ["Pressure reveals character.","Earned, not inherited.","Not awarded. Lived."])assert.ok(method.includes(phrase));
  assert.match(method,/\.parent-method-heading\{position:absolute;[^}]*clip-path:inset\(50%\)/);
  assert.doesNotMatch(method,/\.parent-method-hotspot:hover/);
  assert.match(method,/\.parent-method-hotspot:focus-visible/);
  assert.match(method,/Access and assignments/);
  assert.match(method,/How growth is recognized/);
  const css=read("public/assets/css/pillars.css");
  assert.match(css,/html\.parent-pillar-context body\.theme-day \.pillar-page\{\s*--text-soft:var\(--text\)/);
  assert.match(css,/html\.parent-pillar-context body\.theme-day \.pillar-page \.eyebrow\{\s*color:var\(--gold-deep\)/);
});

test("Parent Bulletin preserves canonical roster ID and exposes request failures", async()=>{
 const {runInNewContext}=await import("node:vm");
 const source=read("public/communications/parent/announcements-feed.js");
 const resolver=source.slice(source.indexOf("async function resolveLinkedAthlete()"),source.indexOf("/* =========================\n   ANNOUNCEMENT FILTER"));
 const athletes=[{id:"MiXeD",athleteUid:"alternate",uid:"other"},{id:"Sibling"}];
 const resolve=(requested)=>runInNewContext(resolver+"\nresolveLinkedAthlete()",{
   getMyAthleteCall:async()=>({data:{ok:true,linked:true,athletes,athlete:athletes[0]}}),
   getRequestedAthleteUid:()=>requested
 });
 assert.equal((await resolve("MIXED")).athleteUid,"MiXeD");
 assert.equal((await resolve("SIBLING")).athleteUid,"Sibling");
 assert.equal((await resolve("UNKNOWN")).athleteUid,"MiXeD");
 assert.match(source,/currentAthleteUid = athlete\.athleteUid;/);
 assert.match(source,/error\?\.message \|\|/);
 assert.match(read("public/assets/js/parent-schedule-attention.js"),/Schedule notices temporarily unavailable/);
 assert.match(read("public/assets/js/parent-schedule-attention.js"),/Resource notices temporarily unavailable/);
});

test("compact schedules outline the status separately from today's classes and the populated preview", () => {
  const parent = read("public/parent/schedule/schedule.css");
  const athlete = read("public/communications/athlete/schedule.html");
  assert.match(parent, /#today-box\.schedule-state--complete > \.status-row,[^{]*#next-training-day:not\(\[hidden\]\)\s*\{\s*border:2px solid #46c88b/);
  assert.match(athlete, /#today-box > \.item:first-child\s*\{\s*border:2px solid #48bb78/);
  assert.match(athlete, /#next-training-day:has\(> \.item > \.item-top\)\s*\{\s*border:2px solid #48bb78/);
});
