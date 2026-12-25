import { publishAttention } from "./member-attention-badges.js";
import { scheduledTest } from "./member-attention-policy.js";
import { resolveF8RemoteAccess } from "./f8-strength-honor-access.js";
import { olderPillarAvailability } from "./athlete-cleanup-copy.js";
import { normalizeDisciplineId, resolveAthleteDisciplineContext } from "./discipline-policy.js";
import { loadSpartanDelivery } from "./spartan-session-client.js?v=spartan-revision-1";
import { loadHonorCardContext } from "./athlete-honor-card-context.js?v=pillar-cards-1";
import { requireRealUser } from "./firebase-init-para.js";
import {refreshCommunications} from "./notice-attention.js";
export async function refreshAthleteAttention(resolved, experience, sport, {bulletin=false,messages=experience==="full"} = {}){
 const athlete=resolved.athlete, athleteId=resolved.athleteId;
 if(!athlete||!athleteId||!(await requireRealUser()))return;
 const discipline=normalizeDisciplineId(sport||athlete.activeDiscipline||athlete.primaryDiscipline);
 if(bulletin)void refreshCommunications("athlete",athleteId,{messages,schedule:experience==="full"});
 publishAttention("progress",scheduledTest(athlete,discipline));
 const youth=experience==="mini";
 const access=youth?resolveF8RemoteAccess(athlete):olderPillarAvailability(athlete,resolveAthleteDisciplineContext(athlete,discipline).progression||athlete);
 const ready=await Promise.allSettled([
  access.strength?loadSpartanDelivery(athleteId).then(s=>{const track=youth?"f8":"f4";return s?.revisionSession?.track===track || (!s?.complete&&(s?.delivery?.state==="ready"||(s?.session?.track===track&&["assigned","needs_revision"].includes(s.session.status))))?1:0;}):Promise.resolve(0),
  access.honor?loadHonorCardContext({athleteId,athlete,includeProgress:true}).then(c=>c?.missionN&&["active","incomplete","revision"].includes(c.status)?1:0):Promise.resolve(0)
 ]);
 if(ready.every(r=>r.status==="fulfilled"))publishAttention("arsenal",ready.reduce((n,r)=>n+r.value,0));
}
