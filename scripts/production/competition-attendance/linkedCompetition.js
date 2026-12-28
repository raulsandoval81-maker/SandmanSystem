import { functions, httpsCallable } from "/assets/js/firebase-init.js";
import { requireCoach } from "/assets/js/coach-guard.js";
import { competitionToolAcademy } from "/assets/js/competition-staff-scope.js";
import { postAuthoritativeXp } from "/assets/js/authoritative-xp-client.js";

const params=new URLSearchParams(location.search);
const linked=params.get("competitionLinked")==="1";
const eventId=params.get("eventId");
const page=document.body.dataset.coachArea==="competition" ? document.body.dataset.coachContext||"arena" : "tracking";
const list=httpsCallable(functions,"listCompetitionEvents"),save=httpsCallable(functions,"upsertCompetitionEvent");
const panel=document.getElementById("linkedCompetition");
function add(parent,tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;parent.append(e);return e;}
function href(path,more={}){const p=new URLSearchParams({competitionLinked:"1",eventId,...more});return path+"?"+p;}
function link(parent,label,path,more){const a=add(parent,"a",label);a.href=href(path,more);a.style.cssText="display:inline-block;margin:8px 14px 8px 0;text-decoration:underline";return a;}
function describe(r){return {unverified:"Not verified",competed:"Competed","wrestled-win":"Wrestled and won","did-not-compete":"Attended, did not compete",ready:"Ready / no match",forfeit:"Forfeit"}[r?.state]||"Not verified";}
function blank(){return {state:"unverified",podium:false,champion:false,secondDivision:false,division:"",mat:"",note:""};}
function rowField(parent,label,type,initial,max){
  const wrap=add(parent,"label",label+" ");wrap.style.cssText="display:block;margin:8px 0";
  const el=add(wrap,"input");el.type=type;
  if(type==="checkbox")el.checked=Boolean(initial);else{el.value=initial||"";el.maxLength=max;el.style.maxWidth="100%";}
  return el;
}
function setupPanel(){
  panel.hidden=false;panel.style.cssText="padding:16px;margin:12px 0 20px;border:1px solid currentColor;border-radius:12px;max-width:100%;overflow-wrap:anywhere";
  if(page==="event-log"&&linked){
    // Retain the old standalone log, but don't create a second record when the
    // canonical linked event is selected. No starter names or client direct save.
    for(const child of panel.parentElement.children)if(child!==panel&&(child.tagName==="SECTION"||child.classList.contains("footer-actions")))child.hidden=true;
  }
  if(page==="arena"&&linked)document.querySelector(".arena-xp-launcher .grid")?.setAttribute("hidden","");
}
async function academy(){
  await requireCoach();
  return competitionToolAcademy(list);
}
async function context(locationId){
  if(!eventId||!/^[a-z0-9][a-z0-9-]{2,159}$/.test(eventId))throw Error("Select a canonical event in Competition Schedule.");
  const {data}=await list({scopeAction:"competition-attendance",locationId,eventId});
  if(!data?.ok||data.eventId!==eventId||!Array.isArray(data.roster)||!Array.isArray(data.rows))throw Error("Event roster not verified.");
  return data;
}
function roster(c){const names=new Map(c.roster.map(a=>[a.athleteId,a]));return c.rows.filter(r=>r.attendance==="present"&&names.has(r.athleteId)).map(r=>({...r,athlete:names.get(r.athleteId)}));}
function heading(c){add(panel,"h2",c.expectedEvent.name);add(panel,"p",c.expectedEvent.startDate+" · "+c.expectedEvent.disciplineId);if(c.restrictedCount)add(panel,"p",c.restrictedCount+" previously recorded athletes are no longer in this authorized roster.");}
function clipboard(c){
  heading(c);add(panel,"h3","Confirmed attendance");
  const rows=roster(c);add(panel,"p",rows.length+" confirmed present. Not an XP award.");
  const ul=add(panel,"ul");for(const r of rows)add(ul,"li",r.athlete.displayName+(r.athlete.visitor?" · Approved visitor":""));
  link(panel,"Review attendance","/coaches/competition-schedule/");link(panel,"Next · Event Log","/coaches/tools/coaches-event-log.html");
}
function log(c,locationId){
  heading(c);add(panel,"h3","Verified event results");
  add(panel,"p","Only checked-in athletes can receive a result. Attendance alone is not competition credit. Corrections to previously awarded XP go through Management.");
  const rows=roster(c), form=add(panel,"form");const inputs=[];
  for(const r of rows){
    const field=add(form,"fieldset");field.style.cssText="margin:10px 0;padding:12px;min-width:0";
    add(field,"legend",r.athlete.displayName+(r.athlete.visitor?" · Approved visitor":""));
    const old=r.result||blank();
    const label=add(field,"label","Result ");label.style.display="block";
    const state=add(label,"select");
    for(const value of ["unverified","did-not-compete","competed","wrestled-win",...(c.expectedEvent.format==="dual-meet"?["ready","forfeit"]:[])])state.append(new Option(describe({state:value}),value));
    state.value=old.state;
    const podium=rowField(field,"Placed / podium","checkbox",old.podium);
    const champion=rowField(field,"Champion","checkbox",old.champion);
    const secondDivision=rowField(field,"Second division completed","checkbox",old.secondDivision);
    champion.onchange=()=>{if(champion.checked)podium.checked=true;};
    const division=rowField(field,"Division / weight","text",old.division,80),mat=rowField(field,"Mat","text",old.mat,40),note=rowField(field,"Match results / observations","text",old.note,500);
    if(c.readOnly)for(const input of field.querySelectorAll("input,select"))input.disabled=true;
    inputs.push({id:r.athleteId,old,state,podium,champion,secondDivision,division,mat,note});
  }
  const status=add(form,"p",rows.length?"": "No confirmed attendance. Return to the schedule.");status.setAttribute("role","status");
  const btn=add(form,"button","Save verified results");btn.type="submit";btn.disabled=!rows.length||c.readOnly||!c.canCheckIn;
  form.onsubmit=async e=>{
    e.preventDefault();if(btn.disabled)return;
    const changed=inputs.map(i=>({athleteId:i.id,result:{state:i.state.value,podium:i.podium.checked,champion:i.champion.checked,secondDivision:i.secondDivision.checked,division:i.division.value.trim(),mat:i.mat.value.trim(),note:i.note.value.trim()}})).filter((r,n)=>JSON.stringify(r.result)!==JSON.stringify(inputs[n].old));
    if(!changed.length){status.textContent="No changes to save.";return;}
    btn.disabled=true;status.textContent="Saving only verified event results…";
    try{
      const {data}=await save({eventId,locationId,competitionResults:{expectedRevision:c.revision,expectedEvent:c.expectedEvent,rows:changed}});
      if(!data?.ok||data.eventId!==eventId||data.revision!==c.revision+1)throw Error("Result save not verified.");
      c.revision=data.revision;
      for(const i of inputs){const row=changed.find(r=>r.athleteId===i.id);if(row)i.old=row.result;}
      status.textContent="Results saved. No XP awarded.";
    }catch(error){status.textContent=String(error?.message||error);}
    finally{btn.disabled=false;}
  };
  link(panel,"Back · Clipboard","/coaches/execution/arena-flow/");link(panel,"Next · Arena XP","/coaches/arena-xp/");
}
function awards(c){
  heading(c);add(panel,"h3","Verified participants · Arena XP");
  add(panel,"p","Choose each award. The existing XP service checks eligibility, amounts, caps, and duplicates. Results alone do not award XP.");
  const rows=roster(c).filter(r=>r.result&&!["unverified","did-not-compete"].includes(r.result.state));
  if(!rows.length)add(panel,"p","No verified competition results yet. Complete Event Log first.");
  for(const r of rows){
    const box=add(panel,"section");box.style.cssText="padding:12px 0;border-top:1px solid currentColor";
    add(box,"h3",r.athlete.displayName);add(box,"p",describe(r.result));
    const competed=["competed","wrestled-win"].includes(r.result.state), format=c.expectedEvent.format, options=[];
    // These amounts and kinds match the existing authoritative engine; no new amounts.
    if(format==="dual-meet"){
      if(["ready","forfeit","competed","wrestled-win"].includes(r.result.state))options.push(["Participation · 5 XP","ARENA/DUAL_READY",5,"duel-arena",r.result.state==="forfeit"?"forfeit":"ready"]);
      if(r.result.state==="wrestled-win")options.push(["Wrestled win · 5 XP","ARENA/DUAL_WRESTLED_WIN",5,"duel-arena","wrestled-win"]);
    }else if(format==="league-round-robin"){
      if(competed)options.push(["League wrestled · 10 XP","ARENA/LEAGUE_WRESTLED",10,"duel-arena","wrestled"]);
    }else if(competed){
      options.push(["Weekend Battle · 15 XP","ARENA/WEEKEND_BATTLE",15,"weekend-arena"]);
      if(r.result.podium)options.push(["Podium · 5 XP","ARENA/PODIUM",5,"weekend-arena"]);
      if(r.result.secondDivision)options.push(["Second division · 5 XP","ARENA/SECOND_DIVISION",5,"weekend-arena"]);
    }
    const feedback=add(box,"p","");feedback.setAttribute("role","status");
    for(const [label,kind,amount,source,outcome] of options){
      const btn=add(box,"button",label);btn.type="button";btn.style.margin="4px 6px 4px 0";
      btn.onclick=async()=>{
        if(btn.disabled||!confirm("Award "+label+" to "+r.athlete.displayName+"?"))return;
        btn.disabled=true;feedback.textContent="Checking authoritative award…";
        try{
          const receipt=await postAuthoritativeXp({uid:r.athleteId,kind,amount,meta:{competitionLinked:true,eventId,tournamentId:eventId,discipline:c.expectedEvent.disciplineId,source,...(outcome?{outcome}:{})}});
          feedback.textContent=receipt.idempotent||receipt.duplicate?"Already awarded; no duplicate XP.":"Award recorded: "+Number(receipt.delta??0)+" XP.";
        }catch(e){feedback.textContent=String(e?.message||e);btn.disabled=false;}
      };
    }
    // Existing individual profile access is never widened to visiting athletes.
    if(!r.athlete.visitor)link(box,"Athlete Tracking","/coaches/athletes/athlete.html",{athleteId:r.athleteId});
    else add(box,"p","Visiting athlete: the event result remains here; the home coach owns the full athlete profile.");
  }
  link(panel,"Back · Event Log","/coaches/tools/coaches-event-log.html");
  // Existing specialized options remain reachable, with the canonical identity.
  if(["dual-meet","league-round-robin"].includes(c.expectedEvent.format)){
    link(panel,"Existing duel / league award tools","/coaches/arena-xp/duel-arena.html",{format:c.expectedEvent.format});
  } else {
    add(panel,"p","For an official or declared championship, use its existing prestige tool instead of ordinary Battle scoring.");
    link(panel,"Existing Weekend Arena · additional award tools","/coaches/arena-xp/weekend-arena.html");
    link(panel,"Official championship awards","/coaches/arena-xp/championship-arena.html");
    link(panel,"Declared championship awards","/coaches/arena-xp/declared-championship.html");
  }
}
async function tracking(locationId){
  const id=params.get("athleteId")||params.get("uid");
  if(!id)return;
  const {data}=await list({scopeAction:"competition-history",locationId,athleteId:id});
  if(!data?.ok||data.athleteId!==id||!Array.isArray(data.history))throw Error("Competition results unavailable.");
  add(panel,"h2","Verified competition history");
  if(!data.history.length)add(panel,"p","No verified event results in this academy.");
  for(const h of data.history){
    const row=add(panel,"article");add(row,"h3",h.name);add(row,"p",h.startDate+" · "+h.discipline+" · "+describe(h.result)+(h.result.podium?" · Placed":"")+(h.result.champion?" · Champion":""));
    if(h.result.division)add(row,"p","Division: "+h.result.division);if(h.result.note)add(row,"p",h.result.note);
  }
}
async function run(){
  if(!panel||(!linked&&page!=="tracking"))return;
  setupPanel();add(panel,"p","Verifying competition access…");
  try{
    const locationId=await academy();panel.replaceChildren();
    if(page==="tracking"){await tracking(locationId);return;}
    const c=await context(locationId);
    if(page==="clipboard"){window.competitionFlowAuthorized=true;clipboard(c);}else if(page==="event-log")log(c,locationId);else awards(c);
  }catch(e){panel.replaceChildren();add(panel,"p",String(e?.message||e));const a=add(panel,"a","Open Competition Schedule");a.href="/coaches/competition-schedule/";}
}
run();
