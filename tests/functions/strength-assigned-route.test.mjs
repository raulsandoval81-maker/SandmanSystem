import { isAdult, adultQuest, adultStudy, mmaTree } from "../../public/assets/js/adult-quest.js";
import { SPARTAN_CLOCK } from "../../public/assets/js/spartan-workout-clock.js";
import { athleteShadowHref, resolveAthleteShadowRoute } from "../../public/assets/js/athlete-shadow-route.js";
import { canPreviewFirstSpartan, isUnstartedSpartan, loadFirstSpartanWorkout } from "../../public/assets/js/spartan-first-session.js";
import { spartanCardLabel, characterCardLabel } from "../../public/assets/js/athlete-pillar-card-labels.js";
import { ironWorkPhase, olderPillarAvailability, rankProgressCopy } from "../../public/assets/js/athlete-cleanup-copy.js";
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

import { athleteJourney } from "../../public/assets/js/athlete-journey-routes.js";

const source = readFileSync(new URL('../../public/athletes/arsenal/strength/strength.app.js',import.meta.url),'utf8')
  .replace(/^import .*;\n/gm,'');

async function render(athleteId, athlete, youthEligible=false, state={ session:null }) {
  const els = Object.fromEntries(['iron-work','spartan-assigned','spartan-session','conditioning'].map(name=>{
    const e = {hidden:true, label:{}};
    e.querySelector = ()=>e.label;
    return [name,e];
  }));
  let reads = 0;
  const seasonNote={textContent:""};
  await runInNewContext(source,{
    resolveSignedInSelfAthlete: async()=>({athleteId,athlete}),
    resolveF8RemoteAccess: ()=>({strength:youthEligible}),
    document:{getElementById:id=>els[id.replace('strength-','')],querySelector:()=>seasonNote},
    readCoachedStrengthPhase:async()=>{ reads++; return {phase:'inseason',source:'operational'}; },
    loadSpartanDelivery:async()=>state, spartanCardLabel:()=>"Spartan", athleteJourney,
    ironWorkPhase,
  });
  return {els,reads,seasonNote};
}

test('a verified older athlete with a former youth journey gets the F4 assigned workout',async()=>{
  const {els,seasonNote} = await render('F4_FIXTURE',{profileType:'teen',journey:'Road2Champion'});
  assert.equal(els['spartan-assigned'].href,'/athletes/lanes/f4-conditioning/?spartan=assigned');
  assert.equal(els['spartan-assigned'].hidden,false);
  assert.match(els.conditioning.href,/f4-conditioning/);
  assert.equal(els['iron-work'].href,'/athletes/lanes/strength/?id=F4_FIXTURE');
  assert.equal(els['iron-work'].label.textContent,'Iron Work · In-Season');
  assert.match(seasonNote.textContent,/Iron Work is optional/);
});
test('a verified adult opens the older Spartan route without a teen ID or legacy conditioning link',async()=>{
  const adult = { profileType:'adult', journey:'Quest2Mastery' };
  const ready = await render('Q2M_FIXTURE',adult,false,{ nextSessionN:1, delivery:{ state:'ready' } });
  assert.equal(ready.els['spartan-assigned'].href,'/athletes/lanes/f4-conditioning/?spartan=assigned');
  assert.equal(ready.els['spartan-assigned'].label.textContent,'Start Spartan · Session 1');
  assert.equal(ready.els.conditioning.hidden,true);
  assert.equal(ready.els['iron-work'].href,'/athletes/lanes/strength/?id=Q2M_FIXTURE');
  const revision=await render('Q2M_FIXTURE',adult,false,{ revisionSession:{ track:'f4',sessionN:1 },delivery:{ state:'paused' } });
  assert.equal(revision.els['spartan-assigned'].label.textContent,'Revise Spartan · Session 1');
  const locked=await render('Q2M_FIXTURE',adult,false,{ delivery:{ state:'locked' } });
  assert.equal(locked.els['spartan-assigned'].hidden,true);
  assert.equal((await render('OTHER_FIXTURE',{profileType:'adult'})).els['spartan-assigned'].hidden,true);
});
test('a verified eligible youth athlete gets the F8 assigned workout',async()=>{
  const {els} = await render('F8_FIXTURE',{profileType:'youth',journey:'Road2Champion'},true);
  assert.equal(els['spartan-assigned'].href,'/athletes/lanes/f8-conditioning/?spartan=assigned');
  assert.equal(els.conditioning.hidden,true);
  assert.equal(els.conditioning.href,undefined);
});
test('an ineligible youth athlete cannot open assigned or seasonal tiles',async()=>{
  const {els,reads} = await render('F8_FIXTURE',{profileType:'youth'},false);
  assert.equal(reads,0);
  assert.equal(els['spartan-assigned'].hidden,true);
  assert.equal(els['iron-work'].hidden,true);
});
test('no verified athlete means no assigned or seasonal links',async()=>{
  const {els,reads} = await render('',null);
  assert.equal(reads,0);
  assert.equal(els['spartan-assigned'].hidden,true);
  assert.equal(els['iron-work'].hidden,true);
});
test('an unknown training track does not receive a guessed assigned link',async()=>{
  const {els}=await render('OTHER_FIXTURE',{journey:'Road2Champion'});
  assert.equal(els['spartan-assigned'].hidden,true);
  assert.equal(els['iron-work'].hidden,true);
});

const retryModule = await import("data:text/javascript;base64,"+
  readFileSync(new URL("../../public/athletes/arsenal/arsenal-access-retry.js",import.meta.url)).toString("base64"));
const fullArsenal = readFileSync(new URL('../../public/athletes/arsenal/arsenal.app.js',import.meta.url),'utf8')
  .replace(/^import [\s\S]*?from "[^"]+";\n/gm,'')
  .replace('await loadUnlocks();','loadUnlocks()');

const assignedSpartan = { level: 1, nextSessionN: 3, session: { level: 1, sessionN: 3, track: "f4", status: "assigned" } };

async function fullStrength(discipline, unlocked=false, state=assignedSpartan, honorState=null) {
  const id='F4_FIXTURE', attrs={};
  const description={}, action={}, progress={};
  let reads = 0;
  const classes=new Set();
  classes.remove=classes.delete.bind(classes);
  const card={id:'strength-card',classList:classes,
    removeAttribute:k=>delete attrs[k],setAttribute:(k,v)=>{attrs[k]=v;},querySelector:sel=>({'p':description,'.pillar-action':action,'.pillar-progress':progress})[sel]||null};
  const honorAttrs={}, honorDescription={}, honorAction={}, honorProgress={};
  const fightProgress={}, combatAttrs={};
  const combatCard={id:"combat-card",classList:new Set(),setAttribute:(key,value)=>{combatAttrs[key]=value;},removeAttribute:key=>delete combatAttrs[key],querySelector:sel=>sel===".pillar-progress"?fightProgress:null};
  combatCard.classList.remove=combatCard.classList.delete.bind(combatCard.classList);
  const honorClasses=new Set();
  honorClasses.remove=honorClasses.delete.bind(honorClasses);
  const honorCard={id:'honor-card',classList:honorClasses,
    removeAttribute:k=>delete honorAttrs[k],setAttribute:(k,v)=>{honorAttrs[k]=v;},
    querySelector:sel=>({'p':honorDescription,'.pillar-action':honorAction,'.pillar-progress':honorProgress})[sel]||null};
  await runInNewContext(fullArsenal,{
    console:{log(){},error(_message,e){throw e;} },
    isAdult, adultQuest, adultStudy, mmaTree, athleteShadowHref, resolveAthleteShadowRoute, ...retryModule, olderPillarAvailability, rankProgressCopy, spartanCardLabel, characterCardLabel,
    canPreviewFirstSpartan, isUnstartedSpartan,
    loadFirstSpartanWorkout:()=>loadFirstSpartanWorkout(async path=>({ok:true,
      json:async()=>JSON.parse(readFileSync(new URL("../../public"+path,import.meta.url),"utf8"))})) ,
    combatDashboardModel:()=>({rank:"Warrior",xp:1245,cap:1600}),
    loadSpartanDelivery:async()=>{ reads++; if (state instanceof Error) throw state; return state; },
    loadHonorCardContext:async()=>honorState,
    formatLaneReleaseAt:()=>'Friday morning',
    resolveSignedInSelfAthlete:async()=>({athleteId:id,athlete:{
      tier:'T1',profileType:'teen',primaryDiscipline:'wrestling',journey:'Path2Legend',
      disciplines:{wrestling:{stripeCount:2},boxing:{stripeCount:0}},unlocks:{strength:unlocked}
    }}),
    athleteArsenalPage:()=>'/athletes/arsenal/arsenal.html',
    canonicalAthleteHref:()=>{throw Error('Fixture should stay on Full Arsenal');},
    document:{getElementById:key=>key==='strength-card'?card:key==='honor-card'?honorCard:key==='combat-card'?combatCard:null},
    window:{location:{search:'?id='+id+'&discipline='+discipline}}, URLSearchParams,
    localStorage:{getItem:()=>null,setItem(){}},
  });
  await new Promise(resolve=>setImmediate(resolve));
  return {...attrs, combatHref:combatAttrs.href, description:description.textContent, action:action.textContent, progress:progress.textContent, fightProgress:fightProgress.textContent, reads, honor:{...honorAttrs, description:honorDescription.textContent, progress:honorProgress.textContent, action:honorAction.textContent}};
}
test('Full Arsenal links verified primary training and falls back for an unverified secondary assignment', async () => {
  assert.equal((await fullStrength('wrestling')).combatHref, '/athletes/shadow-trainer/?discipline=wrestling');
  assert.equal((await fullStrength('boxing')).combatHref, '/athletes/arsenal/combat/?id=F4_FIXTURE&discipline=boxing');
});

test('Full Arsenal uses the selected discipline’s stripes or an existing shared Strength unlock',async()=>{
  const wrestling = await fullStrength('wrestling');
  assert.equal(wrestling.href,'/athletes/lanes/f4-conditioning/?spartan=assigned');
  assert.equal(wrestling.action,'Continue Session 3 ›');
  assert.equal(wrestling.progress,'5% of this level complete');
  assert.equal(wrestling.fightProgress,'78% of Warrior rank');
  assert.equal((await fullStrength('boxing'))['aria-disabled'],'true');
  assert.match((await fullStrength('boxing')).description,/Earn Stripe 1 in Boxing/);
  assert.equal((await fullStrength('boxing')).reads,0);
  assert.equal((await fullStrength('boxing',true)).href,'/athletes/lanes/f4-conditioning/?spartan=assigned');
});

test('Full Arsenal never offers Continue on missing, wrong-track, submitted, complete, or failed Spartan reads', async () => {
  for (const state of [null, { ...assignedSpartan, session: { ...assignedSpartan.session, track: "f8" } },
    { ...assignedSpartan, session: { ...assignedSpartan.session, status: "submitted" } },
    { complete: true }, new Error('unavailable')]) {
    const result = await fullStrength('wrestling', false, state);
    assert.equal(result.href, undefined);
    assert.equal(result.action, '');
    assert.equal(result['aria-disabled'], 'true');
  }
});

test('Full Arsenal opens the current Character session only after release', async () => {
  const context = { segmentId:"segment1", missionN:3, completionPercent:5 };
  const ready = await fullStrength('wrestling', false, assignedSpartan, {...context,status:'active'});
  assert.equal(ready.honor.href, '/athletes/lanes/honor/');
  assert.equal(ready.honor.progress, '5% of this segment complete');
  assert.equal(ready.honor.action, 'Continue Session 3 ›');
  assert.equal(ready.honor.description, 'Session 3 · Self');
  const waiting = await fullStrength('wrestling', false, assignedSpartan, {...context,status:'waiting',nextReleaseAt:new Date()});
  assert.equal(waiting.honor.href, undefined);
  assert.match(waiting.honor.description, /Next release: Friday morning/);
  const locked = await fullStrength('boxing', false, assignedSpartan, {...context,status:'active'});
  assert.equal(locked.honor.href, undefined);
});

const unstarted = { level:1, nextSessionN:1, complete:false, session:null };

test('Full Arsenal routes an eligible scheduled drop to the assigned workout', async () => {
  const state = { ...unstarted, delivery: { state: 'ready', sessionN: 1 } };
  const ready = await fullStrength('wrestling', false, state);
  assert.equal(ready.href, '/athletes/lanes/f4-conditioning/?spartan=assigned');
  assert.equal(ready.action, 'Start Session 1 ›');
  assert.equal((await fullStrength('boxing', false, state)).reads, 0);
  const paused = await fullStrength('wrestling', false, { ...state, delivery: { state: 'paused' } });
  assert.equal(paused.href, undefined);
  assert.equal(paused['aria-disabled'], 'true');
});

test('unstarted eligible F4 Strength shows the actual Session 1 lesson and zero progress', async()=>{
  const result = await fullStrength('wrestling', false, unstarted);
  assert.equal(result.progress,'0% of this level complete');
  assert.equal(result.description,'Session 1 · Discipline Under Fatigue');
  assert.equal(result.action,'Preview Session 1 ›');
  assert.equal(result.href,'/athletes/lanes/f4-conditioning/?spartan=preview&discipline=wrestling');
  assert.equal((await fullStrength('boxing',false,unstarted)).href,undefined);
  assert.equal((await fullStrength('wrestling',false,{...unstarted,nextSessionN:2})).href,undefined);
});

const conditioning = readFileSync(new URL('../../public/athletes/lanes/f4-conditioning/f4-conditioning.js',import.meta.url),'utf8')
  .replace(/^import [\s\S]*?from "[^"]+";\n/gm,'')
  .replace('if (previewSpartan) renderFirstSpartanPreview();','if (previewSpartan) await renderFirstSpartanPreview();');
const older = {tier:'T1',profileType:'teen',primaryDiscipline:'wrestling',disciplines:{wrestling:{stripeCount:2},boxing:{stripeCount:0}}};
async function preview({athlete=older,id='F4_FIXTURE',discipline='wrestling',state=unstarted}={}) {
  const reads=[], redirects=[], lane={}, back={}, heading={}, subheading={};
  const source='(async()=>{'+conditioning+'})()';
  await runInNewContext(source,{
    SPARTAN_CLOCK, mountSpartanClock:()=>{},
    URLSearchParams, window:{location:{search:'?spartan=preview&discipline='+discipline+'&id=other',replace:p=>redirects.push(p)}},
    document:{
      getElementById:key=>key==='lane-root'?lane:key==='backBtn'?back:null,
      querySelector:selector=>({'.athlete-lane-page .hero h1':heading,'.athlete-lane-page .hero .sub':subheading})[selector]??null,
    },
    ensureSignedIn:async()=>{}, resolveSignedInSelfAthlete:async()=>({athleteId:id,athlete}),
    athleteArsenalPage:()=>'/athletes/arsenal/arsenal.html',
    canPreviewFirstSpartan,isUnstartedSpartan,loadFirstSpartanWorkout:async()=>({title:'Lesson <One>',rounds:4,interval:{workSec:45,restSec:15},sequence:['Push-ups'],original:{objective:'Slow down.'}}),
    spartanAction:async(action,{athleteId})=>{reads.push([action,athleteId]);return state;},
    setDoc:()=>{throw Error('Preview must not write');},
  });
  return {reads,redirects,lane,back,heading,subheading};
}

test('Session 1 preview only reads the signed-in record and never renders a submission form', async()=>{
  const {lane,reads,back,heading,subheading}=await preview();
  assert.deepEqual(reads,[['load','F4_FIXTURE']]);
  assert.equal(heading.textContent,'Spartan 1');
  assert.equal(subheading.textContent,'Session 1 · Lesson <One>');
  assert.match(lane.innerHTML,/Lesson &lt;One&gt;/);
  assert.match(lane.innerHTML,/Spartan 1 · Session 1 · 0% complete/);
  assert.match(lane.innerHTML,/Workout preview · No submission/);
  assert.doesNotMatch(lane.innerHTML, /<(?:form|textarea|input|select)\b|conditioning-submit|spartan-best-set/i);
  const controls = [...lane.innerHTML.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/gi)].map(([button])=>button.trim());
  assert.deepEqual(controls,[
    '<button type="button" class="lesson-action" data-clock-start>Start Workout</button>',
    '<button type="button" class="lesson-action" data-clock-reset hidden disabled>Stop</button>',
    '<button type="button" class="lesson-action" data-clock-settings aria-expanded="false" aria-controls="spartan-clock-options">⚙ Settings</button>',
    '<button type="button" class="lesson-action" data-clock-sound aria-pressed="true">Audio cues on</button>',
    '<button type="button" class="lesson-action" data-clock-exit hidden>Back to lesson</button>',
  ]);
  assert.equal((lane.innerHTML.match(/<button\b/gi) || []).length,controls.length);
  assert.match(back.href,/arsenal/);
  assert.deepEqual((await preview({id:null,athlete:null})).reads,[]);
  assert.deepEqual((await preview({id:'F8_FIXTURE'})).reads,[]);
  assert.deepEqual((await preview({discipline:'boxing'})).reads,[]);
  assert.deepEqual((await preview({discipline:'mma'})).reads,[]);
  assert.deepEqual((await preview({athlete:{...older,rosterStatus:'suspended'}})).reads,[]);
});

test('Session 1 preview never guesses later work and yields to a real assignment', async()=>{
  assert.equal((await preview({state:{...unstarted,nextSessionN:2}})).lane.innerHTML,undefined);
  assert.deepEqual((await preview({state:assignedSpartan})).redirects,['/athletes/lanes/f4-conditioning/?spartan=assigned']);
});

test('the shared assigned loader opens the revision without replacing the delivery cursor', async () => {
  const client = readFileSync(new URL('../../public/assets/js/spartan-session-client.js', import.meta.url), 'utf8')
    .replace(/^import .*;\n/gm, '')
    .replace(/^export /gm, '');
  const load = new Function('functions', 'httpsCallable', 'resolveSpartanCurriculum', 'normalizeSpartanSession', 'fetch',
    client + '\nreturn loadAssignedSpartanWorkout;');
  for (const track of ['f8', 'f4']) {
    const revisionSession = { track, sessionN: 40, level: 1, status: 'needs_revision', revision: 1 };
    const delivery = { state: 'scheduled', sessionN: 41 };
    const state = { nextSessionN: 41, level: 2, session: null, revisionSession, delivery };
    const open = load({}, () => async (request) => {
      assert.deepEqual(request, { action: 'delivery', athleteId: 'fixture', open: true });
      return { data: state };
    }, ({ level }) => {
      assert.equal(level, 1);
      return { available: true, sourcePath: '/fixture' };
    }, row => row, async () => ({ ok: true, json: async () => ({ sessions: [{ n: 40 }] }) }));
    const result = await open('fixture', track);
    assert.equal(result.workout.n, 40);
    assert.equal(result.state.session, revisionSession);
    assert.equal(result.state.nextSessionN, 41);
    assert.equal(result.state.delivery, delivery);
    assert.equal(state.session, null);
  }
  const result = await fullStrength('wrestling', false, {
    ...unstarted, nextSessionN: 2, delivery: { state: 'paused' },
    revisionSession: { track: 'f4', sessionN: 1, level: 1, status: 'needs_revision' },
  });
  assert.equal(result.href, '/athletes/lanes/f4-conditioning/?spartan=assigned');
  assert.equal(result.action, 'Revise Session 1 ›');
});
