import { auth, functions, httpsCallable } from "../../assets/js/firebase-init.js";
import { athleteBeltArt } from "../../assets/js/athlete-collection-belt-art.js";
import { portraitAwardArt } from "../../assets/js/athlete-rank-portrait.js";

const listAwards = httpsCallable(functions,"collectedAthleteAwards");
const sports = new Map(Object.entries({
  wrestling:"Wrestling",boxing:"Boxing","muay-thai":"Muay Thai",mma:"MMA",
  "jiu-jitsu":"Jiu-Jitsu",judo:"Judo",karate:"Karate",taekwondo:"Taekwondo"
}));
let refreshId = 0;
function text(doc, tag, content, className = "") {
  const node = doc.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  return node;
}
function badgeArt(doc, award) {
  if (!award.sport || !award.track) return null;
  const discipline = award.sport === "jiu-jitsu" ? "bjj" : award.sport;
  const file = portraitAwardArt(award.track,award.rank,"",discipline).badgeFile;
  if (!/^[a-z0-9-]+\.png$/.test(file)) return null;
  const img = doc.createElement("img");
  img.src = "/assets/images/badges/ranks-v2/" + file;
  img.alt = "";
  img.width = 28;
  img.height = 28;
  img.style.verticalAlign = "middle";
  img.style.marginInlineEnd = "8px";
  return img;
}
export function paintEarnedCollections(doc, data, failure = false) {
  const badgeHost = doc.getElementById("combatCollectedBadges");
  const beltList = doc.getElementById("collectedBeltsList");
  const beltStatus = doc.getElementById("collectedBeltsStatus");
  const count = doc.getElementById("collectedBeltsCount");
  const rows = Array.isArray(data?.records) ? data.records : [];
  const legacy = Array.isArray(data?.legacyBadges) ? data.legacyBadges : [];
  const badges = [...rows,...legacy].filter((r) => r?.kind === "badge" && r.state === "earned");
  const belts = rows.filter((r) => r?.kind === "belt" && ["earned","presented"].includes(r.state));
  const loading = data == null && !failure;
  const message = failure ? "Award history is unavailable. Try refreshing." : loading ? "Loading award history…" : "";
  if (badgeHost) {
    let details = badgeHost.querySelector("[data-collected-badges]");
    if (!details) {
      details = doc.createElement("details");
      details.dataset.collectedBadges = "";
      details.className = "profile-accordion";
      badgeHost.replaceChildren(details);
    }
    const summary = doc.createElement("summary");
    summary.append(text(doc,"span","Collected Badges"),text(doc,"span",message ? "—" : badges.length + " earned","collected-badges__count"));
    details.replaceChildren(summary);
    if (message || !badges.length) {
      details.append(text(doc,"p",message || "No earned badges recorded.","collected-badges__context"));
    } else {
      const list = doc.createElement("ul");
      for (const badge of badges) {
        const row = text(doc,"li",badge.rank + (badge.needsRankReview ? " (Coach review)" : "") + " · " + (sports.get(badge.sport) || "Sport not recorded"));
        const img = badgeArt(doc,badge);
        if (img) row.prepend(img);
        list.append(row);
      }
      details.append(list);
    }
  }
  if (count) count.textContent = message ? "—" : belts.length + " earned";
  if (beltStatus) beltStatus.textContent = message || (belts.length ? "Previously earned" : "No earned belts recorded.");
  if (!beltList) return;
  beltList.replaceChildren();
  beltList.hidden = !belts.length;
  for (const belt of belts) {
    const state = belt.state === "presented" ? "Presented" : "Earned · awaiting presentation";
    const item = text(doc,"li",belt.rank + (belt.needsRankReview ? " (Coach review)" : "") + " · " + (sports.get(belt.sport) || "Sport not recorded") + " · " + state);
    const sport = belt.sport === "mma" ? "boxing" : (belt.sport || "");
    const art = athleteBeltArt(belt.tier,{
      youth:belt.track === "youth", discipline:sport, presentation:true,
      earnedStripes:belt.earnedStripes,
    });
    if (art && !belt.needsRankReview) {
      const decoration = doc.createElement("span");
      decoration.style.display = "block";
      decoration.innerHTML = art;
      item.prepend(decoration);
    }
    beltList.append(item);
  }
}

export async function loadEarnedCollections(doc, athleteId) {
  const user = auth.currentUser, current = ++refreshId;
  paintEarnedCollections(doc,null);
  try {
    const {data} = await listAwards({action:"read",athleteId});
    if (current === refreshId && user === auth.currentUser) paintEarnedCollections(doc,data);
  } catch {
    if (current === refreshId && user === auth.currentUser) paintEarnedCollections(doc,null,true);
  }
}
