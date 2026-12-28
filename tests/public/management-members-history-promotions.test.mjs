import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const read=p=>readFileSync(new URL('../../public/'+p,import.meta.url),'utf8');
const members=read('management/members/index.html'),membersCss=read('management/members/members.css'),history=read('management/pipeline-history/index.html'),historyCss=read('management/pipeline-history/pipeline-history.css'),promos=read('connect/admissions-requests/index.html'),promoCss=read('connect/admissions-requests/admissions-requests.css');
test('Member Access leads with existing athlete search and keeps account-only guidance',()=>{
 assert.match(members,/<h1>Member Access<\/h1>/);
 assert.ok(members.indexOf('<h1>')<members.indexOf('management-page-guide'));
 for(const id of ['memberSearchForm','memberSearch','searchButton','searchStatus','searchResults','memberDetail','managerIdentity']) assert.match(members,new RegExp('id="'+id+'"'));
 assert.match(members,/id="memberSearch"[^>]+minlength="2"[^>]+required/);
 assert.match(members,/does not recreate enrollment/);
 assert.match(membersCss,/min-width:900px.*member-access-lanes\{grid-template-columns:repeat\(2/);
});
test('Pipeline History preserves archive, filters, results and read-only guide',()=>{
 assert.match(history,/href="\/management\/pipeline-history\/\?view=archive"/);
 for(const id of ['historySearch','academyFilter','stageFilter','historyStatus','historyList']) assert.match(history,new RegExp('id="'+id+'"'));
 assert.match(history,/Pipeline History is an audit and navigation surface/);
 assert.match(historyCss,/history-earlier-proposals summary/);
});
test('Promotions shows request statistics and filters before collapsed campaign',()=>{
 const after=promos.indexOf('<details class="seasonal-campaign-panel"');
 assert.ok(after>promos.indexOf('id="statusFilter"')&&after<promos.indexOf('id="requestList"'));
 assert.match(promos,/<details class="seasonal-campaign-panel" aria-label="Seasonal campaigns">\s*<summary>Seasonal campaigns · Winter Wrestling<\/summary>/);
 assert.match(promos,/href="\/promotions\/winter-wrestling\/"/);
 assert.match(promos,/href="\/connect\/interest\/"/);
 assert.match(promos,/href="\/connect\/try-a-class\/"/);
});
test('Promotional request controls and all status and type options remain present',()=>{
 for(const id of ['refreshBtn','countAll','countNew','countApproved','countScheduled','searchInput','typeFilter','statusFilter','pageStatus','requestList']) assert.match(promos,new RegExp('id="'+id+'"'));
 for(const value of ['REQUESTED_INTRO','PROMOTIONAL_INTRO','OPEN_PRACTICE','SEASONAL_INTEREST','new','under_review','approved','declined','scheduled','completed','proposal_ready','enrolled','closed'])assert.match(promos,new RegExp('value="'+value+'"'));
 assert.match(promoCss,/summary-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});
test('No replacement page entry points or shared resources',()=>{
 assert.match(members,/src="\.\/members.js"/);
 assert.match(history,/src="\.\/pipeline-history.js\?v=20261007-3"/);
 assert.match(promos,/src="\/connect\/admissions-requests\/admissions-requests.js(?:\?v=20261106-winter2)?"/);
 for(const page of [members,history,promos])assert.match(page,/src="\/management\/shared\/management-shell.js"/);
});
