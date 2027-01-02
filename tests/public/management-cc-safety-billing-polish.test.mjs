import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const read=p=>readFileSync(new URL('../../public/'+p,import.meta.url),'utf8');
const cc=read('management/hub/messages.html'),safety=read('communications/safety-review.html'),bill=read('management/billing/index.html'),css=read('management/billing/billing.css');
test('Management CC stays in the existing management-only conversation view',()=>{
 assert.match(cc,/body data-view="management"/);
 assert.match(cc,/id="coachConversationStatus" role="status"/);
 assert.match(cc,/id="coachConversationList"/);
 assert.match(cc,/src="\/parent\/messages\/conversations.js\?v=person-first-2"/);
 assert.match(cc,/href="\/communications\/safety.html" referrerpolicy="no-referrer"/);
 assert.match(cc,/Reporting options are available even when messaging is closed or limited/);
 assert.match(cc,/Public inquiries remain in the Management Inbox/);
});
test('Assigned reports retain private review controls and no-index/referrer protection',()=>{
 assert.match(safety,/<meta name="referrer" content="no-referrer">/);
 assert.match(safety,/noindex,nofollow,noarchive/);
 assert.match(safety,/Use a private screen/);
 for(const id of ['status','cases','more','case','name','body','close'])assert.match(safety,new RegExp('id="'+id+'"'));
 assert.match(safety,/id="case" hidden/);
 assert.match(safety,/id="more" type="button" hidden/);
 assert.match(safety,/src="\/communications\/safety.js"/);
});
test('Billing preserves all four views, counts, search, queue and primary links',()=>{
 for(const v of ['NEEDS_ACTION','WAITING','PAID_READY','CLOSED'])assert.match(bill,new RegExp('data-view="'+v+'"'));
 for(const id of ['countNeedsAction','countWaiting','countPaidReady','countClosed','billingSearch','billingQueue','billingVisibleCount','refreshBilling','billingStatus'])assert.match(bill,new RegExp('id="'+id+'"'));
 assert.match(bill,/href="\/management\/enrollment-flow\/"/);
 assert.match(bill,/src="\/management\/billing\/billing.js\?v=20261031-prior-payment"/);
});
test('Exceptional tool remains reachable but collapsed, ordinary queue is not hidden',()=>{
 assert.match(bill,/<details class="billing-advanced-tools">\s*<summary>Advanced tools<\/summary>[\s\S]*?href="\/management\/manual-edge-case-proposal\/"[\s\S]*?<\/details>/);
 assert.ok(bill.indexOf('href="/management/enrollment-flow/"')<bill.indexOf('billing-advanced-tools'));
 assert.doesNotMatch(css,/\.billing-queue\s*\{[^}]*display\s*:\s*none/);
 assert.match(css,/\.billing-action\{white-space:normal;text-align:center;overflow-wrap:anywhere;min-height:44px/);
});
