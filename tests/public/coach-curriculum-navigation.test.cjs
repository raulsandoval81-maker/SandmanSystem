const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const vm=require('node:vm');
const read=p=>fs.readFileSync('public/coaches/cards/'+p,'utf8');
const master=read('master/index.html');
const script=master.match(/<script>([\s\S]*?)<\/script>/)[1];
test('Master Cards is first and journey/direct practice shortcuts remain',()=>{
 const page=read('index.html');
 const first=page.match(/<div class="curriculum-feature">([\s\S]*?)<\/div>/)[1];
 assert.match(first,/href="\/coaches\/cards\/master\/index.html"/);
 for(const name of ['youth','teen','adult','warmup','conditioning','games','mat-talk'])assert.ok(page.includes('/coaches/cards/'+name+'/index.html'),name);
 assert.doesNotMatch(page,/\/coaches\/cards\/shared\/index.html/);
 assert.doesNotMatch(page,/T0–T7 skill progression/);
});
test('each navigation page uses the Coach shell, a single title and compact return',()=>{
 for(const p of ['index.html','master/index.html','youth/index.html','teen/index.html','adult/index.html','warmup/index.html']){
  const page=read(p);
  assert.match(page,/curriculum-workspace/);
  assert.match(page,/data-coach-shell-content/);
  assert.match(page,/coach-shell\.js\?v=/);
  assert.match(page,/coach-curriculum-workspace\.css/);
  assert.equal([...page.matchAll(/<h1>/g)].length,1,p);
  assert.equal([...page.matchAll(/class="curriculum-back"/g)].length,1,p);
 }
});
test('all seven verified discipline indexes are reachable from Master',()=>{
 for(const [journey,slugs] of [['youth',['z2h-wrestling','z2h-boxing','z2h-kickboxing']],['teen',['p2l-wrestling','p2l-boxing','p2l-kickboxing']],['adult',['q2m-mma']]])
  for(const slug of slugs){
   const href='/coaches/cards/'+journey+'/'+slug+'/';
   assert.ok(master.includes('href="'+href+'"'),href);
   assert.ok(read(journey+'/index.html').includes('href="'+href+'"'),href);
   assert.ok(fs.existsSync('public'+href+'index.html'),href);
  }
 assert.match(master,/<summary>Youth legacy curriculum reference<\/summary>/);
 assert.match(master,/<summary>Legacy session mix<\/summary>/);
 assert.match(master,/Shadow 14 · Prospect 17 · Competitor 20 · Contender 26 · Champion 30/);
});
test('Warm-ups chooser leads to the existing three support libraries',()=>{
 const page=read('warmup/index.html');
 for(const discipline of ['grappling','striking','mma']){
  const target='/coaches/cards/support/'+discipline+'/warmups/index.html';
  assert.ok(page.includes('href="'+target+'"'),target);
  assert.ok(fs.existsSync('public'+target),target);
 }
 assert.doesNotMatch(page,/localStorage|postAuthoritativeXp|httpsCallable|<form/);
});
test('unchanged approved Master script and its original controls',()=>{
 assert.equal(crypto.createHash('sha256').update(script).digest('hex'),'1d17cf8c3d48bc4cf67e5ebface8be49a2b5e9cca87e0d407acafaeb265335e2');
 for(const id of ['sessionTitle','sessionStatus','mixList'])assert.equal([...master.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
 for(const action of ['startSession','next','stop','clearMix'])assert.match(master,new RegExp('onclick="'+action+'\\(\\)"'));
});
test('active clipboard filter still locks nonmatching disciplines and preserves Muay Thai alias',()=>{
 const items=[['kickboxing','p2l'],['wrestling','p2l'],['kickboxing','z2h']].map(([discipline,journey])=>{
  const state={};const button={dataset:{},addEventListener(type,handler){this.handler=handler}};
  return {dataset:{discipline,journey},state,button,classList:{toggle(key,value){state[key]=value}},querySelector(){return button}};
 });
 const localStorage={getItem(key){return key==='sandman_clipboard_filter_v1'?'{"discipline":"muay-thai","journey":"p2l"}':null}};
 const doc={querySelectorAll(){return items},addEventListener(){},getElementById(){return {innerHTML:''}}};
 vm.runInNewContext(script+'\napplySessionFilterToMaster();',{document:doc,localStorage,alert(){}});
 assert.equal(items[0].state['active-session'],true);
 for(const item of items.slice(1)){assert.equal(item.state.dormant,true);assert.equal(item.button.dataset.sessionLocked,'1');}
});
