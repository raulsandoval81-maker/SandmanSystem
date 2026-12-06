import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../../public/athletes/arsenal/strength/strength.app.js',import.meta.url),'utf8')
  .replace(/^import .*;\n/gm,'')
  .replace('initStrengthMenu();','initStrengthMenu()');

async function render(athleteId, athlete, youthEligible=false) {
  const els = Object.fromEntries(['preseason','inseason','postseason','spartan-assigned','conditioning'].map(name=>{
    const e = {hidden:name==='spartan-assigned',classList:new Set(),attr:{},label:{}};
    e.classList.remove = e.classList.delete.bind(e.classList);
    e.setAttribute = (key,val)=>{e.attr[key]=val;};
    e.removeAttribute = key=>{delete e.attr[key]; if(key==='href') delete e.href;};
    e.querySelector = ()=>e.label;
    return [name,e];
  }));
  let reads = 0;
  const seasonNote={textContent:""};
  await runInNewContext(source,{
    console:{log(){},error(){}},
    resolveSignedInSelfAthlete: async()=>({athleteId,athlete}),
    resolveF8RemoteAccess: ()=>({strength:youthEligible}),
    document:{getElementById:id=>els[id.replace('strength-','')],querySelector:()=>seasonNote},
    fetch:async url=>{assert.equal(url,'/vault/system-status.json');reads++;return {ok:true,json:async()=>({strength:{seasonPhase:'postseason'}})};},
  });
  return {els,reads,seasonNote};
}

test('a verified older athlete with a former youth journey gets the F4 assigned workout',async()=>{
  const {els,seasonNote} = await render('F4_FIXTURE',{profileType:'teen',journey:'Road2Champion'});
  assert.equal(els['spartan-assigned'].href,'/athletes/lanes/f4-conditioning/?spartan=assigned');
  assert.equal(els['spartan-assigned'].hidden,false);
  assert.match(els.conditioning.href,/f4-conditioning/);
  assert.equal(els.preseason.attr['aria-disabled'],'true');
  assert.equal(els.inseason.attr['aria-disabled'],'true');
  assert.match(els.postseason.href,/postseason/);
  assert.match(seasonNote.textContent,/Current training phase: Postseason/);
});
test('a verified eligible youth athlete gets the F8 assigned workout',async()=>{
  const {els} = await render('F8_FIXTURE',{profileType:'youth',journey:'Road2Champion'},true);
  assert.equal(els['spartan-assigned'].href,'/athletes/lanes/f8-conditioning/?spartan=assigned');
  assert.equal(els.conditioning.attr['aria-disabled'],'true');
});
test('an ineligible youth athlete cannot open assigned or seasonal tiles',async()=>{
  const {els,reads} = await render('F8_FIXTURE',{profileType:'youth'},false);
  assert.equal(reads,0);
  assert.equal(els['spartan-assigned'].hidden,true);
  assert.equal(els.postseason.attr['aria-disabled'],'true');
});
test('no verified athlete means no assigned or seasonal links',async()=>{
  const {els,reads} = await render('',null);
  assert.equal(reads,0);
  assert.equal(els['spartan-assigned'].hidden,true);
  assert.equal(els.postseason.attr['aria-disabled'],'true');
});
test('an unknown training track does not receive a guessed assigned link',async()=>{
  const {els}=await render('OTHER_FIXTURE',{journey:'Road2Champion'});
  assert.equal(els['spartan-assigned'].hidden,true);
});

const retryModule = await import("data:text/javascript;base64,"+
  readFileSync(new URL("../../public/athletes/arsenal/arsenal-access-retry.js",import.meta.url)).toString("base64"));
const fullArsenal = readFileSync(new URL('../../public/athletes/arsenal/arsenal.app.js',import.meta.url),'utf8')
  .replace(/^import [\s\S]*?from "[^"]+";\n/gm,'')
  .replace('await loadUnlocks();','loadUnlocks()');

async function fullStrength(discipline, unlocked=false) {
  const id='F4_FIXTURE', attrs={};
  const description={};
  const classes=new Set();
  classes.remove=classes.delete.bind(classes);
  const card={id:'strength-card',classList:classes,
    removeAttribute:k=>delete attrs[k],setAttribute:(k,v)=>{attrs[k]=v;},querySelector:sel=>sel==='p'?description:null};
  await runInNewContext(fullArsenal,{
    console:{log(){},error(e){throw e;}},
    ...retryModule,
    resolveSignedInSelfAthlete:async()=>({athleteId:id,athlete:{
      profileType:'teen',primaryDiscipline:'wrestling',journey:'Path2Legend',
      disciplines:{wrestling:{stripeCount:2},boxing:{stripeCount:0}},unlocks:{strength:unlocked}
    }}),
    athleteArsenalPage:()=>'/athletes/arsenal/arsenal.html',
    canonicalAthleteHref:()=>{throw Error('Fixture should stay on Full Arsenal');},
    document:{getElementById:key=>key==='strength-card'?card:null},
    window:{location:{search:'?id='+id+'&discipline='+discipline}}, URLSearchParams,
    localStorage:{getItem:()=>null,setItem(){}},
  });
  return {...attrs, description:description.textContent};
}
test('Full Arsenal uses the selected discipline’s stripes or an existing shared Strength unlock',async()=>{
  assert.match((await fullStrength('wrestling')).href,/arsenal\/strength/);
  assert.equal((await fullStrength('boxing'))['aria-disabled'],'true');
  assert.match((await fullStrength('boxing')).description,/Earn Stripe 1 to unlock Strength/);
  assert.match((await fullStrength('boxing',true)).href,/arsenal\/strength/);
});
