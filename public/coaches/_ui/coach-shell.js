(() => {
  "use strict";
  const root = document.documentElement;
  const body = document.body;
  const content = document.querySelector("[data-coach-shell-content]");
  if (!content || document.querySelector(".coach-shell")) return;

  const pageName = body.dataset.coachPage || document.title || "Coach";
  const currentPath = window.location.pathname.replace(/\/index\.html$/, "/");
  const operationRoutes = [
    ["today", ["/coaches/today/", "/coaches/ceremonies/certificates/queue.html", "/coaches/command-center/", "/coaches/dashboard/"]],
    ["competition", ["/coaches/competition/", "/coaches/competition-schedule/", "/coaches/execution/arena-flow/", "/coaches/live/", "/coaches/arena-xp/", "/coaches/tools/coaches-event-log.html"]],
    ["practice", ["/coaches/practice/", "/coaches/execution/", "/coaches/attendance/", "/coaches/daily-xp/", "/coaches/cards/", "/coaches/curriculum/", "/coaches/conditioning/"]],
    ["athletes", ["/coaches/athletes/", "/coaches/xp/", "/coaches/lanes/", "/coaches/roster/", "/coaches/assessments/", "/coaches/skill-check/", "/coaches/progression/", "/coaches/testing/", "/coaches/testing-history/", "/coaches/recognition/"]],
    ["team", ["/coaches/team/", "/communications/coach/"]],
    ["emergency", ["/coaches/safety/"]],
    ["system", ["/coaches/system/", "/coaches/schedule/", "/coaches/profiles/", "/coaches/forms/", "/coaches/support/", "/coaches/notes/", "/coaches/tools/"]],
    ["settings", ["/coaches/settings/"]],
  ];
  const routeArea = operationRoutes.find(([, routes]) => routes.some((route) => currentPath === route || currentPath.startsWith(route)))?.[0] || "";
  const activeArea = (currentPath === "/coaches/" ? "system" : routeArea) || body.dataset.coachArea || "";
  const home = currentPath === "/coaches/hub/";
  const navGroups = [
    { links: [["Coach Home", "/coaches/hub/", "home"]] },
    { label: "Coach Operations", links: [["Emergency Operations", "/coaches/safety/", "emergency"], ["Daily Operations", "/coaches/today/", "today"], ["Practice Operations", "/coaches/practice/", "practice"], ["Competition Operations", "/coaches/competition/", "competition"], ["Athlete Operations", "/coaches/athletes/", "athletes"], ["Team Operations", "/coaches/team/", "team"], ["System Operations", "/coaches/system/", "system"]]},

  ];
  // Practice is one guided lifecycle. Internal stages are intentionally not
  // exposed as free-standing navigation destinations.
  const practiceLinks = [];
  const declaredContext = String(body.dataset.coachContext || "").trim();
  const routeContext = practiceLinks.find(([, href]) => currentPath === href || currentPath.startsWith(href))?.[2] || "";
  const activePracticeContext = declaredContext || routeContext;
  const competitionLinks = [["Competition Plan", "/coaches/competition-schedule/", "plan"], ["Weekend Clipboard", "/coaches/execution/arena-flow/", "clipboard"], ["Event Log", "/coaches/tools/coaches-event-log.html", "event-log"], ["Arena XP", "/coaches/arena-xp/", "arena-xp"]];
  const competitionRouteContext = competitionLinks.find(([, href]) => currentPath === href || currentPath.startsWith(href))?.[2] || "";
  const activeCompetitionContext = declaredContext || competitionRouteContext;
  const teamLinks = [
    ["Communication", "/coaches/team/communication.html", "communication"],
    ["Logistics", "/coaches/team/logistics.html", "logistics"],
    ["Culture", "/coaches/team/culture.html", "culture"],
    ["Team Progress", "/coaches/team/progress.html", "progress"]
  ];
  const teamRouteContext =
    currentPath.startsWith("/communications/coach/") ? "communication" :
    teamLinks.find(([, href]) => currentPath === href || currentPath.startsWith(href))?.[2] || "";
  const activeTeamContext = declaredContext || teamRouteContext;
  const shell = document.createElement("div");
  shell.className = "coach-shell";
  shell.innerHTML = `
    <aside id="coachShellDrawer" class="coach-shell__drawer" aria-label="Coach navigation">
      <div class="coach-shell__drawer-header"><span class="coach-shell__drawer-system">Sandman Combat System™</span><span class="coach-shell__drawer-role">Coach Menu</span></div>
      <nav class="coach-shell__nav">${navGroups.map((group) => `${group.label ? `<div class="coach-shell__nav-label">${group.label}</div>` : ""}${group.links.map(([label, href, area]) => { const active = area === activeArea; const primary = `<a class="coach-shell__nav-link${active ? " is-active" : ""}" href="${href}"${active ? ' aria-current="page"' : ""}>${label}</a>`; return primary; }).join("")}`).join("")}</nav>
      <a class="coach-shell__nav-link coach-shell__settings${activeArea === "settings" ? " is-active" : ""}" href="/coaches/settings/"${activeArea === "settings" ? ' aria-current="page"' : ""}>Settings</a>
    </aside>
    <div id="coachShellBackdrop" class="coach-shell__backdrop" hidden></div>
    <div class="coach-shell__workspace">
      <header class="coach-shell__header"><div class="coach-shell__header-inner"><div class="coach-shell__header-left"><button id="coachShellMenuToggle" class="coach-shell__menu-toggle" type="button" aria-label="Open Coach navigation" aria-expanded="false" aria-controls="coachShellDrawer">☰</button></div><div class="coach-shell__header-center"><a class="coach-shell__brand" href="/coaches/hub/">${home ? "Sandman Coach" : "Sandman Combat System™"}</a><div class="coach-shell__page-name">${home ? "Combat · Strength · Honor" : pageName}</div></div><div class="coach-shell__header-right"></div></div><div class="coach-shell__header-line"></div></header>
      ${activeArea === "practice" && practiceLinks.length ? `<div class="coach-shell__context-nav-wrap"><nav class="coach-shell__context-nav" aria-label="Practice tools">${practiceLinks.map(([label, href, context]) => { const active = context === activePracticeContext; return `<a class="coach-shell__context-link${active ? " is-active" : ""}" href="${href}"${active ? ' aria-current="page"' : ""}>${label}</a>`; }).join("")}</nav></div>` : ""}
      ${activeArea === "competition" ? `<div class="coach-shell__context-nav-wrap"><nav class="coach-shell__context-nav" aria-label="Competition tools">${competitionLinks.map(([label, href, context]) => { const active = context === activeCompetitionContext; return `<a class="coach-shell__context-link${active ? " is-active" : ""}" href="${href}"${active ? ' aria-current="page"' : ""}>${label}</a>`; }).join("")}</nav></div>` : ""}
      ${activeArea === "team" ? `<div class="coach-shell__context-nav-wrap"><nav class="coach-shell__context-nav" aria-label="Team tools">${teamLinks.map(([label, href, context]) => { const active = context === activeTeamContext; return `<a class="coach-shell__context-link${active ? " is-active" : ""}" href="${href}"${active ? ' aria-current="page"' : ""}>${label}</a>`; }).join("")}</nav></div>` : ""}
      <div class="coach-shell__main"></div>
    </div>`;
  content.replaceWith(shell);
  shell.querySelector(".coach-shell__main").append(content);

  const menuToggle = shell.querySelector("#coachShellMenuToggle");
  const drawer = shell.querySelector("#coachShellDrawer");
  import("/assets/js/portal-frame.js").then(({mountFrame}) => mountFrame({
    role:"Coach", header:shell.querySelector(".coach-shell__header"), row:shell.querySelector(".coach-shell__header-inner"),
    toggle:menuToggle, drawer, host:shell.querySelector(".coach-shell__workspace"),
    footer:shell.querySelector(".coach-home-footer"), caption:shell.querySelector(".coach-home-footer span")
  }));
  const signOutButton = document.createElement("button");
  signOutButton.type = "button";
  signOutButton.className = "coach-shell__nav-link";
  signOutButton.dataset.en = "Sign Out";
  signOutButton.dataset.es = "Cerrar sesión";
  signOutButton.textContent = "Sign Out";
  signOutButton.addEventListener("click", async () => {
    const {auth} = await import("/assets/js/firebase-init.js");
    const {signOut} = await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    await signOut(auth);
    location.replace("/login/");
  });
  drawer.append(signOutButton);
  const backdrop = shell.querySelector("#coachShellBackdrop");
  const themeToggle = shell.querySelector("#coachShellThemeToggle");
  const languageToggles = [...shell.querySelectorAll("[data-coach-language]")];
  function setLanguage(language) {
    const selected = language === "es" ? "es" : "en";
    root.lang = selected;
    document.querySelectorAll("[data-en][data-es]").forEach((element) => {
      element.textContent = selected === "es" ? element.dataset.es : element.dataset.en;
    });
    languageToggles.forEach((button) => {
      const active = button.dataset.coachLanguage === selected;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    for (const key of ["sandman-language", "coachHubLanguage", "sandman-public-lang", "sandman-athlete-language", "lang"]) {
      localStorage.setItem(key, selected);
    }
    document.dispatchEvent(new CustomEvent("coach:display-language", {detail: selected}));
  }
  function setTheme(theme) {
    const light = theme === "light";
    root.dataset.theme = light ? "light" : "dark";
    if (themeToggle) {
      themeToggle.textContent = light ? "🌙" : "☀️";
      themeToggle.setAttribute("aria-label", light ? "Switch to dark theme" : "Switch to light theme");
      themeToggle.title = light ? "Switch to dark theme" : "Switch to light theme";
    }
    localStorage.setItem("coachHubTheme", light ? "light" : "dark");
    localStorage.setItem("sandman-theme", light ? "light" : "dark");
  }
  function closeDrawer({ restoreFocus = false } = {}) {
    body.classList.remove("coach-shell-nav-open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open Coach navigation");
    backdrop.hidden = true;
    if (restoreFocus && window.innerWidth <= 900) menuToggle.focus();
  }
  const nav = drawer.querySelector("nav");
  nav.insertAdjacentHTML("beforeend", `
    <div class="coach-shell__nav-label">Communication</div>
    <a class="coach-shell__nav-link" href="/communications/coach/hub.html" data-member-alert="messages">Conversations</a>
    <a class="coach-shell__nav-link" href="/communications/coach/announcements-feed.html" data-member-alert="bulletin">Bulletin</a>`);
  const currentLink = [...nav.querySelectorAll("[data-member-alert]")].find(link => link.pathname === currentPath);
  if (currentLink) {
    const previous = nav.querySelector(".is-active");
    previous?.classList.remove("is-active");
    previous?.removeAttribute("aria-current");
    currentLink.classList.add("is-active");
    currentLink.setAttribute("aria-current", "page");
  }
  if (home) {
    for (const [area, route] of [["competition", "competition"], ["emergency", "safety"]]) {
      const badge = document.createElement("span");
      badge.className = "home-card__count";
      badge.dataset.operationCount = area;
      badge.hidden = true;
      nav.querySelector(`[href="/coaches/${route}/"]`).append(badge);
    }
  }
  const counts=import("/assets/js/notice-attention.js").then(m=>m.drawerRefresh(()=>m.refreshCommunications("coach")));
  const refreshCounts=(force=false)=>counts.then(load=>load(force)).catch(()=>{});
  import("/assets/js/notice-attention.js").then(m=>m.watchAttention(()=>refreshCounts(true)));
  if(currentPath.startsWith("/coaches/hub/")){
    void refreshCounts();
    import("/assets/js/notice-attention.js").then(m=>m.refreshOnReturn(()=>refreshCounts(true)));
  }
  function openDrawer() {
    void refreshCounts();
    body.classList.add("coach-shell-nav-open");
    menuToggle.setAttribute("aria-expanded", "true");
    menuToggle.setAttribute("aria-label", "Close Coach navigation");
    backdrop.hidden = false;
    drawer.querySelector("a")?.focus();
  }
  menuToggle.addEventListener("click", () => body.classList.contains("coach-shell-nav-open") ? closeDrawer() : openDrawer());
  backdrop.addEventListener("click", () => closeDrawer({ restoreFocus: true }));
  drawer.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => { if (window.innerWidth <= 900) closeDrawer(); }));
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && body.classList.contains("coach-shell-nav-open")) closeDrawer({ restoreFocus: true }); });
  window.addEventListener("resize", () => { if (window.innerWidth > 900) closeDrawer(); });
  if (themeToggle) themeToggle.addEventListener("click", () => setTheme(root.dataset.theme === "light" ? "dark" : "light"));
  languageToggles.forEach((button) => button.addEventListener("click", () => setLanguage(button.dataset.coachLanguage)));
  window.addEventListener("coach-shell-language-change", (event) => setLanguage(event.detail?.language));
  window.addEventListener("coach-shell-theme-change", (event) => setTheme(event.detail?.theme));
  const savedLanguage = localStorage.getItem("sandman-language") || localStorage.getItem("coachHubLanguage") || localStorage.getItem("lang");
  setLanguage(["es", "sp"].includes(savedLanguage) ? "es" : "en");
  const savedTheme = localStorage.getItem("sandman-theme") || localStorage.getItem("coachHubTheme");
  setTheme(["night", "dark"].includes(savedTheme) ? "dark" : "light");
  closeDrawer();
})();
