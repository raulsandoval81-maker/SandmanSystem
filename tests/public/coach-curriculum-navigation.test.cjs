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
 assert.doesNotMatch(master,/<summary>Youth legacy curriculum reference<\/summary>/);
 assert.match(master,/<summary>Legacy session mix<\/summary>/);
 assert.match(master,/data-catalog-journey="Z2H" hidden/);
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

test('Youth and Teen discipline navigation presents current ranks with no visible legacy tier hubs',()=>{
 for(const slug of ['wrestling','boxing','kickboxing']){
  const youth=read('youth/z2h-'+slug+'/index.html');
  assert.match(youth,/curriculum-discipline/);
  assert.doesNotMatch(youth,/data-legacy-base|legacy-reference|Legacy T0/);
  assert.match(youth,/Champion Extended Development is a separate Coach reference/);
  const teen=read('teen/p2l-'+slug+'/index.html');
  const ranks=['Apprentice','Warrior','Hero','Veteran','Legend'];
  for(let i=0;i<5;i++){
   const rank=ranks[i],rankFile='teen/p2l-'+slug+'/t'+i+'/index.html';
   assert.ok(teen.includes('Open '+rank),rank);
   assert.ok(teen.includes('/coaches/cards/'+rankFile),rankFile);
   const hub=read(rankFile);
   assert.match(hub,new RegExp('<h1>[^<]+ · '+rank+'</h1>'));
   assert.doesNotMatch(hub,/>[^<]*\bT[0-7]\b[^<]*</);
   const links=[...hub.matchAll(/class="placement-card" href="([^"]+)"/g)].map(x=>x[1]);
   assert.ok(links.length>0);
   assert.ok(teen.includes(rank+' · '+links.length+' skills'));
   for(const link of links)assert.ok(fs.existsSync('public'+link),link);
  }
  assert.doesNotMatch(teen,/Open T[0-7] Hub|Foundry 4/);
 }
 const mat=read('mat-talk/index.html');
 assert.match(mat,/curriculum-discipline/);
 assert.match(mat,/Youth Standards/);
 assert.match(mat,/Teen Mat Talk/);
 assert.ok(mat.includes('/coaches/execution/clipboard-2.0/'));
 for(const link of [...mat.matchAll(/class="mat-tile" href="([^"]+)"/g)].map(x=>x[1]))assert.ok(fs.existsSync('public'+link),link);
});

test('location-aware catalog contains only real libraries and reuses existing program filters',async()=>{
 const importFile=async p=>import('data:text/javascript;base64,'+fs.readFileSync(p).toString('base64'));
 const c=await importFile('public/assets/js/curriculum-catalog.js');
 const policy=await importFile('public/coaches/execution/session-builder/session-entry-policy.js');
 assert.equal(c.CURRICULUM_DISCIPLINES.length,7);
 const syv=c.assignedCurriculum(policy.programsForLocation('santa-ynez-valley'));
 assert.deepEqual(syv.map(d=>d.programId),['youth-z2h-wrestling','youth-z2h-muay-thai','teen-p2l-wrestling','teen-p2l-boxing']);
 assert.equal(c.assignedCurriculum(policy.programsForLocation('lompoc')).length,0);
 assert.deepEqual(c.curriculumLocations(['santa-ynez-valley'],['santa-ynez-valley','lompoc'],false),['santa-ynez-valley']);
 assert.deepEqual(c.curriculumLocations(['unknown'],['santa-ynez-valley','lompoc'],false),[]);
 assert.equal(c.chooseCurriculumLocation(['santa-ynez-valley'],'lompoc'),'santa-ynez-valley');
 assert.equal(c.chooseCurriculumLocation(['santa-ynez-valley','lompoc'],'unknown'),'');
 assert.equal(c.chooseCurriculumLocation(['santa-ynez-valley','lompoc'],'lompoc'),'lompoc');
 assert.equal(c.assignedCurriculum([{programId:'adult-q2m-mma'}])[0].journey,'Q2M');
 for(const d of c.CURRICULUM_DISCIPLINES){
   assert.ok(fs.existsSync('public'+d.href+'index.html'));
   if(d.manifest)assert.ok(fs.existsSync('public'+d.manifest));
   else for(let i=0;i<5;i++)assert.ok(fs.existsSync('public'+c.rankSource(d,i)));
   assert.equal(c.safeCardPath(d,d.href+'t0/skill-01-stance.html'),d.href+'t0/skill-01-stance.html');
   assert.equal(c.safeCardPath(d,d.href+'../skill-01-stance.html'),null);
   assert.equal(c.safeCardPath(d,'https://unexpected.example/skill-01-stance.html'),null);
 }
 const scope=read('curriculum-location.js');
 assert.match(scope,/await requireCoach\(\)/);
 assert.match(scope,/programsForLocation\(location\)/);
 assert.match(scope,/hideAll\(\)/);
 const admin=fs.readFileSync('public/admin/curriculum/curriculum.js','utf8');
 assert.match(admin,/await requireAdmin\(\)/);
 assert.match(admin,/safeCardPath\(d,entry.href\)/);
 assert.doesNotMatch(admin,/\.innerHTML|\.outerHTML|insertAdjacentHTML|httpsCallable|updateDoc|setDoc|data-add-card.*addEventListener/);
 for(const link of ['public/admin/hub/dashboard.html','public/assets/js/admin-nav.js'])assert.match(fs.readFileSync(link,'utf8'),/\/admin\/curriculum\//);
});
