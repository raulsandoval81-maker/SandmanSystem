import { refreshAttention } from "./member-attention-badges.js";
const navGroups = [
  { label: "Family", links: [
    { label: "Home", href: "/parent/" },
    { label: "My Athlete", href: "/parent/my-athlete/" },
    { label: "Athlete Updates", href: "/parent/updates/", alert:"updates" }
  ] },
  { label: "Communications", links: [
    { label: "Bulletin", href: "/communications/parent/announcements-feed.html", alert:"bulletin" },
    { label: "Schedule", href: "/parent/schedule/", alert:"schedule" }
  ] },
  { label: "", links: [
    { label: "Message Coach", href: "/parent/messages/", alert:"messages" },
    { label: "Family Resources", href: "/parent/system/", alert:"resources" }
  ] }
];

function current(path, href) {
  if (href === "/parent/") return path === href || path === "/parent/index.html";
  if (href === "/parent/messages/") return path.startsWith(href) || path === "/communications/parent/" || path.endsWith("/communications/parent/index.html") || path.endsWith("/communications/parent/compose.html") || path.endsWith("/communications/parent/thread.html");
  return href.endsWith("/") ? path.startsWith(href) : path === href;
}

function closeParentNav(returnFocus = false) {
  document.body.classList.remove("parent-nav-open");
  const toggle = document.querySelector(".parent-menu-toggle");
  toggle?.setAttribute("aria-expanded", "false");
  const aside=document.getElementById("parentSidebar"); if(aside){aside.setAttribute("aria-hidden","true");aside.inert=true;}
  if (returnFocus) toggle?.focus();
}

export function initParentNavigation() {
  if (document.querySelector(".parent-member-header")) return;
  if (!document.querySelector('link[href="/parent/parent.css"]')) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/parent/parent.css";
    document.head.append(link);
  }

  document.body.classList.add("parent-member-app");
  const header = document.createElement("header");
  header.className = "parent-member-header";
  header.innerHTML = `<button class="parent-menu-toggle" data-member-alert="drawer" type="button" aria-expanded="false" aria-controls="parentSidebar"><span aria-hidden="true">☰</span><span class="en">Menu</span><span class="es" style="display:none">Menú</span></button><div><p>Sandman Family</p><a href="/parent/">Parent</a></div>`;

  const aside = document.createElement("aside");
  aside.id = "parentSidebar";
  aside.className = "parent-member-sidebar";
  aside.setAttribute("aria-hidden","true");
  aside.inert = true;
  aside.innerHTML = `<div class="parent-drawer-top"><div><strong><span class="en">Parent Menu</span><span class="es" style="display:none">Menú de padres</span></strong><p><span class="en">Your family</span><span class="es" style="display:none">Su familia</span></p></div><button type="button" class="parent-drawer-close" aria-label="Close menu">×</button></div>`;
  const labels = {"Home":"Inicio","My Athlete":"Mi Atleta","Schedule":"Horario","Message Coach":"Mensaje al Entrenador","Bulletin":"Boletín","Athlete Updates":"Actualizaciones","Family Resources":"Recursos Familiares","Settings":"Configuración","Sign Out":"Cerrar sesión","Family":"Familia","Communications":"Comunicaciones"};
  function bilingual(node,label){for(const [cls,text] of [["en",label],["es",labels[label]||label]]){const s=document.createElement("span");s.className=cls;s.textContent=text;s.style.display=(document.body.classList.contains("lang-es") === (cls==="es"))?"":"none";node.append(s);}}
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "Parent navigation");

  navGroups.forEach((groupData) => {
    const group = document.createElement("section");
    group.className = "parent-nav-group";
    const heading = document.createElement("h2");
    if (groupData.label) {
      bilingual(heading,groupData.label);
      group.append(heading);
    }
    groupData.links.forEach((item) => {
      const link = document.createElement("a");
      link.href = item.href;
      bilingual(link,item.label);
      if(item.alert) link.dataset.memberAlert=item.alert;
      if (current(window.location.pathname, item.href)) link.setAttribute("aria-current", "page");
      link.addEventListener("click", () => closeParentNav(false));
      group.append(link);
    });
    nav.append(group);
  });

  const settings = document.createElement("a");
  settings.className="parent-drawer-setting"; settings.href="/parent/settings/"; bilingual(settings,"Settings");
  if(current(location.pathname,settings.pathname))settings.setAttribute("aria-current","page");
  nav.append(settings);
  const signOutButton = document.createElement("button");
  signOutButton.type = "button";
  signOutButton.className = "parent-signout";
  bilingual(signOutButton,"Sign Out");
  signOutButton.addEventListener("click", async () => {
    const { auth } = await import("/assets/js/firebase-init.js");
    const { signOut } = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    await signOut(auth);
    window.location.replace("/login/");
  });
  nav.append(signOutButton);
  aside.append(nav);

  const backdrop = document.createElement("button");
  backdrop.className = "parent-nav-backdrop";
  backdrop.type = "button";
  backdrop.tabIndex = -1;
  backdrop.setAttribute("aria-label", "Close Parent navigation");

  document.body.prepend(backdrop);
  document.body.prepend(aside);
  document.body.prepend(header);

  const toggle = header.querySelector(".parent-menu-toggle");
  import("/assets/js/portal-frame.js").then(({mountFrame}) => mountFrame({
    role:"Parent", header, toggle, drawer:aside, host:document.body,
    footer:document.querySelector(".parent-system-footer"),
    caption:document.querySelector(".parent-home-footer > span")
  }));
  toggle.addEventListener("click", () => {
    const opening = !document.body.classList.contains("parent-nav-open");
    document.body.classList.toggle("parent-nav-open", opening);
    toggle.setAttribute("aria-expanded", String(opening));
    aside.inert=!opening;
    aside.setAttribute("aria-hidden",String(!opening));
    if (opening) { aside.querySelector(".parent-drawer-close")?.focus(); void refreshDrawerAttention(); } else toggle.focus();
  });
  aside.querySelector(".parent-drawer-close").addEventListener("click",()=>closeParentNav(true));
  const attention=import("./notice-attention.js").then(m=>m.drawerRefresh(()=>import("./parent-attention.js").then(a=>a.refreshParentAttention()).catch(()=>{})));
  const loadAttention=(force=false)=>attention.then(refresh=>refresh(force));
  let lastDrawerRefresh=0;
  const refreshDrawerAttention=()=>{const now=Date.now(),force=now-lastDrawerRefresh>=30000;if(force)lastDrawerRefresh=now;return loadAttention(force);};
  refreshAttention();
  import("./notice-attention.js").then(m=>m.watchAttention(()=>loadAttention(true)));
  if (location.pathname === "/parent/" || location.pathname === "/parent/index.html") {
    void refreshDrawerAttention();
    import("./notice-attention.js").then(m=>m.refreshOnReturn(()=>loadAttention(true)));
  }
  backdrop.addEventListener("click", () => closeParentNav(true));
  document.addEventListener("keydown", (event) => {
    if (!document.body.classList.contains("parent-nav-open")) return;
    if (event.key === "Escape") closeParentNav(true);
    if (event.key === "Tab") { const links=[...aside.querySelectorAll("a,button")].filter(x=>x.getClientRects().length);const first=links[0],last=links.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();} }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initParentNavigation);
} else {
  initParentNavigation();
}
