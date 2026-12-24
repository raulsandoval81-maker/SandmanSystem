import { attentionLabel } from "./member-attention-policy.js";
const states = new Map();
let installed = false;
function currentLanguage(){return document.documentElement.lang==="es" || document.body?.classList.contains("lang-es") || document.documentElement.dataset.athleteLanguage==="es" ? "es":"en";}
function style(){
  if(installed)return;
  installed=true;
  const sheet=document.createElement("style");
  sheet.textContent=".member-attention-badge{display:inline-flex;align-items:center;justify-content:center;margin-left:auto;min-width:1.7em;padding:.28em .55em;background:#d1ae3f;color:#111;border-radius:999px;font-size:.72rem;font-weight:900;line-height:1.15;white-space:nowrap}.member-attention-badge[hidden]{display:none!important}.family-priority-card>.member-attention-badge,.athlete-journey-card>.member-attention-badge{align-self:flex-start;margin:.15rem 0 0}.parent-nav-group a,.athlete-nav [data-athlete-links] a{gap:8px}";
  document.head.append(sheet);
  window.addEventListener("parent:language-change",refreshAttention);
}
export function publishAttention(key, count){
  states.set(key,Number.isSafeInteger(count)&&count>0?count:0);
  refreshAttention();
}
export function refreshAttention(){
  style();
  for(const el of document.querySelectorAll("[data-member-alert]")){
    const key=el.dataset.memberAlert;
    const count=key==='drawer'?(states.get('messages')||0)+(states.get('resources')||0):states.get(key)||0;
    let badge=el.querySelector(":scope > .member-attention-badge");
    if(!badge){badge=document.createElement("span");badge.className="member-attention-badge";el.append(badge);}
    const label=attentionLabel(key,count,currentLanguage());
    badge.hidden=!label;
    badge.textContent=el.matches("a.family-priority-card,a.athlete-journey-card")?label:String(count);
    badge.setAttribute("aria-label",label);
    badge.title=label;
  }
}
