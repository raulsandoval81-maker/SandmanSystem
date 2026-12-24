import {loadNotices} from "/assets/js/notice-attention.js";
import {resolveSignedInSelfAthlete} from "/assets/js/athlete-dashboard-data.js";
import {renderAnnouncementCard} from "/communications/shared/announcements-ui.js";
const feed=document.getElementById("feed");
try {
  const {athleteId}=await resolveSignedInSelfAthlete();
  const render=items=>{feed.innerHTML=items.map(item=>renderAnnouncementCard(item)).join("")||"No archived notices.";};
  render(await loadNotices("athlete",athleteId,{archiveOnly:true,root:feed,renderOlder:render}));
} catch {feed.textContent="Unable to load archive.";}
