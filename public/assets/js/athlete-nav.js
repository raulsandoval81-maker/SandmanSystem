import { refreshAttention } from "./member-attention-badges.js";
import { isAdult } from "./adult-quest.js";
import { combatIqAgeAccess } from "/assets/js/combat-iq/access-policy.js";
import { athleteSkillTreePage, youthSkillTreeLink } from "/assets/js/athlete-shadow-route.js";
import { auth } from "/assets/js/firebase-init.js";
import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { athleteExperience, athleteProfilePage, canonicalAthleteHref, persistVerifiedAthleteId, clearUnverifiedAthleteId } from "/assets/js/athlete-journey-routes.js";
import { signOut } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";

const THEME_KEY = "sandman-athlete-theme";
const MOTION_KEY = "sandman-athlete-motion";
const displayLanguageKeys = ["sandman-language", "sandman-public-lang", "sandman-athlete-language", "lang", "coachHubLanguage"];
function savedDisplayLanguage() {
  for (const key of displayLanguageKeys) {
    const value = localStorage.getItem(key);
    if (value === "sp" || value === "es") return "es";
    if (value === "en") return "en";
  }
  return "en";
}
const ID_KEYS = ["sandman_lastAthleteUid", "currentAthleteId"];
const params = new URLSearchParams(location.search);


let id = "";

function route(path, discipline = ""){
  return id ? canonicalAthleteHref(path, id, discipline) : path;
}

const youthItems = [
  ["Home", "/athletes/hub/"],
  ["My Progress", "/athletes/profile/"],
  ["Arsenal", "/athletes/arsenal/"],
  ["Combat_IQ", "/athletes/combat-iq/"],
  ["Bulletin", "/athletes/bulletin/announcements.html"]
];

const fullItems = [
  ["Home", "/athletes/hub/"],
  ["My Progress", "/athletes/profile/"],
  ["Arsenal", "/athletes/arsenal/"],
  ["Combat_IQ", "/athletes/combat-iq/"],
  ["Schedule", "/communications/athlete/schedule.html"],
  ["Bulletin", "/athletes/bulletin/announcements.html"],
  ["Leaderboard", "/athletes/leaderboard/"]
];

let items = [];

function active(path){
  const here=location.pathname;
  if(path==="/athletes/hub/") return here.startsWith("/athletes/hub/");
  if(path==="/athletes/arsenal/" && here.startsWith("/athletes/lanes/")) return true;
  if(path==="/athletes/combat-iq/") return here.startsWith("/athletes/combat-iq/");
  if(path==="/communications/athlete/") return here==="/communications/athlete/" || here.endsWith("/communications/athlete/index.html");
  if(path.includes("announcements")) return here.includes("announcements") || here === "/athletes/bulletin/";
  if(path.includes("schedule")) return here.includes("schedule");
  return here.startsWith(path);
}

const spanish = {
  "Athlete menu unavailable in this view":"El menú del deportista no está disponible en esta vista",
  "Journey unavailable":"Recorrido no disponible",
  "Athlete access unavailable":"Acceso del deportista no disponible",
  "Message Coach":"Mensaje al entrenador","Menu":"Menú","Home":"Inicio","My Progress":"Mi progreso","Arsenal":"Arsenal",
  "Skill Tree":"Árbol de habilidades","Schedule":"Horario","Communications":"Comunicaciones","Announcements":"Anuncios","Bulletin":"Boletín",
  "Leaderboard":"Clasificación","Athlete Menu":"Menú del atleta","Your journey":"Tu camino",
  "Athlete":"Atleta","Training Tools":"Herramientas de entrenamiento","Settings":"Configuración","Athlete Preferences":"Preferencias del atleta",
  "Sign Out":"Cerrar sesión","Edit Avatar":"Editar avatar",
  "Display preferences apply to this device.":"Las preferencias de pantalla se guardan en este dispositivo.",
  "Appearance":"Apariencia","Night":"Noche","Day":"Día","Reduced motion":"Movimiento reducido",
  "On":"Sí","Off":"No","Language":"Idioma"
};
function language(){return document.documentElement.dataset.athleteLanguage==="es"?"es":"en"}
function t(value){
  if(value==="Combat_IQ") return "Combat IQ";
  if(value.startsWith("Skill Tree · ")) return (language()==="es"?spanish["Skill Tree"]:"Skill Tree")+value.slice("Skill Tree".length);
  return language()==="es"?(spanish[value]||value):value;
}
function chooserLabels(chosen) {
  const spanish = chosen === "es";
  document.querySelector("select[data-athlete-language]")?.setAttribute("aria-label", spanish ? "Idioma del deportista" : "Athlete display language");
  document.querySelector(".athlete-drawer-close")?.setAttribute("aria-label", spanish ? "Cerrar menú" : "Close menu");
}
function showNavigationStatus(message) {
  const links = document.querySelector("#athleteDrawer [data-athlete-links]");
  links.dataset.navigationStatus = message;
  links.textContent = t(message);
}
function applyLanguage(value){
  const chosen=value==="es"?"es":"en";
  document.documentElement.dataset.athleteLanguage=chosen;
  const drawer=document.querySelector("#athleteDrawer");
  if(drawer) drawer.lang=chosen;
  document.querySelectorAll(".athlete-journey-grid,.youth-home-culture").forEach(node => node.lang = chosen);
  for (const key of displayLanguageKeys) localStorage.setItem(key, chosen);
  chooserLabels(chosen);
  document.dispatchEvent(new CustomEvent("athlete:display-language", {detail: chosen}));
  const status = drawer?.querySelector("[data-navigation-status]")?.dataset.navigationStatus;
  if (status) showNavigationStatus(status);
  const chooser=document.querySelector("select[data-athlete-language]");
  if(chooser) chooser.value=chosen;
  const labels=[
    [".athlete-menu-button span:last-child","Menu"],
    [".athlete-drawer__identity strong","Athlete Menu"],
    [".athlete-drawer__identity span","Your journey"],
    [".athlete-nav__label","Athlete"],
    [".athlete-preferences > summary","Settings"],
    [".athlete-preferences__heading","Athlete Preferences"],
    ["[data-athlete-profile-link]","Edit Avatar"],
    [".athlete-preferences__note","Display preferences apply to this device."],
    ["[data-athlete-signout]","Sign Out"],
    ["[data-athlete-language-label]","Language"],
  ];
  for(const [selector,key] of labels){
    const node=document.querySelector(selector);
    if(node) node.textContent=t(key);
  }
  for(const node of document.querySelectorAll("[data-athlete-group]"))node.textContent=t(node.dataset.athleteGroup);
  const links=document.querySelectorAll("[data-athlete-links] a[data-athlete-label]");
  for(const link of links) { const label=link.querySelector("[data-athlete-link-text]"); if(label)label.textContent=t(link.dataset.athleteLabel); }
  refreshAttention();
  applyTheme(document.documentElement.dataset.athleteTheme||"day");
  applyMotion(document.documentElement.dataset.athleteMotion||"standard");
}
function applyTheme(theme){
  const value=theme==="night"?"night":"day";
  document.documentElement.dataset.athleteTheme=value;
  localStorage.setItem(THEME_KEY,value);
  const button=document.querySelector("button[data-athlete-theme]");
  if(button){
    button.textContent=`${t("Appearance")}: ${t(value==="night"?"Night":"Day")}`;
    button.setAttribute("aria-label",`${t("Appearance")}: ${t(value==="night"?"Night":"Day")}`);
    button.setAttribute("aria-pressed",String(value==="night"));
  }
}

function applyMotion(motion){
  const value=motion==="reduced"?"reduced":"standard";
  document.documentElement.dataset.athleteMotion=value;
  localStorage.setItem(MOTION_KEY,value);
  const button=document.querySelector("button[data-athlete-motion]");
  if(button){
    button.textContent=`${t("Reduced motion")}: ${t(value==="reduced"?"On":"Off")}`;
    button.setAttribute("aria-pressed",String(value==="reduced"));
  }
}

let shellInitialized=false;
function initializeAthleteShell(){
if(shellInitialized || !document.body) return;
shellInitialized=true;
document.body.classList.add("athlete-app");

const header=document.createElement("header");
header.className="athlete-shell-header";
header.innerHTML=`<div class="athlete-shell-header__inner"><button class="athlete-menu-button" type="button" aria-expanded="false" aria-controls="athleteDrawer"><span class="athlete-menu-button__icon" aria-hidden="true">☰</span><span>Menu</span></button><div class="athlete-shell-brand"><strong>Sandman Athlete</strong><span>Combat · Strength · Honor</span></div></div>`;

const drawer=document.createElement("aside");
drawer.id="athleteDrawer";drawer.className="athlete-drawer";drawer.setAttribute("aria-label","Athlete navigation");drawer.setAttribute("aria-hidden","true");
drawer.innerHTML=`<div class="athlete-drawer__top"><div class="athlete-drawer__identity"><strong>Athlete Menu</strong><span>Your journey</span></div><button class="athlete-drawer-close" type="button" aria-label="Close menu">×</button></div><nav class="athlete-nav"><p class="athlete-nav__label">Athlete</p><div data-athlete-links></div><details class="athlete-preferences"><summary>Settings</summary><div class="athlete-preferences__body"><p class="athlete-preferences__heading">Athlete Preferences</p><button type="button" data-athlete-theme aria-pressed="false">Appearance: Day</button><button type="button" data-athlete-motion aria-pressed="false">Reduced motion: Off</button><label class="athlete-preferences__language"><span data-athlete-language-label>Language</span><select data-athlete-language aria-label="Athlete display language"><option value="en">English</option><option value="es">Español</option></select></label><a data-athlete-profile-link hidden>Edit Avatar</a><p class="athlete-preferences__note">Display preferences apply to this device.</p></div></details><button class="athlete-nav__signout" type="button" data-athlete-signout>Sign Out</button></nav>`;

const backdrop=document.createElement("button");backdrop.type="button";backdrop.className="athlete-drawer-backdrop";backdrop.setAttribute("aria-label","Close Athlete navigation");backdrop.tabIndex=-1;
document.body.prepend(backdrop);document.body.prepend(drawer);document.body.prepend(header);

const footer=document.createElement("footer");footer.className="athlete-shell-footer";footer.textContent="Sandman System · Athlete Experience";document.body.append(footer);
const shared = localStorage.getItem("sandman-theme");
applyTheme(shared ? (["dark", "night"].includes(shared) ? "night" : "day") : localStorage.getItem(THEME_KEY) || "day");
applyMotion(localStorage.getItem(MOTION_KEY) || (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "reduced" : "standard"));
applyLanguage(savedDisplayLanguage());
const menu=header.querySelector(".athlete-menu-button");
  import("/assets/js/portal-frame.js").then(({mountFrame}) => mountFrame({
    role:"Athlete", header, row:header.firstElementChild, toggle:menu, drawer, footer
  }));
const closeButton=drawer.querySelector(".athlete-drawer-close");let returnFocus=null;
menu.disabled=true;
function openDrawer(){returnFocus=document.activeElement;drawer.classList.add("is-open");backdrop.classList.add("is-open");drawer.setAttribute("aria-hidden","false");menu.setAttribute("aria-expanded","true");document.documentElement.classList.add("athlete-drawer-open");closeButton.focus()}
function closeDrawer(){drawer.classList.remove("is-open");backdrop.classList.remove("is-open");drawer.setAttribute("aria-hidden","true");menu.setAttribute("aria-expanded","false");document.documentElement.classList.remove("athlete-drawer-open");if(returnFocus instanceof HTMLElement)returnFocus.focus()}
menu.addEventListener("click",openDrawer);closeButton.addEventListener("click",closeDrawer);backdrop.addEventListener("click",closeDrawer);
// Drawer links are inserted only after authenticated ownership resolution.
document.addEventListener("keydown",(event)=>{if(event.key==="Escape"&&drawer.classList.contains("is-open"))closeDrawer();if(event.key==="Tab"&&drawer.classList.contains("is-open")){const focusable=[...drawer.querySelectorAll('a:not([hidden]),button:not([disabled]),summary,select')].filter(element=>element.getClientRects().length>0);const first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}}});
drawer.querySelector("button[data-athlete-theme]").addEventListener("click", () => {
  const night = document.documentElement.dataset.athleteTheme !== "night";
  applyTheme(night ? "night" : "day");
  localStorage.setItem("sandman-theme", night ? "dark" : "light");
});
drawer.querySelector("[data-athlete-motion]").addEventListener("click",()=>applyMotion(document.documentElement.dataset.athleteMotion==="reduced"?"standard":"reduced"));
drawer.querySelector("select[data-athlete-language]").addEventListener("change",event=>applyLanguage(event.target.value));
drawer.querySelector("[data-athlete-signout]").addEventListener("click",async()=>{try{await signOut(auth)}finally{ID_KEYS.forEach((key)=>localStorage.removeItem(key));sessionStorage.removeItem("currentAthleteId");location.replace("/athletes/auth/")}});
async function hydrateNavigation(){
  try {
    // Only the Full Arsenal drawer shares this outage behavior. Keep
    // all other routes and scoped Coach views on the existing access path.
    const resolved = location.pathname === "/athletes/arsenal/arsenal.html"
      ? await (await import("/athletes/arsenal/arsenal-access-retry.js?v=1")).resolveArsenalAccess(resolveSignedInSelfAthlete)
      : await resolveSignedInSelfAthlete();
    if(!resolved.athleteId || !resolved.athlete){
      // These shared Profile pages are also used by scoped Coach viewers.
      // No Athlete drawer links without Athlete ownership, but leave the
      // existing Coach-controlled page to enforce its own Firestore scope.
      showNavigationStatus("Athlete menu unavailable in this view");
      return;
    }
    id=resolved.athleteId;
    persistVerifiedAthleteId(id);
    const experience=athleteExperience(resolved.athlete,id);
    if(!experience){
      clearUnverifiedAthleteId();
      showNavigationStatus("Journey unavailable");
      return;
    }
    const iqAccess = combatIqAgeAccess(resolved.athlete);
    const iqAllowed = iqAccess.allowed;
    const messageAllowed = experience === "full" && iqAccess.age !== null && iqAccess.age >= 14;
    items = (experience === "mini" ? youthItems : fullItems)
      .filter(([, path]) => path !== "/athletes/combat-iq/" || iqAllowed);
    const sport = params.get("discipline") || resolved.athlete.activeDiscipline ||
      localStorage.getItem(`sandman_active_discipline_${id}`) || "";
    if (experience === "mini") {
      const selected = params.get("discipline") || localStorage.getItem(`sandman_active_discipline_${id}`) || resolved.athlete.activeDiscipline || "";
      const tree = youthSkillTreeLink(resolved, selected);
      if (tree) {
        const sportLabel = tree.sport === "muay-thai" ? "Muay Thai" : "Wrestling";
        const label = tree.alternate ? "Skill Tree · " + sportLabel : "Skill Tree";
        items = [...items.slice(0, 3), [label, tree.path, "", tree.sport], ...items.slice(3)];
      }
    } else {
      const tree = athleteSkillTreePage(resolved, sport, experience);
      if (tree) items = [...items.slice(0, 3), ["Skill Tree", tree], ...items.slice(3)];
    }
    const links=drawer.querySelector("[data-athlete-links]");
    if(messageAllowed)items=[...items,["Message Coach","/communications/athlete/messages.html"]];
    const alertKeys={"My Progress":"progress","Arsenal":"arsenal","Announcements":"bulletin","Bulletin":"bulletin","Message Coach":"messages","Schedule":"schedule"};
    const linkMarkup=([label,path,kind,discipline])=>`<a data-athlete-label="${label}" class="${kind?"athlete-nav__child":""}" href="${route(path,discipline)}" ${alertKeys[label]?`data-member-alert="${alertKeys[label]}"`:""} ${active(path)&&kind!=="child-secondary"?'aria-current="page"':""}><span data-athlete-link-text>${t(label)}</span></a>`;
    if(experience==="full"){
      const primary=items.filter(i=>["Home","My Progress","Arsenal"].includes(i[0]));
      const tools=items.filter(i=>["Skill Tree","Combat_IQ","Leaderboard"].includes(i[0]));
      const comms=items.filter(i=>["Announcements","Bulletin","Schedule","Message Coach"].includes(i[0])).sort((a,b)=>({Announcements:0,Bulletin:0,Schedule:1,"Message Coach":2}[a[0]]-({Announcements:0,Bulletin:0,Schedule:1,"Message Coach":2}[b[0]])));
      const section=(label,group)=>group.length?`<p class="athlete-nav__label" data-athlete-group="${label}">${t(label)}</p>${group.map(linkMarkup).join("")}`:"";
      links.innerHTML=primary.map(linkMarkup).join("")+section("Training Tools",tools)+section("Communications",comms);
    }else links.innerHTML=items.map(linkMarkup).join("");
    const profileLink=drawer.querySelector("[data-athlete-profile-link]");
    const profilePage=athleteProfilePage(resolved.athlete,id);
    const discipline=location.pathname===profilePage ? params.get("discipline") : "";
    profileLink.href=canonicalAthleteHref(profilePage,id,discipline)+"#edit-avatar";
    profileLink.addEventListener("click",closeDrawer);
    profileLink.hidden=false;
    links.querySelectorAll("a").forEach(link=>link.addEventListener("click",closeDrawer));
    menu.disabled=false;
    applyLanguage(language());
    {
      const refresh = () => !isAdult(resolved.athlete)
        ? import("./athlete-attention.js").then(m=>m.refreshAthleteAttention(resolved,experience,sport,{bulletin:true,messages:messageAllowed})).catch(()=>{})
        : import("./notice-attention.js").then(m=>m.refreshCommunications("athlete",id,{messages:messageAllowed,schedule:experience==="full"})).catch(()=>{});
      const {drawerRefresh}=await import("./notice-attention.js");
      const openCounts=drawerRefresh(refresh);
      if(location.pathname.startsWith("/athletes/hub/")){
        void openCounts();
        import("./notice-attention.js").then(m=>m.refreshOnReturn(refresh));
      }
      import("./notice-attention.js").then(m=>m.watchAttention(()=>m.refreshCommunications("athlete",id,{messages:messageAllowed,schedule:experience==="full"})));
      menu.addEventListener("click",()=>void openCounts());
    }

    // Route aliases and remembered IDs are never authoritative. For a direct
    // leaf-page link carrying a foreign ID, return to the verified router.
    const urlId=params.get("id") || params.get("athleteId") || params.get("uid");
    if(urlId && urlId!==id){
      const section=location.pathname.startsWith("/athletes/profile/")?"/athletes/profile/"
        :location.pathname.startsWith("/athletes/arsenal/")?"/athletes/arsenal/"
        :"/athletes/hub/";
      location.replace(canonicalAthleteHref(section,id));
    }
  } catch(error) {
    // Preserve Coach view context on a shared page; never grant Athlete nav.
    menu.disabled=true;
    console.error("[Athlete navigation] verified lookup failed:", error?.code || "runtime-error");
    showNavigationStatus("Athlete access unavailable");
  }
}
hydrateNavigation();

}

if(document.readyState==="loading"){
  document.addEventListener(
    "DOMContentLoaded",
    initializeAthleteShell,
    { once:true }
  );
}else{
  initializeAthleteShell();
}
