import { functions, httpsCallable } from "/assets/js/firebase-init-para.js";
import { publishAttention } from "./member-attention-badges.js";
import { notifyRead } from "./notice-attention.js";
const call=(name,data)=>httpsCallable(functions,name)(data);
async function sharedNotices(athletes,countOnly=false,archive=false,surface='schedule'){
  const notices=new Map();
  // One shared notice can apply to siblings. It earns one per-parent badge.
  for(const athlete of athletes){
    if(!athlete?.id)continue;
    let after=null;
    do{
      const {data}=await call("bulletin",{role:"parent",athleteId:athlete.id,surface,countOnly,archiveOnly:archive,after});
      if(countOnly){
        for(const id of data.unreadIds||[]) notices.set(id,true);
      }else for(const n of data.items||[]){
        if(Boolean(n.archived)!==archive)continue;
        if(notices.has(n.id)){
          const existing=notices.get(n.id);
          existing.message=[...new Set([...existing.message.split("\n"),...String(n.message||"").split("\n")])].join("\n");
          existing.unread ||= n.unread;
        }else notices.set(n.id,{...n,athleteId:athlete.id,source:surface});
      }
      after=data.next;
    }while(after);
  }
  return notices;
}
export async function parentScheduleCounts(athletes){
  return (await sharedNotices(athletes,true)).size;
}
async function inboxNotices(archive=false){
  const list=[];let after=null;
  do{
    const {data}=await call("getParentInbox",{surface:"schedule",archive,after});
    list.push(...(data.items||[]).map(n=>({...n,source:"inbox",unread:!n.read})));
    after=data.next;
  }while(after);
  return list;
}
export async function renderParentScheduleNotices(root,athletes){
  if(!root)return;
  try{
    const [shared,inbox]=await Promise.all([sharedNotices(athletes),inboxNotices()]);
    const items=[...shared.values(),...inbox].sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
    root.replaceChildren();
    let count=items.filter(n=>n.unread).length;
    publishAttention("schedule",count);
    root.hidden=!items.length;
    if(items.length){const h=document.createElement("h2");h.className="card__title";h.textContent="Schedule Changes";root.append(h);}
    for(const n of items){
      const row=document.createElement("details");row.className="item schedule-notice";
      const summary=document.createElement("summary");
      const flag=document.createElement("span");flag.textContent=n.unread?"● Unread · ":"";summary.append(flag,document.createTextNode(n.title||"Schedule update"));
      const body=document.createElement("p");body.style.whiteSpace="pre-line";body.textContent=[n.locationName||n.athleteName,n.message].filter(Boolean).join("\n");
      row.append(summary,body);root.append(row);
      let busy=false;
      row.addEventListener("toggle",async()=>{
        if(!row.open||!n.unread||busy)return;
        busy=true;
        try{
          if(n.source==="schedule")await call("bulletin",{role:"parent",athleteId:n.athleteId,surface:"schedule",readId:n.id});
          else await call("markParentInboxRead",{messageId:n.id});
          n.unread=false;flag.textContent="";publishAttention("schedule",--count);notifyRead();
        }catch{flag.textContent="Read not saved · Reopen to retry · ";}
        finally{busy=false;}
      });
    }
  }catch(error){console.error("[parent-schedule-notices]",error);root.hidden=false;root.textContent="Schedule notices temporarily unavailable.";}
}

export function bindParentScheduleArchive(details,athletes){
 if(!details)return;
 const list=details.querySelector("[data-schedule-archive-list]");
 details.addEventListener("toggle",async()=>{
  if(!details.open)return;
  list.textContent="Loading history…";
  try{
   const [shared,inbox]=await Promise.all([sharedNotices(athletes,false,true),inboxNotices(true)]);
   const items=[...shared.values(),...inbox].sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
   list.replaceChildren();
   for(const n of items){const row=document.createElement("details"),title=document.createElement("summary"),body=document.createElement("p");title.textContent=n.title||"Schedule update";body.style.whiteSpace="pre-line";body.textContent=n.message||"";row.append(title,body);list.append(row);}
   if(!items.length)list.textContent="No archived schedule notices.";
  }catch{list.textContent="Unable to load archived notices.";}
 });
}

export async function parentResourceCounts(athletes){
 return (await sharedNotices(athletes,true,false,"resources")).size;
}
export async function renderParentResourceNotices(root,athletes){
 if(!root)return;
 try{
  const items=[...(await sharedNotices(athletes,false,false,"resources")).values()].sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
  let unread=items.filter(x=>x.unread).length;publishAttention("resources",unread);
  root.replaceChildren();root.hidden=!items.length;
  if(items.length){const h=document.createElement("h2");h.textContent="New Family Resources";root.append(h);}
  for(const n of items){
   const row=document.createElement("details"),title=document.createElement("summary"),flag=document.createElement("span"),body=document.createElement("p"),link=document.createElement("a");
   row.className="handout-card handout-card--featured";flag.textContent=n.unread?"● NEW · ":"";title.append(flag,document.createTextNode(n.title||"Family resource"));
   body.textContent=n.message||"";row.append(title,body);
   if(/^\/parent\/system\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.html$/.test(n.resourceUrl||"")){link.href=n.resourceUrl;link.textContent="Open resource";row.append(link);}
   root.append(row);let busy=false;
   row.addEventListener("toggle",async()=>{if(!row.open||!n.unread||busy)return;busy=true;try{await call("bulletin",{role:"parent",surface:"resources",athleteId:n.athleteId,readId:n.id});n.unread=false;flag.textContent="";publishAttention("resources",--unread);notifyRead();}catch{flag.textContent="Read not saved · Reopen to retry · ";}finally{busy=false;}});
  }
 }catch{root.hidden=false;root.textContent="Resource notices temporarily unavailable.";}
}
