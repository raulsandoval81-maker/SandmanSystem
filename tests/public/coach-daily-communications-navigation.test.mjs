import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync('public/'+p,'utf8');
test('Coach drawer has six operations and four communication tools, System resource group and no Team header strip',()=>{
 const shell=read('coaches/_ui/coach-shell.js');
 assert.doesNotMatch(shell, /aria-label="Team tools"/);
 assert.match(shell,/label: "Coach Resources", links: \[\["System Operations", "\/coaches\/system\/", "system"\]\]/);
 const operations=['Daily Operations','Practice Operations','Competition Operations','Athlete Operations','Team Operations','Emergency Operations'];let pos=-1;for(const label of operations){const next=shell.indexOf('["'+label+'"');assert.ok(next>pos,label);pos=next;}
 for(const [href,label] of [['/communications/coach/hub.html','Conversations'],['/communications/coach/broadcast.html','Broadcast'],['/communications/coach/announcements-feed.html','Bulletin'],['/coaches/support/','Support Request']])assert.match(shell,new RegExp('href="'+href+'"[^>]*>'+label+'<'));
 assert.match(shell,/data-member-alert="messages"/);assert.match(shell,/data-member-alert="bulletin"/);assert.match(shell,/href="\/coaches\/settings\/"/);
});
test('Communications has four real destinations, and Logistics owns calendar',()=>{
 const html=read('coaches/team/communication.html');
 assert.deepEqual([...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map(m=>m[1]),['Conversations','Broadcast','Bulletin','Support Request']);
 for(const href of ['/communications/coach/hub.html','/communications/coach/broadcast.html','/communications/coach/announcements-feed.html','/coaches/support/'])assert.ok(html.includes('href="'+href+'"'));
 assert.doesNotMatch(html,/href="\/communications\/coach\/schedule.html"/);
 assert.match(read('coaches/team/logistics.html'),/href="\/communications\/coach\/schedule.html"/);
});
test('Conversations preserves existing DOM IDs, module and bilingual utility',()=>{
 const html=read('communications/coach/hub.html');
 for(const id of ['open-id','btn-open','status','list','status2','list2'])assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
 assert.match(html,/src="\/communications\/coach\/hub.js\?v=20261011-team-3"/);
 assert.match(html,/href="\/communications\/coach\/bilingual-comms.html"/);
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
 assert.match(read('coaches/today/index.html'),/href="\/coaches\/support\/"/);
 assert.match(read('coaches/today/index.html'),/href="\/coaches\/management-notice\/"/);
 assert.match(read('coaches/today/index.html'),/href="\/communications\/coach\/broadcast.html"/);
});
