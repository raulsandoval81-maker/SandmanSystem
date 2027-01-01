import {requireCoach,coachLoginUrl,isCoachAuthenticationError} from "/assets/js/coach-guard.js";
import {SESSION_ROOMS,programsForLocation} from "/coaches/execution/session-builder/session-entry-policy.js";
import {assignedCurriculum,curriculumLocations,chooseCurriculumLocation} from "/assets/js/curriculum-catalog.js";

const key="sandman_curriculum_location_v1";
const selector=document.getElementById("curriculumLocation"),status=document.getElementById("curriculumScopeLabel");
const locationNodes=[...document.querySelectorAll("[data-catalog-journey],[data-catalog-program]")];
const format=value=>value==="santa-ynez-valley"?"Santa Ynez Valley":value.split("-").map(x=>x.charAt(0).toUpperCase()+x.slice(1)).join(" ");
function hideAll(){for(const el of locationNodes)el.hidden=true;}
function render(location){
 hideAll();
 if(!location){status.textContent="Choose an assigned location to view its curriculum.";return;}
 const available=assignedCurriculum(programsForLocation(location));
 const ids=new Set(available.map(x=>x.programId)),journeys=new Set(available.map(x=>x.journey));
 for(const el of locationNodes){
  if(el.dataset.catalogProgram)el.hidden=!ids.has(el.dataset.catalogProgram);
  else if(el.dataset.catalogJourney)el.hidden=!journeys.has(el.dataset.catalogJourney);
 }
 const visiblePrograms=locationNodes.filter(el=>el.dataset.catalogProgram&&!el.hidden&& !el.closest("[data-catalog-journey][hidden]"));
 const visibleJourney=locationNodes.some(el=>el.dataset.catalogJourney&&!el.hidden);
 status.textContent=available.length&&(visiblePrograms.length||visibleJourney)?format(location)+" · Assigned curriculum":format(location)+" · No curriculum programs assigned for this view.";
}
async function init(){
 hideAll();
 try{
  const context=await requireCoach();
  const allowed=curriculumLocations(context.scope.locationIds,SESSION_ROOMS.map(r=>r.locationId),context.isSystemAdmin);
  if(!allowed.length){status.textContent="No assigned curriculum location.";return;}
  let remembered="";
  try{remembered=sessionStorage.getItem(key)||localStorage.getItem("sandman_location_id")||"";}catch{}
  let current=chooseCurriculumLocation(allowed,remembered);
  if(allowed.length>1){
   selector.replaceChildren();
   const prompt=new Option("Choose a location","");selector.add(prompt);
   for(const loc of allowed)selector.add(new Option(format(loc),loc));
   selector.hidden=false;selector.disabled=false;selector.value=current;
   selector.addEventListener("change",()=>{
    current=chooseCurriculumLocation(allowed,selector.value);
    try{if(current)sessionStorage.setItem(key,current);else sessionStorage.removeItem(key);}catch{}
    render(current);
   });
  }
  render(current);
 }catch(error){
  hideAll();
  status.textContent="Coach access could not be verified.";
  if(isCoachAuthenticationError(error))window.location.replace(coachLoginUrl());
 }
}
init();
