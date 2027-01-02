import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {groupMessageThreads,isArchivedMessage} from '../../public/assets/js/person-first-messages.js';
const read=p=>fs.readFileSync('public/'+p,'utf8');
test('Coach drawer has six operations and four communication tools, System resource group and no Team header strip',()=>{
 const shell=read('coaches/_ui/coach-shell.js');
 assert.doesNotMatch(shell, /aria-label="Team tools"/);
 assert.match(shell,/label: "Coach Resources", links: \[\["System Operations", "\/coaches\/system\/", "system"\]\]/);
 const operations=['Daily Operations','Practice Operations','Competition Operations','Athlete Operations','Team Operations','Emergency Operations'];let pos=-1;for(const label of operations){const next=shell.indexOf('["'+label+'"');assert.ok(next>pos,label);pos=next;}
 for(const [href,label] of [['/communications/coach/hub.html','Conversation · Messaging'],['/communications/coach/broadcast.html','Broadcast · Announcements'],['/communications/coach/announcements-feed.html','Bulletin · Post'],['/coaches/support/','Support Request']])assert.match(shell,new RegExp('href="'+href+'"[^>]*>'+label+'<'));
 assert.match(shell,/data-member-alert="messages"/);assert.match(shell,/data-member-alert="bulletin"/);assert.match(shell,/href="\/coaches\/settings\/"/);
});
test('Communications has four real destinations, and Logistics owns calendar',()=>{
 const html=read('coaches/team/communication.html');
 assert.deepEqual([...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map(m=>m[1]),['Conversation · Messaging','Broadcast · Announcements','Bulletin · Post','Support Request']);
 for(const href of ['/communications/coach/hub.html','/communications/coach/broadcast.html','/communications/coach/announcements-feed.html','/coaches/support/'])assert.ok(html.includes('href="'+href+'"'));
 assert.doesNotMatch(html,/href="\/communications\/coach\/schedule.html"/);
 assert.match(read('coaches/team/logistics.html'),/href="\/communications\/coach\/schedule.html"/);
});
test('Conversations preserves existing DOM IDs, module and bilingual utility',()=>{
 const html=read('communications/coach/hub.html');
 for(const id of ['new-message','recipient-search','status','list','conversation-archive','archive-list'])assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
 assert.match(html,/src="\/communications\/coach\/hub.js\?v=person-first-2"/);
 assert.doesNotMatch(html,/href="\/communications\/coach\/bilingual-comms.html"/);
 const detail=read('communications/coach/coach-thread.html'), broadcast=read('communications/coach/broadcast.html');
 assert.match(detail,/class="comms-reply-builder"><a[^>]+href="\/communications\/coach\/bilingual-comms.html"/);
 assert.match(broadcast,/class="comms-composer-tools"><a[^>]+href="\/communications\/coach\/bilingual-comms.html"/);
 assert.match(detail,/src="\/parent\/messages\/conversations.js\?v=person-first-2"/);
 assert.match(detail,/href="\/communications\/safety.html"/);
 assert.doesNotMatch(html,/href="\/communications\/coach\/schedule.html"/);
});
test('System Operations offers a curated resource hub, with no stale duplicate controls',()=>{
 const html=read('coaches/system/index.html');
 assert.deepEqual([...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map(m=>m[1]),['Curriculum','Coach Tools','Forms &amp; Templates','Published Schedule','XP Corrections']);
 for(const href of ['/coaches/cards/','/coaches/tools/','/coaches/forms/','/communications/coach/schedule.html','/coaches/system/xp-corrections/'])assert.ok(html.includes('href="'+href+'"'));
 assert.doesNotMatch(html,/href="\/coaches\/(settings|profiles|management-notice|logs|hub|support)\//);
 const tools=read('coaches/tools/index.html');
 assert.match(tools,/href="\/communications\/coach\/bilingual-comms.html"/);
 assert.doesNotMatch(tools,/arena-log|coach-weekly|video-notes|leaderboard|meeting-board|motivation|tournament.html/);
 const forms=read('coaches/forms/index.html');
 for(const href of ['/lab/arena-track/engine/templates/match-sheet-print.html','/lab/arena-track/engine/templates/dual-meet-sheet.html','/coaches/team/culture.html'])assert.ok(forms.includes('href="'+href+'"'));
 assert.doesNotMatch(forms,/parent-handbook-2025|volunteer-intake-digital|volunteer-signup-print/);
});
test('Support Request and System use one canonical existing XP chooser; original forms remain reachable',()=>{
 const support=read('coaches/support/index.html');
 assert.match(support,/<h1>Support Request<\/h1>/);
 assert.match(support,/General support requests are not available online yet/);
 assert.doesNotMatch(support,/<form|type="submit"/);
 assert.match(support,/href="\/coaches\/system\/xp-corrections\/"/);
 const xp=read('coaches/system/xp-corrections/index.html');
 assert.match(xp,/<h1>XP Corrections<\/h1>/);
 assert.match(xp,/href="\/coaches\/system\/"/);
 for(const [path,script] of [['coaches/xp-recovery/','recovery.js'],['coaches/academy-xp-reconciliation/','report.js']]){
  assert.ok(xp.includes('href="/'+path+'"'));const form=read(path+'index.html');
  assert.match(form,/href="\/coaches\/system\/xp-corrections\/"/);assert.ok(form.includes(script));
 }
 assert.doesNotMatch(read('coaches/today/index.html'),/href="\/coaches\/support\/"/);
 assert.match(read('coaches/_ui/coach-shell.js'),/href="\/coaches\/support\/"[^>]*>Support Request</);
 assert.match(read('coaches/today/index.html'),/href="\/coaches\/management-notice\/"/);
 assert.match(read('coaches/today/index.html'),/href="\/communications\/coach\/broadcast.html"/);
});

test('all Coach Communications task pages have one compact heading and no header utilities',()=>{
 for(const [p,title] of [['coaches/team/communication.html','Communications'],['communications/coach/hub.html','Conversation · Messaging'],['communications/coach/coach-thread.html','Conversation · Messaging'],['communications/coach/broadcast.html','Broadcast · Announcements'],['communications/coach/announcements-feed.html','Bulletin · Post'],['communications/coach/bilingual-comms.html','Bilingual Message Builder'],['coaches/support/index.html','Support Request']]){
  const h=read(p);assert.match(h,/coach-comms-modern/);assert.match(h,/coach-comms-workspace.css/);
  assert.deepEqual([...h.matchAll(/<h1>([^<]+)<\/h1>/g)].map(m=>m[1]),[title]);
  assert.equal([...h.matchAll(/class="comms-return"/g)].length,1);
  assert.doesNotMatch(h.match(/<header class="comms-heading">.*?<\/header>/s)[0],/bilingual-comms.html/);
 }
});
test('Broadcast keeps all publishing, targeting and moderation fields accessible',()=>{
 const h=read('communications/coach/broadcast.html');
 for(const id of ['bc-category','bc-title','bc-audience-type','bc-scope','bc-discipline','bc-resource-url','bc-facility','bc-journey','bc-preview','bc-expires-on','bc-message','bc-post','bc-status','bc-feed','toggle-archived'])assert.equal([...h.matchAll(new RegExp('id="'+id+'"','g'))].length,1,id);
 assert.match(h,/<details class="card comms-secondary comms-broadcast-history">/);
 assert.match(h,/src="\/communications\/coach\/broadcast.js"/);
 const b=read('communications/coach/announcements-feed.html');
 assert.match(b,/href="#archive"/);assert.match(b,/id="feed"/);assert.match(b,/id="empty"/);assert.match(b,/src="\/communications\/coach\/announcements-feed.js"/);
});
test('Bilingual builder keeps translation, preview, copy and publication controls',()=>{
 const h=read('communications/coach/bilingual-comms.html');
 for(const id of ['pc-subject','pc-audience-type','pc-facility','pc-journey','pc-preview','pc-expires-on','pc-scope','pc-discipline','pc-en','pc-es','btn-en-to-es','btn-es-to-en','btn-copy-en','btn-copy-es','btn-copy-both','btn-post-bulletin','pc-status','preview','preview-title','preview-text','preview-confidence','preview-apply','preview-cancel'])assert.equal([...h.matchAll(new RegExp('id="'+id+'"','g'))].length,1,id);
 assert.match(h,/src="\/communications\/coach\/bilingual-comms.js"/);
});

test("the active inbox groups by authorized athlete context and mode, not display name",()=>{
 const rows=[{id:"p1",athleteUid:"A",athleteName:"Same",role:"coach",mode:"parent",updatedAt:2,unread:true},{id:"p2",athleteUid:"A",athleteName:"Same",role:"coach",mode:"parent",updatedAt:1},{id:"t1",athleteUid:"A",athleteName:"Same",role:"coach",mode:"teen",updatedAt:3,unread:true},{id:"p3",athleteUid:"B",athleteName:"Same",role:"coach",mode:"parent",updatedAt:4}];
 const groups=groupMessageThreads(rows);
 assert.equal(groups.length,3);
 assert.deepEqual(groups.map(g=>g.threads.map(t=>t.id)),[["p3"],["t1"],["p1","p2"]]);
 assert.equal(groups[2].unread,1);
 assert.equal(groups[1].context,"Teen · Guardian visible");
 assert.deepEqual(groupMessageThreads([{id:"legacy-a",role:"coach",mode:"parent",athleteName:"Same"},{id:"legacy-b",role:"coach",mode:"parent",athleteName:"Same"}]).map(g=>g.threads.length),[1,1]);
});
test("archive retains existing terminal statuses and unread counts without new actions",()=>{
 const source=read('communications/coach/hub.js');
 const rows=[{id:"open",status:"open",unread:true},{id:"closed",status:"closed",unread:true},{id:"resolved",status:"resolved"},{id:"email",status:"email"}];
 assert.deepEqual(rows.filter(isArchivedMessage).map(x=>x.id),["closed","resolved","email"]);
 assert.match(source,/threadRows\.filter\(row=>!isArchivedMessage\(row\)\)/);
 assert.match(source,/threadRows\.filter\(isArchivedMessage\)/);
 assert.match(source,/publishAttention\("messages",threadRows\.filter\(row=>row\.unread\)\.length\)/);
 assert.match(source,/quickMessages"\)\(\{action:"list"\}\)/);
 assert.doesNotMatch(source,/action:"open"|action:"send"|action:"delete"/);
 const renderer=read('parent/messages/conversations.js');assert.match(renderer,/\["resolve", view === "coach" \? "Close & archive" : "Resolve"\]/);assert.match(renderer,/\["email", view === "coach" \? "Move to email & archive" : "Move to email"\]/);assert.match(renderer,/No email is sent automatically/);assert.match(renderer,/view !== "coach" && t.status === "email"/);assert.doesNotMatch(renderer,/Email follow-up \/ escalation/);assert.match(renderer,/comms-conversation-options/);
});

test("two guardians of the same athlete remain distinct private inbox groups",()=>{
 const base={role:"coach",mode:"parent",athleteUid:"A",athleteName:"Same Athlete"};
 const groups=groupMessageThreads([
   {...base,id:"parent-1a",contactId:"g1",contactLabel:"Guardian One",updatedAt:3},
   {...base,id:"parent-1b",contactId:"g1",contactLabel:"Guardian One",updatedAt:1},
   {...base,id:"parent-2",contactId:"g2",contactLabel:"Guardian Two",updatedAt:2},
 ]);
 assert.deepEqual(groups.map(g=>g.threads.map(t=>t.id)),[["parent-1a","parent-1b"],["parent-2"]]);
 assert.deepEqual(groups.map(g=>g.title),["Guardian One","Guardian Two"]);
});
