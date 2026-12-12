import { auth } from "/assets/js/firebase-init.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";
import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { hideTeenPlan, mountTeenPlan } from "/assets/js/teen-nutrition-plan-pane.js";
const root=document.querySelector("#athlete-teen-nutrition-plan");
let rev=0;
onAuthStateChanged(auth,async user=>{
  const run=++rev;
  hideTeenPlan(root);
  if(!user || user.isAnonymous) return;
  try {
    const {athleteId}=await resolveSignedInSelfAthlete();
    if(run===rev && auth.currentUser?.uid===user.uid) await mountTeenPlan(root,athleteId,"athlete");
  } catch { /* Profile stays closed if it is not verified. */ }
});
