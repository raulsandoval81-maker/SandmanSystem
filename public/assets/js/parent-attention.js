import {loadNotices} from "./notice-attention.js";
import { db, functions, httpsCallable, requireRealUser } from "/assets/js/firebase-init-para.js";
import { linkedRoster, cleanId, unreadConversations } from "./member-attention-policy.js";
import { parentScheduleCounts, parentResourceCounts } from "./parent-schedule-attention.js";
import { publishAttention } from "./member-attention-badges.js";
import { filterScheduleForAthlete, loadPublishedAthleteSchedule } from "./location-schedule.js";
import { nextScheduledSession, resolveLocationScheduleLiveState } from "./location-schedule-live-state.js";
const call = (name, data = {}) => httpsCallable(functions,name)(data);
export async function getParentRoster() {
  const user=await requireRealUser();if(!user)throw Error("Sign in required");
  const result=await call("getMyAthlete");
  const raw=Array.isArray(result.data?.athletes)?result.data.athletes:[result.data?.athlete];
  const byKey=new Map(raw.filter(a=>a?.id).map(a=>[cleanId(a.id),a.id]));
  const athletes=linkedRoster(result.data).map(a=>({...a,id:byKey.get(a.id)||a.id}));
  if(!athletes.length)throw Error("No linked athlete");
  return {user,athletes,defaultAthlete:athletes.find(x=>cleanId(x.id)===cleanId(result.data.athlete?.id||result.data.athlete?.uid))||athletes[0]};
}
export async function parentThreads(athletes){
 const {data}=await call("quickMessages",{action:"list",unreadOnly:true});
 return data.threads.filter(t=>t.role==="parent").map(t=>({verified:true,exists:true,parentHasUnread:t.unread}));
}
function copy(id, en, es){const box=document.getElementById(id);if(!box)return;const a=document.createElement("span"),b=document.createElement("span");a.className="en";b.className="es";a.textContent=en;b.textContent=es;const spanish=document.body.classList.contains("lang-es");a.style.display=spanish?"none":"";b.style.display=spanish?"":"none";box.replaceChildren(a,b);}
async function loadSchedule(athlete){
 const scope=await call("getAthleteScheduleScope",{athleteId:athlete.id});
 const schedule=await loadPublishedAthleteSchedule(db,athlete,scope.data?.assignments||[]);
 const visible=filterScheduleForAthlete(schedule,athlete);
 const now=new Date();const state=resolveLocationScheduleLiveState(visible.weekly,now,schedule.timezone);
 const next=state.row?{row:state.row,day:""}:nextScheduledSession(visible.weekly,now,schedule.timezone);

 const name=athlete.publicName||athlete.fullName||"Athlete";
 const row=next?.row;
 const value=row?[name,next.day,row.title,row.label||row.time||(row.start&&row.end?row.start+" – "+row.end:"")].filter(Boolean).join(" · "):name+" · "+"No upcoming practice";
 copy("parentScheduleStatus",value,row?value:name+" · No hay práctica próxima");
}
export async function refreshParentAttention(){
 const {athletes, defaultAthlete}=await getParentRoster();
 const params=new URLSearchParams(location.search);
 const bulletinId=cleanId(params.get("athleteUid")||params.get("id")||localStorage.getItem("currentAthleteId")||sessionStorage.getItem("currentAthleteId"));
 const bulletinAthlete=athletes.find(a=>cleanId(a.id)===bulletinId)||defaultAthlete;

 const tasks=[
  call("getParentInbox",{countOnly:true}).then(async r=>{publishAttention("updates",Number(r.data?.updatesUnreadCount ?? r.data?.unreadCount)||0); publishAttention("schedule",(Number(r.data?.scheduleUnreadCount)||0)+await parentScheduleCounts(athletes));}),
  parentThreads(athletes).then(items=>{const known=items.every(x=>x.verified);const count=known?unreadConversations(items):0;publishAttention("messages",count);copy("parentCommunicationStatus",known?"Message your athlete’s coach":"Open coach conversations",known?"Mensaje al entrenador":"Abrir conversaciones");}),
  loadNotices("parent",bulletinAthlete.id,{countOnly:true}),
  parentResourceCounts(athletes).then(count=>publishAttention("resources",count)),
  loadSchedule(defaultAthlete).catch(()=>copy("parentScheduleStatus","Schedule unavailable","Horario no disponible")),
 ];
 await Promise.allSettled(tasks);
}
