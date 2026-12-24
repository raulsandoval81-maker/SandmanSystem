import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {linkedRoster,scheduledTest,unreadConversations,attentionLabel,pinnedNoticeCount,teamNoticeVisible} from "../../public/assets/js/member-attention-policy.js";
const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
test("Parent Home retains exactly four direct cards and shows Updates in Home and drawer",()=>{
 const home=read("public/parent/index.html"),nav=read("public/assets/js/parent-nav.js");
 assert.equal((home.match(/<a class="card family-priority-card"/g)||[]).length,4);
 for(const href of ["/parent/my-athlete/","/parent/schedule/","/parent/messages/","/communications/parent/announcements-feed.html"])assert.ok(home.includes('href="'+href+'"'));
 assert.doesNotMatch(home,/parentUnreadBadge|const unread =|doc\(db, "system", "schedule"\)/);
 assert.match(nav,/Parent Menu/);assert.match(nav,/parent-drawer-close/);assert.match(nav,/Family Resources/);assert.match(nav,/Athlete Updates/);
 assert.equal((nav.match(/href:\s*"\/parent\/settings\//g)||[]).length,0);
 const messages=read("public/parent/messages/index.html");
 assert.doesNotMatch(messages,/Team Bulletin|Athlete Updates|Communication Center/);
 assert.match(home,/data-member-alert="updates"/);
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
 assert.equal(attentionLabel("schedule",4),"");
 assert.equal(attentionLabel("bulletin",1),"1 unread notice");
 assert.match(read("public/parent/index.html"),/Building stronger athletes\. Strengthening families together\./);
 assert.match(read("public/parent/schedule/schedule.css"),/schedule-state--next .status-row/);
 for(const file of ["athletes/hub/mini-hub.html","athletes/hub/full-hub.html","coaches/hub/index.html","parent/index.html"]){
   for(const key of ["messages","bulletin"])assert.ok(read("public/"+file).includes('data-member-alert="'+key+'"'));
 }
});

test("safety reporting never passes private context to a coach or academy mailbox",()=>{
  for(const path of ["parent/messages/index","communications/athlete/messages","communications/coach/coach-thread","management/hub/messages"]){
    const html=read("public/"+path+".html");
    assert.ok(html.includes('href="/communications/safety.html" referrerpolicy="no-referrer"'));
    assert.doesNotMatch(html,/mailto:|Independent of your coach/);
  }
  const page=read("public/communications/safety.html");
  assert.doesNotMatch(page,/mailto:|<script|<form|firebase/i);
  assert.match(page,/www\.cdss\.ca\.gov/);
  assert.match(page,/uscenterforsafesport\.org/);
});
