import { DocumentData, Timestamp } from "firebase-admin/firestore";
import { athleteHomeLocationId, athleteScheduleDisciplineIds, normalizeScheduleDisciplineId } from "../../schedules/crossTrainingPolicy";
import { millis } from "./notificationPolicy";

const text = (v: unknown) => typeof v === "string" ? v.trim().slice(0, 500) : "";
const fields = ["title","name","day","date","endDate","start","end","label","time","location","instructor","details","category","type","provider","audience","discipline","minAge","maxAge","ageMin","ageMax","status"] as const;
type Row = Record<string, string | number>;
function row(value: any): Row {
  const out: Row = {};
  for (const field of fields) {
    const v = value?.[field];
    if (typeof v === "number" && Number.isFinite(v)) out[field] = v;
    else if (typeof v === "string" && v.trim()) out[field] = text(v);
  }
  return out;
}
function rows(data: DocumentData | undefined, key: "weekly" | "events", id: string) {
  if (!data || data.status !== "published" || data.locationId !== id) return [];
  const list = data[key];
  return Array.isArray(list) ? list.map(row) : [];
}
function eventEnd(r: Row,zone: string): number|null {
  // Only use explicit ISO calendar dates, never infer dates from prose.
  const date=String(r.endDate||r.date||"");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
  const parsed=Date.parse(date+"T00:00:00Z");if(!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==date)return null;
  const target=parsed+86400000;
  try{
    const f=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
    let guess=target;
    for(let i=0;i<4;i++){const p=Object.fromEntries(f.formatToParts(new Date(guess)).map(x=>[x.type,x.value]));const local=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);const d=target-local;if(!d)return guess;guess+=d;}
  }catch {}
  return null;
}
function banner(data: DocumentData | undefined, id: string, now: number) {
  const b = data?.banner;
  const expiry=millis(b?.expiresAt);
  if(Number.isFinite(expiry)&&expiry<=now)return null;
  return data?.status === "published" && data.locationId === id && b?.active === true && text(b.text)
    ? {text:text(b.text), expiresAt:text(b.expiresAt)} : null;
}
export function schedulePublicationDelta(id: string, previous?: DocumentData, next?: DocumentData, now = Date.now()) {
  if (!next || next.status !== "published" || next.locationId !== id) return null;
  const changes: {section:string; action:string; row:Row}[] = [];
  for (const section of ["weekly","events"] as const) {
    const upcoming=(r:Row)=>{const end=eventEnd(r,String(next.timezone||"America/Los_Angeles"));return section==="weekly"||end===null||end>now;};
    const before = new Map(rows(previous,section,id).filter(upcoming).map(r=>[JSON.stringify(r),r]));
    const after = new Map(rows(next,section,id).filter(upcoming).map(r=>[JSON.stringify(r),r]));
    for (const [key,r] of before) if (!after.has(key)) changes.push({section,action:"removed",row:r});
    for (const [key,r] of after) if (!before.has(key)) changes.push({section,action:"added",row:r});
  }
  const oldBanner = banner(previous,id,now), newBanner = banner(next,id,now);
  const bannerChanged = JSON.stringify(oldBanner) !== JSON.stringify(newBanner);
  if (!changes.length && !bannerChanged) return null;
  // Published schedule changes are bounded; never generate a giant notice or fan out writes.
  if (changes.length > 200) throw new Error("Schedule change exceeds notice size limit");
  const ends=changes.filter(x=>x.section==="events").map(x=>eventEnd(x.row,String(next.timezone||"America/Los_Angeles")));
  const expiry=changes.length && ends.length===changes.length && ends.every(x=>x!==null) && !newBanner && !oldBanner ? new Date(Math.max(...(ends as number[]))).toISOString() : null;
  return {locationId:id,locationName:text(next.locationName)||id,changes,expiresAt:expiry,
    banner:bannerChanged && newBanner ? newBanner : null,
    bannerCleared:bannerChanged && !newBanner && !!oldBanner};
}
function age(a: DocumentData, now: number): number | null {
  const raw = a.age ?? a.athleteAge ?? a.currentAge;
  if (raw !== undefined && raw !== null && raw !== "" && Number.isFinite(Number(raw))) return Number(raw);
  const dob = new Date(a.dateOfBirth || a.dob || a.birthDate || "");
  if (!Number.isFinite(dob.getTime())) return null;
  const today=new Date(now);
  return today.getUTCFullYear()-dob.getUTCFullYear()-(today.getUTCMonth()<dob.getUTCMonth() || (today.getUTCMonth()===dob.getUTCMonth() && today.getUTCDate()<dob.getUTCDate())?1:0);
}
function relevant(r: Row, disciplines: Set<string>, a: DocumentData, now: number) {
  if(String(r.category||r.type||"").toLowerCase()==="fitness")return false;
  const n=age(a,now),name=String(r.title||"").toLowerCase();
  let min=Number(r.minAge??r.ageMin),max=Number(r.maxAge??r.ageMax);
  if(!Number.isFinite(min)) min = name.includes("youth")?7:name.includes("teen")?14:Number(String(r.details||"").match(/ages?\s+(\d+)\s*\+/i)?.[1]);
  if(!Number.isFinite(max)&&name.includes("youth"))max=13;
  if(n!==null && ((Number.isFinite(min)&&n<min)||(Number.isFinite(max)&&n>max)))return false;
  if(String(r.audience||"").toLowerCase()!=="discipline" || !r.discipline)return true;
  return disciplines.has(normalizeScheduleDisciplineId(r.discipline));
}
export function scheduleNoticeForAthlete(n: DocumentData, id: string, a: DocumentData, assignments: DocumentData[], now = Date.now()) {
  const home = athleteHomeLocationId(a);
  if(!home || !n.locationId)return null;
  let disciplines = new Set(athleteScheduleDisciplineIds(a));
  if(n.locationId!==home) {
    const active=assignments.filter(x=> x.status==="active" && x.approvedBy && x.athleteId===id && x.homeLocationId===home && x.hostLocationId===n.locationId && (!Number.isFinite(millis(x.activeFrom))||millis(x.activeFrom)<=now) && (!Number.isFinite(millis(x.activeTo))||millis(x.activeTo)>=now));
    if(!active.length)return null;
    disciplines=new Set(active.flatMap(x=>Array.isArray(x.disciplineIds)?x.disciplineIds.map(normalizeScheduleDisciplineId):[]));
    if(disciplines.has("muay-thai")||disciplines.has("kickboxing")){disciplines.add("muay-thai");disciplines.add("kickboxing");}
  }
  const changes=(Array.isArray(n.changes)?n.changes:[]).filter(x=>x?.row && relevant(x.row,disciplines,a,now));
  const b=n.banner;
  const end=millis(b?.expiresAt);
  const bannerText=b?.text && (!changes.length||!Number.isFinite(end)||end>now)?text(b.text):"";
  if(!changes.length&&!bannerText&&!n.bannerCleared)return null;
  const describe=(x:any)=>[x.action==="removed"?"Removed or rescheduled":"New or updated",x.row.title||x.row.name,x.row.day||x.row.date,x.row.label||x.row.time||[x.row.start,x.row.end].filter(Boolean).join("–"),x.row.location,x.row.details].filter(Boolean).join(" · ");
  return {title:"Schedule changed",message:[bannerText,n.bannerCleared?"Previous schedule notice cleared.":"",...changes.slice(0,20).map(describe),changes.length>20?"See the latest schedule for additional changes.":""].filter(Boolean).join("\n"),locationName:text(n.locationName),createdAt:n.createdAt,expiresAt:!changes.length&&!n.bannerCleared&&b?.expiresAt?b.expiresAt:n.expiresAt,archived:false,pinned:false};
}
