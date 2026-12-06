// Review model only. Not imported by the app or any Firebase function.
export const releaseCalendar = Object.freeze({
  youth: Object.freeze({spartan: Object.freeze(['Mon','Thu']), honor: Object.freeze(['Tue','Fri'])}),
  older: Object.freeze({spartan: Object.freeze(['Mon','Wed','Fri']), honor: Object.freeze(['Tue','Thu','Sat'])})
});
const hourMs=3600000;
// Preserve the current 8:00 a.m. Pacific drop time in the proposal.
const clock=new Intl.DateTimeFormat('en-US',{
  timeZone:'America/Los_Angeles',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
});
function validDate(date){return date instanceof Date&&Number.isFinite(date.getTime());}
export function nextDrop({cohort,lane,after}){
  const days=Object.hasOwn(releaseCalendar,cohort)&&Object.hasOwn(releaseCalendar[cohort],lane)
    ? releaseCalendar[cohort][lane] : null;
  if(!days||!validDate(after))throw new RangeError('Verified cohort, lane and timestamp are required.');
  const start=(Math.floor(after.getTime()/hourMs)+1)*hourMs;
  for(let i=0;i<=8*24;i++){
    const candidate=new Date(start+i*hourMs);
    const parts=Object.fromEntries(clock.formatToParts(candidate).map(x=>[x.type,x.value]));
    if(days.includes(parts.weekday)&&parts.hour==='08'&&parts.minute==='00')return candidate;
  }
  throw new Error('Next scheduled drop not found.');
}
// Feed the existing, authoritative next-session number into this overlay. It
// never chooses a session, grants XP, opens an ineligible lane, or sends a write.
export function releaseStatus({
  cohort,lane,sessionN,sessionCount,now,previousVerifiedAt,openedBefore=false,eligible,assigned,
}){
  if(!Number.isInteger(sessionN)||sessionN<1||!Number.isInteger(sessionCount)||sessionCount<1||!validDate(now))
    throw new RangeError('Valid session context is required.');
  if(!Object.hasOwn(releaseCalendar,cohort)||!Object.hasOwn(releaseCalendar[cohort],lane))
    return {state:'unknown-policy',releaseAt:null,sessionN};
  const result=(state,releaseAt=null)=>({state,releaseAt,sessionN});
  if(eligible!==true)return result('eligibility-required');
  if(sessionN>sessionCount)return result('complete');
  if(lane==='spartan'&&assigned!==true)return result('assignment-required');
  if(sessionN===1||openedBefore===true)return result('open');
  if(!validDate(previousVerifiedAt))return result('verification-time-missing');
  const due=nextDrop({cohort,lane,after:previousVerifiedAt});
  return result(now>=due?'open':'waiting',due);
}
