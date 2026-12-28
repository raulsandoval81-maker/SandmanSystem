import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';
const read=p=>readFileSync(new URL('../../public/'+p,import.meta.url),'utf8');
const html=read('intake-management/index.html'),css=read('intake-management/enrollment-polish.css'),flow=read('management/enrollment-flow/enrollment-flow.js'),flowHtml=read('management/enrollment-flow/index.html');
test('Enrollment prioritizes submitted intakes, ready, awaiting, handoff then recent',()=>{
 const order=['enrollment-queue-card','enrollment-ready-card','enrollment-awaiting-card','enrollment-start-card','enrollment-recent-card'].map(c=>html.indexOf(c));
 assert.ok(order.every(x=>x>=0));
 assert.deepEqual(order,[...order].sort((a,b)=>a-b));
});
test('All existing intake IDs, alternate delivery, receipt guidance remain',()=>{
 for(const id of ['ready-intake-count','ready-intake-list','awaiting-intake-count','awaiting-intake-list','invite-link','btn-open-qr','btn-copy-token','btn-send-intake-email','manual-send-method','manual-send-note','btn-mark-intake-sent','invite-status','btn-find-intakes','pending-list','pending-count','approved-list']) assert.match(html,new RegExp('id="'+id+'"'));
 assert.match(html,/id="invite-link"\s+type="hidden"\s+readonly/);
 assert.match(html,/id="btn-mark-intake-sent"[\s\S]{0,100}disabled/);
 assert.match(html,/role="status"\s+aria-live="polite"/);
});
test('Delivery controls reveal from the exact existing link state; no new authorization',()=>{
 assert.match(css,/:not\(:has\(#invite-link\[value\]:not\(\[value=""\]\)\)\) :is\(\.intake-handoff-actions,\.manual-intake-delivery\)/);
 assert.doesNotMatch(css,/invite-status[^\n]*display:none/);
 assert.match(html,/handoff-idle-hint/);
});
test('Enrollment Flow retains all existing filters, search, refresh',()=>{
 for(const f of ['ALL','PAYMENT','ENROLLMENT','INTAKE','ACTIVATION']) assert.match(flowHtml,new RegExp('data-filter="'+f+'"'));
 for(const id of ['flowSearch','refreshFlow','flowList','flowDetail','flowVisibleCount']) assert.match(flowHtml,new RegExp('id="'+id+'"'));
});
const start=flow.indexOf('async function renderDetail(r)'),end=flow.indexOf('\n$("flowList").addEventListener',start);
const detail=flow.slice(start,end);
function renderer(history=async()=>[]){
 const nodes={flowDetail:{innerHTML:''},flowHistory:{innerHTML:''}};
 const ctx=vm.createContext({$:(id)=>nodes[id],esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),upper:s=>String(s).toUpperCase(),cents:v=>'$'+(v/100).toFixed(2),clean:s=>String(s??'').trim(),date:String,steps:()=>[{done:true,label:'Proposal',desc:'Recorded'}],history,console});
 vm.runInContext(detail+'\nthis.render=renderDetail',ctx);return {ctx,nodes};
}
const caseRecord={id:'A B',name:'Sample & Family',athletes:'Athlete',location:'Academy',stage:{label:'Intake submitted',next:'Management review'},feeKnown:true,feePaid:false,feeBalanceCents:3000,cash:96000,ledgerType:'historical',proposal:{status:'PAID'}};
test('Case overview shows current stage, next action, original links before finance and history',async()=>{
 const {ctx,nodes}=renderer();await ctx.render(caseRecord);
 const view=nodes.flowDetail.innerHTML;
 assert.match(view,/Sample &amp; Family/);
 assert.ok(view.indexOf('Intake submitted') < view.indexOf('Next action:'));
 assert.ok(view.indexOf('Next action:') < view.indexOf('flow-finance'));
 assert.ok(view.indexOf('Open Billing') < view.indexOf('flow-finance'));
 assert.match(view,/\/management\/billing\/\?proposalId=A%20B/);
 assert.match(view,/\/intake-management\/\?proposalId=A%20B/);
 assert.match(view,/\/connect\/proposals\/\?proposalId=A%20B/);
 assert.match(view,/Historical payments received/);assert.match(view,/\$30.00/);assert.match(view,/Balance to resolve/);
 assert.match(view,/<details class="flow-history-disclosure"><summary>Recent history/);
});
test('History uses selected case ID and renders read-only history',async()=>{
 let requested; const {ctx,nodes}=renderer(async id=>{requested=id;return [{event:'Intake submitted',createdAt:'Today',createdByName:'Management'}]});
 await ctx.render(caseRecord);assert.equal(requested,'A B');assert.match(nodes.flowHistory.innerHTML,/Intake submitted/);
});
test('Unknown selection remains empty and no action is offered',async()=>{
 const {ctx,nodes}=renderer();await ctx.render(null);assert.match(nodes.flowDetail.innerHTML,/Select an enrollment case/);assert.doesNotMatch(nodes.flowDetail.innerHTML,/Open Billing/);
});
