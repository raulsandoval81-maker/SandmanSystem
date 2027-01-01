import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync('public/'+p,'utf8');
test('Coach drawer has six operations and four communication tools, no System shortcut or Team header strip',()=>{
 const shell=read('coaches/_ui/coach-shell.js');
 assert.doesNotMatch(shell, /\["System Operations",|aria-label="Team tools"/);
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
test('Support Request is limited to existing Management-bound XP requests; both older URLs and forms remain reachable',()=>{
 const support=read('coaches/support/index.html');
 assert.match(support,/<h1>Support Request<\/h1>/);
 assert.match(support,/General support requests are not available online yet/);
 assert.doesNotMatch(support,/<form|type="submit"/);
 for(const [path,script] of [['coaches/xp-recovery/','recovery.js'],['coaches/academy-xp-reconciliation/','report.js']]){
  assert.ok(support.includes('href="/'+path+'"'));const form=read(path+'index.html');
  assert.match(form,/href="\/coaches\/support\/"/);assert.ok(form.includes(script));
 }
 assert.match(read('coaches/system/index.html'),/url=\/coaches\/hub\//);
 assert.match(read('coaches/system/xp-corrections/index.html'),/url=\/coaches\/support\//);
 assert.match(read('coaches/today/index.html'),/href="\/coaches\/support\/"/);
 assert.match(read('coaches/today/index.html'),/href="\/coaches\/management-notice\/"/);
 assert.match(read('coaches/today/index.html'),/href="\/communications\/coach\/broadcast.html"/);
});
