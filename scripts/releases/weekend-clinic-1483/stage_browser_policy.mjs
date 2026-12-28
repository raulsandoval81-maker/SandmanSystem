export const project="sandman-combat-staging", origin="https://sandman-combat-staging.web.app";
const host="santa-ynez-valley";
function rosterOnly(req) {
  try {
    const body=req.postDataJSON();
    const data=body?.data;
    return Object.keys(body).length===1 && data && Object.keys(data).sort().join(",")==="action,discipline,hostLocationId"
      && data.action==="listWeekendClinicRoster" && data.hostLocationId===host && data.discipline==="wrestling";
  } catch { return false; }
}
export function safe(req) {
  const u=new URL(req.url()), m=req.method();
  if(u.origin===origin) {
    if(u.pathname==="/xp" && m==="POST") return rosterOnly(req);
    return ["GET","HEAD"].includes(m);
  }
  if(u.origin==="https://www.gstatic.com") return ["GET","HEAD"].includes(m);
  if(u.origin==="https://identitytoolkit.googleapis.com") return m==="POST"&&["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
  if(u.origin==="https://securetoken.googleapis.com") return m==="POST"&&u.pathname==="/v1/token";
  if(u.origin==="https://firestore.googleapis.com"){
    if(u.pathname==="/google.firestore.v1.Firestore/Listen/channel") return ["GET","POST"].includes(m)&&u.searchParams.get("database")===`projects/${project}/databases/(default)`;
    return ["GET","HEAD"].includes(m)&&u.pathname.startsWith(`/v1/projects/${project}/databases/(default)/`);
  }
  if(u.origin===`https://us-central1-${project}.cloudfunctions.net`&&u.pathname==="/xpHttp") {
    return m==="OPTIONS" || m==="POST"&&rosterOnly(req);
  }
  return false;
}
