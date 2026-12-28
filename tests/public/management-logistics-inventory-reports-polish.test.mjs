import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';import {test} from 'node:test';
const read=p=>readFileSync(new URL('../../public/'+p,import.meta.url),'utf8');
const log=read('management/logistics/index.html'),logCss=read('management/logistics/logistics.css'),inv=read('management/inventory/index.html'),invCss=read('management/inventory/inventory.css'),rep=read('management/reports/index.html'),repCss=read('management/reports/reports.css');
test('Logistics uses one link per owning workspace, with both existing attendance counts',()=>{
 for(const id of ['logisticsScope','logisticsStatus','pendingReviewCount','activePracticeCount'])assert.match(log,new RegExp('id="'+id+'"'));
 for(const p of ['attendance','schedule','inventory'])assert.equal(log.split('href="/management/'+p+'/"').length-1,1);
 assert.ok(log.indexOf('pendingReviewCount')<log.indexOf('activePracticeCount'));
 assert.doesNotMatch(log,/Coordination Workspace/);assert.match(logCss,/operation-counts/);assert.match(log,/src="\.\/logistics.js"/);
});
test('Inventory stock first, movement second, history below and one-time setup last',()=>{
 const order=['id="stockRows"','id="movementForm"','id="movementRows"','id="openingPanel"'].map(x=>inv.indexOf(x));assert.ok(order.every(x=>x>=0));assert.deepEqual(order,[...order].sort((a,b)=>a-b));
 assert.match(inv,/<details class="inventory-panel inventory-opening-disclosure" id="openingPanel">\s*<summary>Opening inventory · one-time setup<\/summary>/);
 assert.match(inv,/id="importOpening" disabled/);assert.match(inv,/id="openingState"/);
 assert.match(inv,/147 shirts/);assert.match(invCss,/inventory-opening-disclosure summary/);
});
test('Inventory retains audited movement form, limits, options and instructions',()=>{
 for(const id of ['totalStock','youthStock','adultStock','lowStock','filterGroup','filterColor','movementAction','movementGroup','movementColor','movementSize','movementQuantity','movementAthlete','movementNote','movementGuidance','movementSubmit','inventoryScope','inventoryStatus']) assert.match(inv,new RegExp('id="'+id+'"'));
 for(const value of ['received','issued','returned','damaged','correction'])assert.match(inv,new RegExp('value="'+value+'"'));
 assert.match(inv,/id="movementQuantity"[^>]*min="1" max="500" step="1" value="1" required/);
 assert.match(inv,/Issuing a shirt never changes an athlete's XP, stripes, rank, enrollment or billing/);
 assert.match(inv,/src="\.\/inventory.js"/);
});
test('Reports preserves finalized metrics, day/discipline breakdowns and history',()=>{
 for(const id of ['reportsScope','reportsStatus','finalizedTotal','participationTotal','pendingTotal','dailyBreakdown','disciplineBreakdown','recentFinalized'])assert.match(rep,new RegExp('id="'+id+'"'));
 assert.match(rep,/Total recorded attendances/);assert.match(rep,/Corrections belong in the source workflow/);
 assert.match(rep,/src="\.\/reports.js"/);assert.match(repCss,/metric-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});
