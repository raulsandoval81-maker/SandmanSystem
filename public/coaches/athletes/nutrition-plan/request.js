import {auth,functions,httpsCallable} from "/assets/js/firebase-init.js";
import {onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";
const form=document.querySelector("#teen-plan-coach");
const button=form.querySelector("button"), status=form.querySelector('[role="status"]');
let revision=0;
onAuthStateChanged(auth,user=>{
  revision++;
  form.reset();
  button.disabled=!user || user.isAnonymous;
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
    if(current()){
      status.textContent="Request sent in Athlete OS and My Athlete.";
      form.reset();
    }
  } catch(error) {
    if(current()) status.textContent=error?.code==="functions/failed-precondition" ?
      "No request sent. Check that this is a 14–17 athlete with an active parent link and no pending request." :
      "No request confirmed. Check your roster access and try again.";
  } finally { if(current()) button.disabled=false; }
});
