import {auth,functions,httpsCallable} from "/assets/js/firebase-init.js";
import {onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";
const form=document.querySelector("#teen-plan-coach");
const button=form.querySelector('button[type="submit"]'), check=form.querySelector("#check-teen-plan"), status=form.querySelector('[role="status"]');
let revision=0;
onAuthStateChanged(auth,user=>{
  revision++;
  form.reset();
  button.disabled=check.disabled=!user || user.isAnonymous;
  status.textContent=button.disabled?"Sign in with your Coach account.":"Only linked teens on your roster are eligible.";
});
const submit=httpsCallable(functions,"teenNutritionPlanCall");
form.addEventListener("submit",async event=>{
  event.preventDefault();
  if(button.disabled || !form.reportValidity()) return;
  const rev=revision, uid=auth.currentUser?.uid;
  if(!uid || auth.currentUser.isAnonymous) return;
  const data=new FormData(form);
  button.disabled=true;
  status.textContent="Sending request…";
  const current=()=>rev===revision && auth.currentUser?.uid===uid;
  try {
    await submit({action:"propose",role:"coach",athleteId:String(data.get("athleteId")).trim(),goal:data.get("goal")});
    if(current()) status.textContent="Request sent in Athlete OS and My Athlete. Waiting for teen and parent approval.";
  } catch(error) {
    if(current()) status.textContent=error?.code==="functions/failed-precondition" ?
      "No request sent. Check that this is a 14–17 athlete with an active parent link and no pending request." :
      "No request confirmed. Check your roster access and try again.";
  } finally { if(current()) button.disabled=false; }
});

check.addEventListener("click",async()=>{
  const id=String(new FormData(form).get("athleteId")).trim();
  if(check.disabled || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    status.textContent="Enter a valid Athlete ID to check a request.";
    return;
  }
  const rev=revision, uid=auth.currentUser?.uid;
  const current=()=>rev===revision && uid===auth.currentUser?.uid;
  check.disabled=button.disabled=true;
  status.textContent="Checking request…";
  try {
    const {data}=await submit({action:"load",role:"coach",athleteId:id});
    if(!current()) return;
    const p=data?.plan;
    status.textContent=!p?"No request available for that athlete.":p.status==="accepted"?
      "Teen and linked parent accepted. No targets have been set.":p.status==="declined"?
        "Request declined.":"Waiting for "+(p.athleteAccepted?"parent approval":p.guardianAccepted?"teen approval":"teen and parent approval")+".";
  } catch {
    if(current()) status.textContent="Couldn’t load the request. Check your roster access.";
  } finally { if(current()) check.disabled=button.disabled=false; }
});
