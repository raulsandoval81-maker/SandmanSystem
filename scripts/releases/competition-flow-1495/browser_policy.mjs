const project="sandman-combat-staging",origin="https://sandman-combat-staging.web.app",functionsOrigin="https://us-central1-sandman-combat-staging.cloudfunctions.net";
const plain=o=>o&&typeof o==="object"&&!Array.isArray(o);
const only=(o,keys)=>plain(o)&&Object.keys(o).every(k=>keys.includes(k));
export function allowed(req,fixture){
  const u=new URL(req.url),m=req.method;
  if(u.origin===origin||u.origin==="https://www.gstatic.com")return ["GET","HEAD"].includes(m);
  if(u.origin==="https://identitytoolkit.googleapis.com")return m==="POST"&&["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
  if(u.origin==="https://securetoken.googleapis.com")return m==="POST"&&u.pathname==="/v1/token";
  if(u.origin==="https://firestore.googleapis.com"){
    if(u.pathname==="/google.firestore.v1.Firestore/Listen/channel")return ["GET","POST"].includes(m)&&u.searchParams.get("database")===`projects/${project}/databases/(default)`;
    return ["GET","HEAD"].includes(m)&&u.pathname.startsWith(`/v1/projects/${project}/databases/(default)/`);
  }
  if(u.origin!==functionsOrigin)return false;
  const n=u.pathname.slice(1);
  if(!["listCompetitionEvents","upsertCompetitionEvent","getAthleteSkillsSummary","getAthleteProfileFeed"].includes(n))return false; // no XP endpoint, no schedule publication
  if(m==="OPTIONS")return true;
  if(m!=="POST"||!only(req.body,["data"])||!plain(req.body.data))return false;
  const d=req.body.data,host=fixture.host,allowedIds=new Set([fixture.ids.local,fixture.ids.visitor,fixture.ids.absent,fixture.ids.noncompeted]);
  if(n==="listCompetitionEvents"){
    if(d.scopeAction==="status")return only(d,["scopeAction"]);
    if(d.scopeAction==="competition-history")return only(d,["scopeAction","locationId","athleteId"])&&d.locationId===host&&d.athleteId===fixture.ids.local;
    if(d.scopeAction==="competition-attendance")return only(d,["scopeAction","locationId","eventId"])&&d.locationId===host&&d.eventId===fixture.eventId;
    return only(d,["locationId","disciplineId"])&&(d.locationId===host||Object.keys(d).length===0);
  }
  if(n==="getAthleteSkillsSummary"||n==="getAthleteProfileFeed")return (d.athleteId===fixture.ids.local||d.uid===fixture.ids.local)&&Object.keys(d).length<=5;
  if(n==="upsertCompetitionEvent"){
    if(d.eventId!==fixture.eventId||d.locationId!==host)return false;
    const mode=Object.hasOwn(d,"competitionAttendance")?"competitionAttendance":"competitionResults";
    if(!only(d,["eventId","locationId",mode]))return false;
    const payload=d[mode];
    if(!only(payload,["expectedRevision","expectedEvent","rows"])||payload.expectedEvent?.eventId!==fixture.eventId||
      !Array.isArray(payload.rows)||!payload.rows.length||payload.rows.length>4||new Set(payload.rows.map(r=>r.athleteId)).size!==payload.rows.length)return false;
    return payload.rows.every(r=>allowedIds.has(r.athleteId)&&
        (mode==="competitionAttendance"?only(r,["athleteId","planned","attendance"]):only(r,["athleteId","result"])));
  }
  return false;
}
