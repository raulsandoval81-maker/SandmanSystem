// End of the selected academy-local calendar day, including DST transitions.
export function academyNoticeExpiry(date,timeZone="America/Los_Angeles"){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error("Use YYYY-MM-DD.");
  const parsed=new Date(date+"T00:00:00Z");
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)throw Error("Choose a real calendar date.");
  const target=parsed.getTime()+86400000;
  const format=new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  let guess=target;
  for(let i=0;i<4;i++){
    const p=Object.fromEntries(format.formatToParts(new Date(guess)).map(({type,value})=>[type,value]));
    const local=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
    const delta=target-local;if(delta===0)return new Date(guess).toISOString();
    guess+=delta;
  }
  throw Error("Unable to resolve the academy-local expiration.");
}

export function announcementArchived(item={},now=Date.now()){
 if(item.archived===true||item.active===false)return true;
 const stamp=v=>v?.toMillis?.()??(v instanceof Date?v.getTime():typeof v==="string"?Date.parse(v):NaN);
 const expiry=stamp(item.expiresAt);if(Number.isFinite(expiry))return expiry<=now;
 if(item.pinned===true)return false;
 const created=stamp(item.createdAt);return Number.isFinite(created)&&created+14*86400000<=now;
}
