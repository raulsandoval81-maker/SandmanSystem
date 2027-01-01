import {requireAdmin} from "/assets/js/admin-guard.js";
import {CURRICULUM_JOURNEYS as journeys,CURRICULUM_DISCIPLINES as disciplines,RANKS,rankSource,safeCardPath} from "/assets/js/curriculum-catalog.js";

const root=document.getElementById("catalogRoot"),status=document.getElementById("catalogStatus"),trail=document.getElementById("catalogTrail");
let generation=0;
const el=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
function button(text,action,className="catalog-action"){
 const node=el("button",text,className);node.type="button";node.addEventListener("click",action);return node;
}
function reset(items,message=""){
 const n=++generation;root.replaceChildren();trail.replaceChildren();status.textContent=message;
 for(const [label,action] of items)trail.append(button(label,action,"catalog-back"));
 return n;
}
function card(title,copy,action,label="Open ranks"){
 const box=el("article",undefined,"catalog-card");box.append(el("h2",title),el("p",copy),button(label,action));return box;
}
function grid(){const g=el("div",undefined,"catalog-grid");root.append(g);return g;}
const homeLink=["All journeys",showJourneys];
async function readPath(path){
 // Paths are provided only by the verified static catalog or its validated, same-discipline sources.
 const res=await fetch(path,{credentials:"same-origin"});
 if(!res.ok)throw new Error("Source unavailable");
 return res;
}
function errorMessage(n){if(n===generation){status.textContent="Curriculum source unavailable. Use the navigation above to return.";}}
function showJourneys(){
 reset([]);
 const g=grid();
 for(const j of journeys)g.append(card(j.label,j.age+" teaching cards. Choose a discipline.",()=>showDisciplines(j),"Open disciplines"));
}
function showDisciplines(j){
 reset([homeLink]);
 const g=grid();
 for(const d of disciplines.filter(row=>row.journey===j.key))g.append(card(d.label,"Five-rank Coach Card curriculum.",()=>showRanks(j,d)));
 if(j.key==="Q2M"){
  const note=el("article",undefined,"catalog-card catalog-unavailable");
  note.append(el("h2","No-Gi Submission Grappling"),el("p","Full Coach Card library not yet verified. No link is available."));
  g.append(note);
 }
}
const disciplineTrail=j=>[homeLink,[j.label,()=>showDisciplines(j)]];
async function showRanks(j,d){
 const n=reset(disciplineTrail(j),"Loading current ranks…");
 try{
  let groups;
  if(d.manifest){
   const m=await (await readPath(d.manifest)).json();
   const names=[...RANKS[j.key],"Champion Extended Development"];
   const keys=["T0","T1","T2","T3","T4","CHAMPION_EXTENDED_DEVELOPMENT"];
   groups=keys.map((key,i)=>{
    const entries=m.placements.filter(e=>e.placement===key).map(e=>({title:e.skillTitle,href:safeCardPath(d,"/"+e.originalCardPath.replace(/^public\//,""))}));
    if(entries.length!==m.approvedCounts[key]||entries.some(e=>!e.href||typeof e.title!=="string"))throw new Error("Invalid curriculum manifest");
    return {name:names[i],entries,reference:i===5};
   });
  }else{
   groups=RANKS[j.key].map((name,i)=>({name,source:rankSource(d,i)}));
  }
  if(n!==generation)return;
  status.textContent=j.label+" · "+d.label;
  if(d.manifest){
   const preview=el("a","Preview curriculum","catalog-back");
   preview.href="/curriculum/youth-preview/?view=admin&discipline="+encodeURIComponent(d.discipline);
   root.append(preview);
  }
  for(const rank of groups){
   const tile=el("article",undefined,"catalog-card catalog-rank");
   tile.append(el("h2",rank.name+(rank.entries?" · "+rank.entries.length+" cards":"")),button(rank.reference?"Open reference":"Open cards",()=>showCards(j,d,rank)));
   root.append(tile);
  }
 }catch{errorMessage(n);}
}
const rankTrail=(j,d)=>[...disciplineTrail(j),[d.label,()=>showRanks(j,d)]];
async function showCards(j,d,rank){
 const n=reset(rankTrail(j,d),"Loading cards…");
 try{
  let entries=rank.entries;
  if(!entries){
   const doc=new DOMParser().parseFromString(await (await readPath(rank.source)).text(),"text/html");
   entries=[...doc.querySelectorAll("a.placement-card,a.clip-card")].map(a=>({title:a.querySelector("strong,.clip-title")?.textContent?.trim(),href:safeCardPath(d,a.getAttribute("href"))}));
   if(!entries.length||entries.some(e=>!e.href||!e.title))throw new Error("Invalid rank cards");
  }
  if(n!==generation)return;
  status.textContent=d.label+" · "+rank.name+" · "+entries.length+" cards";
  const g=grid();
  for(const entry of entries)g.append(card(entry.title,"Read-only teaching card.",()=>showCard(j,d,{...rank,entries},entry),"View card"));
 }catch{errorMessage(n);}
}
async function showCard(j,d,rank,entry){
 const n=reset([...rankTrail(j,d),[rank.name,()=>showCards(j,d,rank)]],"Loading teaching card…");
 try{
   const href=safeCardPath(d,entry.href);
   if(!href)throw new Error("Invalid card");
   const doc=new DOMParser().parseFromString(await (await readPath(href)).text(),"text/html");
   const source=doc.querySelector(".coach-card,.card-wrap,main")||doc.body;
   const content=el("article",undefined,"catalog-preview");
   content.append(el("h2",entry.title),el("p",j.age+" · "+d.label+" · "+rank.name));
   // Copy teaching text only. Never insert source HTML, external links, form controls, script or execution widgets.
   let count=0;
   for(const node of source.querySelectorAll("h2,h3,h4,p,li,dt,dd,blockquote")){
     if(node.closest("script,style,button,form,.card-actions,.assign-actions,[data-add-card],.card-toolbar"))continue;
     if(node===source.querySelector("h2"))continue;
     if(node.parentElement?.closest("li,p,blockquote,dt,dd,h2,h3,h4"))continue;
     const value=node.textContent.trim();
     if(!value||/^(Tier|Curriculum|Journey)\s*:/i.test(value))continue;
     content.append(el(node.tagName.toLowerCase()==="li"?"p":node.tagName.toLowerCase(),node.tagName.toLowerCase()==="li"?"• "+value:value));count++;
   }
   if(!count)throw new Error("No readable lesson");
   if(n!==generation)return;
   status.textContent="Read-only teaching card";root.append(content);
 }catch{errorMessage(n);}
}

try{await requireAdmin();document.getElementById("adminShell").hidden=false;showJourneys();}
catch{window.location.replace("/admin/auth/login.html?returnUrl="+encodeURIComponent(window.location.pathname));}
