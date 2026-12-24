import { getParentRoster, parentThreads } from "/assets/js/parent-attention.js";
const status=document.getElementById("coachConversationStatus"), list=document.getElementById("coachConversationList");
const direct=x=>"/communications/parent/"+(x.exists?"thread.html":"compose.html")+"?id="+encodeURIComponent(x.athlete.id);
function pair(node,en,es){for(const [cls,value] of [["en",en],["es",es]]){const s=document.createElement("span");s.className=cls;s.textContent=value;s.style.display=(document.body.classList.contains("lang-es")===(cls==="es"))?"":"none";node.append(s);}}
async function start(){
 const {athletes}=await getParentRoster();
 const items=await parentThreads(athletes);
 if(items.length===1&&items[0].verified){location.replace(direct(items[0]));return;}
 status.replaceChildren();pair(status,"Choose your athlete’s conversation.","Elija la conversación del atleta.");
 for(const item of items){
  const link=document.createElement("a");link.className="communication-tile";link.href=direct(item);
  const title=document.createElement("strong");title.className="title";title.textContent=item.athlete.fullName||item.athlete.publicName||"Athlete";
  const desc=document.createElement("span");desc.className="sub";
  pair(desc,item.verified?(item.parentHasUnread?"Unread coach conversation":item.exists?"Continue conversation":"Start conversation"):"Open conversation",item.verified?(item.parentHasUnread?"Conversación sin leer":item.exists?"Continuar conversación":"Iniciar conversación"):"Abrir conversación");
  link.append(title,desc);list.append(link);
 }
}
start().catch(()=>{status.textContent="Sign in to view your linked athletes and conversations.";});
