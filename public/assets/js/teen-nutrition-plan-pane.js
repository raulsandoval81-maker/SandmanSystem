import { auth, functions, httpsCallable } from "/assets/js/firebase-init.js";
const requestPlan = httpsCallable(functions, "teenNutritionPlanCall");
const versions = new WeakMap();
const goals = {lean:"Lean",maintain:"Maintain",gain:"Gain"};
const create = (tag, text = "") => Object.assign(document.createElement(tag), {textContent:text});
export function hideTeenPlan(root) {
  if (!root) return;
  versions.set(root,(versions.get(root)||0)+1);
  root.hidden=true;
  root.replaceChildren();
}
export async function mountTeenPlan(root, athleteId, role) {
  if (!root) return;
  hideTeenPlan(root);
  if (!athleteId || !auth.currentUser?.uid || auth.currentUser.isAnonymous) return;
  const rev=versions.get(root), uid=auth.currentUser.uid;
  const current=()=>versions.get(root)===rev && auth.currentUser?.uid===uid;
  const invoke=(data)=>requestPlan({athleteId,role,...data});
  try {
    const {data}=await invoke({action:"load"});
    if(!current() || !data?.eligible || !data.plan) return;
    const p=data.plan;
    if (!Object.hasOwn(goals,p.goal)) return;
    const title=create("h2","Nutrition plan request");
    const details=create("p","Coach recommendation: "+goals[p.goal]+". This is for review only. It doesn’t set calorie or macro targets.");
    const label=p.status==="accepted"?"Both accepted. No nutrition targets have been set.":p.status==="declined"?"Request declined.":
      "Waiting for "+(p.athleteAccepted?"parent approval":p.guardianAccepted?"athlete approval":"athlete and parent approval")+".";
    const status=create("p",label);status.setAttribute("role","status");
    root.append(title,details,status);
    if(p.canRespond) {
      const box=create("div");
      for(const [reply,caption] of [["accept","Accept request"],["decline","Decline request"]]){
        const button=create("button",caption);button.type="button";
        button.addEventListener("click",async()=>{
          if(!current()) return;
          for(const b of box.querySelectorAll("button")) b.disabled=true;
          try {
            await invoke({action:"respond",requestId:p.requestId,reply});
            if(current()) await mountTeenPlan(root,athleteId,role);
          } catch {
            if(!current()) return;
            status.textContent="Couldn’t save that response. Reload to check if the request changed.";
          }
        });
        box.append(button);
      }
      root.append(box);
    }
    root.hidden=false;
  } catch { /* No private contents are retained on an authorization or load failure. */ }
}
