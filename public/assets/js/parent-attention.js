import { db, functions, httpsCallable, requireRealUser, doc, getDoc, collection, query, orderBy, limit, getDocs } from "/assets/js/firebase-init-para.js";
import { linkedRoster, cleanId, unreadConversations, scheduledTest, pinnedNoticeCount } from "./member-attention-policy.js";
import { publishAttention } from "./member-attention-badges.js";
import { filterScheduleForAthlete, loadPublishedAthleteSchedule } from "./location-schedule.js";
import { nextScheduledSession, resolveLocationScheduleLiveState } from "./location-schedule-live-state.js";
import { prepareMemberCompetitionEvents } from "./competition-events.js";
import { splitParentCompetitions } from "/parent/schedule/schedule-presentation.js";
const call = (name, data = {}) => httpsCallable(functions,name)(data);
export async function getParentRoster() {
  const user=await requireRealUser();if(!user)throw Error("Sign in required");
  const result=await call("getMyAthlete");const athletes=linkedRoster(result.data);
  if(!athletes.length)throw Error("No linked athlete");
  return {user,athletes,defaultAthlete:athletes.find(x=>x.id===cleanId(result.data.athlete?.id||result.data.athlete?.uid))||athletes[0]};
}
const disciplineOf=a=>a.activeDiscipline||a.primaryDiscipline||a.discipline||a.sport||"";
export async function parentThreads(athletes){
 return Promise.all(athletes.map(async athlete=>{
  try {const snap=await getDoc(doc(db,"paraThreads",athlete.id));const data=snap.exists()?snap.data():{};return {athlete,verified:true,exists:snap.exists(),parentHasUnread:data.parentHasUnread===true};}
  catch{return {athlete,verified:false,exists:false,parentHasUnread:false};}
 }));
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
 const bulletinAthlete=athletes.find(a=>a.id===bulletinId)||defaultAthlete;
 publishAttention("progress",athletes.reduce((n,a)=>n+scheduledTest(a,disciplineOf(a)),0));
 const tasks=[
  call("getParentInbox").then(r=>publishAttention("updates",Number(r.data?.unreadCount)||0)),
  parentThreads(athletes).then(items=>{const known=items.every(x=>x.verified);const count=known?unreadConversations(items):0;publishAttention("messages",count);copy("parentCommunicationStatus",known?"Message your athlete’s coach":"Open coach conversations",known?"Mensaje al entrenador":"Abrir conversaciones");}),
  getDocs(query(collection(db,"paraAnnouncements"),orderBy("createdAt","desc"),limit(80))).then(s=>{const n=pinnedNoticeCount(s.docs.map(x=>x.data()),"parents",disciplineOf(bulletinAthlete),bulletinAthlete.id);publishAttention("bulletin",n);copy("parentBulletinStatus",n?"Important team notices":"Coach notices and announcements",n?"Avisos importantes del equipo":"Avisos del entrenador");}),
  loadSchedule(defaultAthlete).catch(()=>copy("parentScheduleStatus","Schedule unavailable","Horario no disponible")),
  call("listMyCompetitionEvents",{athleteId:defaultAthlete.id}).then(r=>publishAttention("schedule",splitParentCompetitions(prepareMemberCompetitionEvents(r.data?.events||[]),defaultAthlete).matched.length))
 ];
 await Promise.allSettled(tasks);
}
