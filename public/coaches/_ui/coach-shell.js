(() => {
  "use strict";
  const root = document.documentElement;
  const body = document.body;
  const content = document.querySelector("[data-coach-shell-content]");
  if (!content || document.querySelector(".coach-shell")) return;

  const currentPath = window.location.pathname.replace(/\/index\.html$/, "/");
  const operationRoutes = [
    ["today", ["/coaches/today/", "/coaches/ceremonies/certificates/queue.html", "/coaches/command-center/", "/coaches/dashboard/"]],
    ["competition", ["/coaches/competition/", "/coaches/competition-schedule/", "/coaches/execution/arena-flow/", "/coaches/live/", "/coaches/arena-xp/", "/coaches/tools/coaches-event-log.html"]],
    ["practice", ["/coaches/practice/", "/coaches/execution/", "/coaches/attendance/", "/coaches/daily-xp/", "/coaches/conditioning/"]],
    ["athletes", ["/coaches/athletes/", "/coaches/xp/", "/coaches/lanes/", "/coaches/roster/", "/coaches/assessments/", "/coaches/skill-check/", "/coaches/progression/", "/coaches/testing/", "/coaches/testing-history/", "/coaches/recognition/"]],
    ["team", ["/coaches/team/", "/communications/coach/", "/coaches/support/"]],
    ["emergency", ["/coaches/safety/"]],
    ["system", ["/coaches/cards/", "/coaches/curriculum/", "/coaches/system/", "/coaches/xp-recovery/", "/coaches/academy-xp-reconciliation/", "/coaches/schedule/", "/coaches/profiles/", "/coaches/forms/", "/coaches/notes/", "/coaches/tools/"]],
    ["settings", ["/coaches/settings/"]],
  ];
  const routeArea = operationRoutes.find(([, routes]) => routes.some((route) => currentPath === route || currentPath.startsWith(route)))?.[0] || "";
  const activeArea = (currentPath === "/coaches/" ? "system" : routeArea) || body.dataset.coachArea || "";
  const bilingual = body.hasAttribute("data-coach-bilingual");
  const home = currentPath === "/coaches/hub/";
  // Static route labels only, never copy athlete details or dynamic content into chrome.
  const normalizeTitle = value => String(value || "").replace(/\s+/g, " ").trim();
  const declaredTitle = normalizeTitle(body.dataset.coachPage);
  const pageTitle = declaredTitle || normalizeTitle(document.title.split(/\s*[|–—]\s*/)[0]) || "Coach Tools";
  const primaryHeading = content.querySelector("h1");
  const navGroups = [
    { links: [["Coach Home", "/coaches/hub/", "home"]] },
    { label: "Coach Operations", links: [["Daily Operations", "/coaches/today/", "today"], ["Practice Operations", "/coaches/practice/", "practice"], ["Competition Operations", "/coaches/competition/", "competition"], ["Athlete Operations", "/coaches/athletes/", "athletes"], ["Team Operations", "/coaches/team/", "team"], ["Emergency Operations", "/coaches/safety/", "emergency"]]},
    { label: "Coach Resources", links: [["System Operations", "/coaches/system/", "system"]]},
  ];
  // Practice is one guided lifecycle. Internal stages are intentionally not
  // exposed as free-standing navigation destinations.
  const practiceLinks = [];
  const declaredContext = String(body.dataset.coachContext || "").trim();
  const routeContext = practiceLinks.find(([, href]) => currentPath === href || currentPath.startsWith(href))?.[2] || "";
  const activePracticeContext = declaredContext || routeContext;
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
      <header class="coach-shell__header"><div class="coach-shell__header-inner"><div class="coach-shell__header-left"><button id="coachShellMenuToggle" class="coach-shell__menu-toggle" type="button" aria-label="Open Coach navigation" aria-expanded="false" aria-controls="coachShellDrawer">☰</button></div><div class="coach-shell__header-center"><a class="coach-shell__brand" href="/coaches/hub/">Sandman Coach</a><div class="coach-shell__page-name"></div></div><div class="coach-shell__header-right"></div></div><div class="coach-shell__header-line"></div></header>
      ${activeArea === "practice" && practiceLinks.length ? `<div class="coach-shell__context-nav-wrap"><nav class="coach-shell__context-nav" aria-label="Practice tools">${practiceLinks.map(([label, href, context]) => { const active = context === activePracticeContext; return `<a class="coach-shell__context-link${active ? " is-active" : ""}" href="${href}"${active ? ' aria-current="page"' : ""}>${label}</a>`; }).join("")}</nav></div>` : ""}
      <div class="coach-shell__main"></div>
    </div>`;
  content.replaceWith(shell);
  shell.querySelector(".coach-shell__main").append(content);
  shell.querySelector(".coach-shell__page-name").textContent = home ? "Combat · Strength · Honor" : pageTitle;
  if (!home && primaryHeading && declaredTitle &&
      normalizeTitle(primaryHeading.textContent) === declaredTitle &&
      !primaryHeading.querySelector("a,button,input,select")) {
    // Keep the semantic H1 intact for assistive technology and print.
    primaryHeading.classList.add("coach-shell__promoted-heading");
    const block = primaryHeading.closest("header, .hero, .operations-hero");
    if (block && block !== content && block.matches(".comms-heading,.daily-hero,.operations-hero,.team-operations-hero,.hero,.practice-heading,.competition-heading,.safety-heading")) {
      block.classList.add("coach-shell__compact-heading-block");
      if (block.children.length === 1 && block.firstElementChild === primaryHeading)
        block.classList.add("coach-shell__title-only-block");
    }
  }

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
    localStorage.setItem("coachHubLanguage", selected);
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
    <div class="coach-shell__nav-label">Communications</div>
    <a class="coach-shell__nav-link" href="/communications/coach/hub.html" data-member-alert="messages">Conversation · Messaging</a>
    <a class="coach-shell__nav-link" href="/communications/coach/broadcast.html">Broadcast · Announcements</a>
    <a class="coach-shell__nav-link" href="/communications/coach/announcements-feed.html" data-member-alert="bulletin">Bulletin · Post</a>
    <a class="coach-shell__nav-link" href="/coaches/support/">Support Request</a>`);
  const currentLink = [...nav.querySelectorAll("a")].find(link => link.pathname === currentPath && (link.hasAttribute("data-member-alert") || link.pathname === "/communications/coach/broadcast.html" || link.pathname === "/coaches/support/"));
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
  if(currentPath.startsWith("/coaches/hub/") || currentPath === "/coaches/today/" || currentPath === "/coaches/team/"){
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
  if (bilingual) setLanguage(localStorage.getItem("coachHubLanguage") === "es" ? "es" : "en");
  const savedTheme = localStorage.getItem("coachHubTheme");
  setTheme(savedTheme === "dark" ? "dark" : "light");
  closeDrawer();
})();
