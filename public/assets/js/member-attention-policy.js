// Display-only attention cues; do not invent unread counts or unlock routes.
export const cleanId = value => String(value || "").trim().toUpperCase();
export function linkedRoster(data = {}) {
  if (data.ok !== true || data.linked !== true) return [];
  const list = Array.isArray(data.athletes) ? data.athletes : [data.athlete];
  const unique = new Map();
  for (const item of list) {
    const id = cleanId(item?.id || item?.athleteUid || item?.uid);
    if (id && !unique.has(id)) unique.set(id, {...item, id});
  }
  return [...unique.values()];
}
export function scheduledTest(athlete = {}, discipline = "", today = new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())) {
  const lane = athlete.disciplines?.[discipline];
  const testing = lane ? (lane.testing || {}) : (athlete.testing || {});
  const date = String(testing.scheduledDate || "");
  return testing.state === "READY" && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today ? 1 : 0;
}
export function unreadConversations(threads = []) {
  return threads.filter(item => item.verified && item.exists && item.parentHasUnread === true).length;
}
export function attentionLabel(kind, count, lang = "en") {
  if (!Number.isSafeInteger(count) || count <= 0) return "";
  const en = {arsenal:count===1?"session ready":"sessions ready",messages: count===1?"unread conversation":"unread conversations",updates:count===1?"unread update":"unread updates",progress:count===1?"scheduled test":"scheduled tests",schedule:count===1?"upcoming event":"upcoming events",bulletin:count===1?"important notice":"important notices"};
  const es = {arsenal:count===1?"sesión disponible":"sesiones disponibles",messages:count===1?"conversación sin leer":"conversaciones sin leer",updates:count===1?"actualización sin leer":"actualizaciones sin leer",progress:count===1?"evaluación programada":"evaluaciones programadas",schedule:count===1?"evento próximo":"eventos próximos",bulletin:count===1?"aviso importante":"avisos importantes"};
  return (lang==="es"?es:en)[kind] ? count+" "+(lang==="es"?es:en)[kind] : "";
}
function normSport(value){const v=String(value||"").trim().toLowerCase().replace(/_/g,"-");if(v.includes("kickbox"))return "kickboxing";if(v.includes("wrest"))return "wrestling";if(v.includes("submission")||v.includes("grappling"))return "submission-grappling";if(v.includes("mixed martial"))return "mma";if(v.includes("muay"))return "muay-thai";if(v.includes("box"))return "boxing";return v;}
export function teamNoticeVisible(x = {}, audience, discipline = "", athleteId = "", youth = false) {
  const norm = value=>String(value||"").trim().toLowerCase();
  if(x.teamId!=="law"||x.archived===true||x.deleted===true)return false;
  if(!["all",audience].includes(norm(x.audienceType||"all")))return false;
  const target=cleanId(x.athleteId||x.athleteUid);
  if((target && target!==cleanId(athleteId)) || (youth && target))return false;
  if(norm(x.kind)==="lane") return false;
  const scope=norm(x.scope||"all");
  return scope==="all" || (scope==="discipline" && !!discipline && normSport(x.discipline)===normSport(discipline));
}
export function pinnedNoticeCount(items = [], audience, discipline = "", athleteId = "", youth = false) {
 return items.filter(x=>x.pinned===true&&x.active!==false&&!((x.expiresAt?.toMillis?.() || Date.parse(x.expiresAt))<=Date.now())&&teamNoticeVisible(x,audience,discipline,athleteId,youth)).length;
}
