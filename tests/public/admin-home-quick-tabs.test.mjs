import {readFileSync} from 'node:fs';import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const html=read('public/admin/hub/dashboard.html'),js=read('public/admin/hub/home-workspace.js'),css=read('public/admin/hub/home-workspace.css');
const keys=['command','governance','oversight','system','reference'];
const routes=['/admin/command-center/','/admin/people/staff.html','/admin/oversight/','/admin/reception/','/admin/system/progression-audit.html','/admin/system/xp-master-log.html','/admin/system/xp-adjustments.html','/admin/hub/','/admin/docs/'];
test('five tabs and all nine original links are retained once, in their existing owning groups',()=>{
 assert.deepEqual([...html.matchAll(/id="admin-tab-([^"]+)"/g)].map(m=>m[1]),keys);
 assert.deepEqual([...html.matchAll(/id="admin-panel-([^"]+)"/g)].map(m=>m[1]),keys);
 const workspace=html.match(/<section class="admin-home-workspace"[\s\S]*?<section class="portal-commitment"/)[0];
 assert.deepEqual([...workspace.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),routes);
 for(const k of keys){
  assert.match(html,new RegExp('aria-controls="admin-panel-'+k+'"'));
  assert.match(html,new RegExp('id="admin-panel-'+k+'" aria-labelledby="admin-heading-'+k+'"'));
 }
 assert.match(html,/role="tablist" aria-label="Quick tabs" hidden/);
 assert.doesNotMatch(html,/<section class="admin-section admin-quick-panel"[^>]*\bhidden\b/);
 assert.match(workspace,/Owner only/);
});
test('Four concise pillars, original tagline, full doctrine destination remain',()=>{
 const commitment=html.match(/<section class="portal-commitment"[\s\S]*?<\/section>/)[0];
 assert.deepEqual([...commitment.matchAll(/<h3>(.*?)<\/h3>/g)].map(m=>m[1]),['Creed','Code','Goal','Mission']);
 assert.equal((commitment.match(/<li>/g)||[]).length,4);
 assert.match(commitment,/<p>Character today <span>A stronger tomorrow<\/span><\/p>/);
 assert.match(html,/href="\/admin\/hub\/"[\s\S]*?Creed · Code · Goal · Mission/);
});
test('Existing admin gate and shell identity retained',()=>{
 assert.match(html,/id="adminShell" class="admin-shell" hidden/);
 assert.match(html,/await requireAdmin\(\)/);
 assert.match(html,/shell.hidden = false/);
 assert.match(html,/window.location.replace\(\x60\/admin\/auth\/login.html\?returnUrl=/);
 assert.match(html,/id="adminIdentity"/);
 assert.match(html,/id="arrivalName"/);
 assert.match(html,/src="\/assets\/js\/admin-nav.js" defer/);
 assert.doesNotMatch(js,/firebase|fetch\s*\(|localStorage|sessionStorage|requireAdmin/);
});
function element(){return {hidden:false,tabIndex:0,attrs:new Map(),handlers:{},focused:false,setAttribute(k,v){this.attrs.set(k,v)},getAttribute(k){return this.attrs.get(k)},addEventListener(k,fn){this.handlers[k]=fn},focus(){this.focused=true}}}
function fixture(missing=false){
 const tabs=keys.map(k=>{const e=element();e.id='admin-tab-'+k;e.setAttribute('aria-controls','admin-panel-'+k);return e});
 const panels=keys.map(()=>element()),tablist={hidden:true,querySelectorAll:()=>tabs};
 const document={querySelector:()=>({querySelector:()=>tablist}),getElementById:id=>missing&&id.endsWith('system')?null:panels[keys.indexOf(id.replace('admin-panel-',''))]};
 vm.runInNewContext(js,{document});return {tabs,panels,tablist};
}
test('Selecting each tab reveals one panel; arrows/Home/End accessible',()=>{
 const {tabs,panels,tablist}=fixture();assert.equal(tablist.hidden,false);
 for(let i=0;i<5;i++){tabs[i].handlers.click();assert.equal(panels.filter(p=>!p.hidden).length,1);assert.equal(panels[i].hidden,false);assert.equal(tabs[i].getAttribute('aria-selected'),'true');assert.equal(panels[i].getAttribute('aria-labelledby'),tabs[i].id);}
 let prevented=false;tabs[4].handlers.keydown({key:'ArrowRight',preventDefault(){prevented=true}});assert.ok(prevented);assert.ok(tabs[0].focused);assert.equal(panels[0].hidden,false);
 tabs[0].handlers.keydown({key:'End',preventDefault(){}});assert.ok(tabs[4].focused);
});
test('Incomplete enhancement remains fail-open for all links',()=>{
 const {panels,tablist}=fixture(true);assert.equal(tablist.hidden,true);assert.ok(panels.every(p=>!p.hidden));
});
test('Compact CSS is scoped to Admin Home and supports mobile and focus',()=>{
 assert.match(css,/\.admin-home-workspace \[hidden\]/);
 assert.match(css,/\.admin-quick-tabs button:focus-visible/);
 assert.match(css,/@media \(max-width: 480px\)/);
 assert.match(css,/@media \(prefers-reduced-motion: reduce\)/);
});
