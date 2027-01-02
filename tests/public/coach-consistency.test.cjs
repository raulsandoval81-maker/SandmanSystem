const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=p=>fs.readFileSync('public/'+p,'utf8');
test('one Coach identity, page-specific header except Home, existing drawer routes and notices stay',()=>{
 const src=read('coaches/_ui/coach-shell.js');
 assert.match(src,/class="coach-shell__brand" href="\/coaches\/hub\/">Sandman Coach<\/a>/);
 assert.match(src,/textContent = home \? "Combat · Strength · Honor" : pageTitle/);
 assert.doesNotMatch(src,/home \? "Sandman Coach"/);
 assert.match(src,/href="\/coaches\/support\/"/);
 const daily=read('coaches/today/index.html');
 assert.doesNotMatch(daily,/href="\/coaches\/support\/"/);
 assert.match(daily,/href="\/coaches\/management-notice\/"/);
 assert.match(daily,/data-daily-protected hidden/);
 for(const p of ['coaches/lanes/honor/index.html','coaches/lanes/strength/index.html','coaches/notes/index.html'])assert.match(read(p),/<h1\b/);
});
test('shared Coach Home surfaces and contrast-safe heading gold are used without changing belt or danger tokens',()=>{
 const css=read('coaches/_ui/coach-shell.css');
 for(const token of ['--coach-shell-heading:#f0cf67','--coach-shell-heading:#8a6b08','--coach-shell-page-bg:#eee8dc','--coach-shell-panel:#fffaf0','--coach-shell-combat:#b52b2f','--coach-shell-strength:#20b8b0','--coach-shell-card-radius:16px'])assert.ok(css.includes(token),token);
 assert.match(read('coaches/today/today.css'),/--daily-gold:var\(--coach-shell-heading\)/);
 assert.match(read('coaches/safety/safety.css'),/\.emergency-banner/);
 assert.match(read('coaches/ceremonies/certificates/generator.css'),/@media print/);
 for(const p of ['coaches/ceremonies/awards.html','coaches/ceremonies/history.html'])assert.match(read(p),/class="ceremony-table-scroll"/);
});
test('existing Ceremony Planner only requests direct Coach and assigned location collections',async()=>{
 const html=read('coaches/ceremonies/index.html');
 const block=html.slice(html.indexOf('  async function getAthletesByTrack('),html.indexOf('  async function loadRoster('));
 const make=(role,deny=false)=>{
  const calls=[];
  const get=new Function('requireCoach','db','collection','query','where','getDocs','isActiveAthlete','mapTrackFromId',block+'return getAthletesByTrack;')(
   async()=>{if(deny)throw Error('denied');return {uid:'coach-fixture',staff:{role,scope:{locationIds:['assigned-fixture']}}}},
   {},()=>({collection:'athletes'}),(base,filter)=>({base,filter}),(...v)=>v,
   async(q)=>{calls.push(q);return {docs:[{id:'F8_A',data:()=>({})}]}},()=>true,()=> 'f8'
  );
  return {calls,get};
 };
 const c=make('coach');assert.equal((await c.get('f8')).length,1);
 assert.deepEqual(c.calls.map(q=>q.filter),[['coachUid','==','coach-fixture'],['coachIds','array-contains','coach-fixture'],['locationId','==','assigned-fixture']]);
 const a=make('admin');await a.get('f8');assert.deepEqual(a.calls,[{collection:'athletes'}]);
 const denied=make('coach',true);await assert.rejects(denied.get('f8'));assert.equal(denied.calls.length,0);
 assert.match(html,/Planning only\. Cooldown, a passed test, and a ready certificate are not a promotion/);
 const {ceremonyPlanningState}=await import('../../public/coaches/ceremonies/ceremony-planning-state.js');
 assert.equal(ceremonyPlanningState({testing:{state:'FREEZE'},ceremony:{pending:true}}),null);
 assert.match(ceremonyPlanningState({testing:{state:'COOLDOWN'}}).status,/planning only/);
 assert.match(ceremonyPlanningState({certificate:{ready:true}}).status,/not a promotion/);
 assert.equal(ceremonyPlanningState({}),null);
 assert.match(read('coaches/ceremonies/history.html'),/Local ceremony notes from this browser\. Not an official record/);
});
