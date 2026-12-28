const NAV_GROUPS = Object.freeze([
  ["Inbox", [
    ["inbox","Inbox","/management/inbox/"],
    ["management-cc","Management CC","/management/hub/messages.html"],
    ["assigned-safety","Assigned safety reports","/communications/safety-review.html"],
  ]],
  ["Admissions", [
    ["leads","Leads","/connect/leads/"],
    ["appointments","Appointments","/connect/appointments/"],
    ["proposals","Proposals","/connect/proposals/"],
    ["enrollment","Enrollment","/intake-management/"],
    ["enrollment-flow","Enrollment Flow","/management/enrollment-flow/"],
    ["promotions","Promotional Deals","/connect/admissions-requests/"],
    ["pricing","Pricing & Enrollment Setup","/management/pricing/"],
    ["pipeline-history","Pipeline History","/management/pipeline-history/"],
  ]],
  ["Members", [
    ["members","Member Access","/management/members/"],
    ["xp-management","XP Management","/management/xp-adjustments/"],
    ["membership-tools","Membership & Competition Tools","/management/membership-tools/"],
  ]],
  ["Operations", [
    ["schedule","Schedule","/management/schedule/"],
    ["competition","Competition Schedule","/management/competition/"],
    ["attendance","Attendance","/management/attendance/"],
    ["logistics","Logistics","/management/logistics/"],
    ["inventory","Inventory","/management/inventory/"],
    ["reports","Reports","/management/reports/"],
  ]],
  ["Billing", [
    ["billing","Billing","/management/billing/"],
  ]],
]);

function areaForPath(pathname = window.location.pathname) {
  return [
    ["/management/hub/messages.html", "management-cc"],
    ["/communications/safety-review.html", "assigned-safety"],
    ["/management/enrollment-flow/", "enrollment-flow"],
    ["/management/hub/", "home"],
    ["/connect/leads/", "leads"],
    ["/connect/appointments/", "appointments"],
    ["/connect/proposals/", "proposals"],
    ["/intake-management/", "enrollment"],
    ["/management/members/", "members"],
    ["/management/pipeline-history/", "pipeline-history"],
    ["/management/billing/", "billing"],
    ["/management/inbox/", "inbox"],
    ["/connect/admissions-requests/", "promotions"],
    ["/management/schedule/", "schedule"],
    ["/management/competition/", "competition"],
    ["/management/attendance/", "attendance"],
    ["/management/logistics/", "logistics"],
    ["/management/inventory/", "inventory"],
    ["/management/reports/", "reports"],
    ["/management/experience-validation/", "xp-management"],
    ["/management/xp-adjustments/", "xp-management"],
    ["/management/pricing/", "pricing"],
    ["/management/membership-tools/", "membership-tools"],
    ["/management/manual-edge-case-proposal/", "manual-edge-case-proposal"],
  ].find(([prefix]) => pathname.startsWith(prefix))?.[1] || "";
}

function navMarkup(activeArea) {
  if (activeArea === "manual-edge-case-proposal") activeArea = "billing";
  const homeActive = activeArea === "home";
  const groups = NAV_GROUPS.map(([label, links]) => {
    const items = links.map(([area, text, href, pending]) => {
      if (!href) {
        return `<span class="sidebar-link sidebar-link--pending"><span>${text}</span><small>${pending}</small></span>`;
      }
      const active = area === activeArea;
      return `<a class="sidebar-link${active ? " active" : ""}" href="${href}"${active ? ' aria-current="page"' : ""}><span>${text}</span></a>`;
    }).join("");
    return `<p class="sidebar-section-label">${label}</p>${items}`;
  }).join("");

  return `<a class="sidebar-link${homeActive ? " active" : ""}" href="/management/hub/"${homeActive ? ' aria-current="page"' : ""}><span>Management Home</span></a>${groups}`;
}

function sidebarMarkup(activeArea) {
  return `<aside id="managementSidebar" class="management-sidebar" aria-label="Management navigation">
    <div class="sidebar-brand"><p class="eyebrow">Sandman System</p><strong>Academy Management</strong></div>
    <nav class="sidebar-nav">${navMarkup(activeArea)}</nav>
    <div class="sidebar-footer"><button id="sidebarSignOutBtn" class="sidebar-signout" type="button">Sign Out</button></div>
  </aside><div id="sidebarBackdrop" class="sidebar-backdrop" hidden></div>`;
}

function headerMarkup() {
  return `<header class="management-header">
    <button id="menuToggleBtn" class="menu-toggle" type="button" aria-label="Open management navigation" aria-expanded="false" aria-controls="managementSidebar">☰</button>
    <div class="management-header__identity"><p class="eyebrow">Sandman System</p><h1>Academy Management</h1><p id="managementShellIdentity" class="identity">Verifying access...</p></div>
    <div class="header-actions"><button id="signOutBtn" class="button button-secondary" type="button">Sign Out</button></div>
  </header>`;
}

function ensureStyles() {
  if (document.querySelector('link[href="/management/hub/management.css"]')) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/management/hub/management.css";
  document.head.append(link);
}

function buildLegacyShell(activeArea) {
  const ignored = new Set(["SCRIPT", "STYLE", "LINK"]);
  const contentNodes = [...document.body.children].filter((node) =>
    !ignored.has(node.tagName)
  );

  const shell = document.createElement("div");
  shell.className = "management-shell";
  shell.innerHTML = `${sidebarMarkup(activeArea)}<section class="management-main">${headerMarkup()}<div class="management-page-content"></div></section>`;
  document.body.insertBefore(shell, document.body.querySelector("script"));
  const content = shell.querySelector(".management-page-content");
  contentNodes.forEach((node) => content.append(node));
  document.body.classList.add("management-shell-host");
  return shell;
}

function normalizeShell(shell, activeArea) {
  const sidebar = shell.querySelector(".management-sidebar");
  const nav = sidebar?.querySelector(".sidebar-nav");
  if (nav) nav.innerHTML = navMarkup(activeArea);
  return shell;
}

// A page's existing guide is the only header guide. Retain the original
// sign-out node for legacy handlers; hide it only when the drawer has its
// own sign-out control. Pages without a guide or drawer keep their fallback.
function mountHeaderGuide(shell) {
  const header = shell.querySelector(".management-main > .management-header");
  const actions = header?.querySelector(".header-actions");
  const headerSignOut = actions?.querySelector("#signOutBtn");
  const drawerSignOut = shell.querySelector(".management-sidebar #sidebarSignOutBtn");
  const slot = shell.querySelector(".management-guide-slot");
  const guide = slot?.querySelector("details.management-page-guide");
  const summary = guide?.querySelector("summary");
  if (!header || !actions || !headerSignOut || !drawerSignOut || !slot || !guide || !summary) return;
  if (slot.parentElement === actions) return;

  header.classList.add("management-header--guide");
  actions.classList.add("management-guide-header-actions");
  slot.classList.add("management-guide-slot--header");
  actions.append(slot);
  headerSignOut.hidden = true;

  guide.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && guide.open) {
      guide.open = false;
      summary.focus();
    }
  });
}

const languageKeys = ["sandman-language", "sandman-public-lang", "sandman-athlete-language", "lang"];
const themeKey = "sandman-management-theme";
const spanish = new Map([
  ["Settings", "Configuración"], ["Appearance", "Apariencia"], ["Language", "Idioma"],
  ["Day", "Día"], ["Night", "Noche"], ["Sign Out", "Cerrar sesión"],
  ["Management Home", "Inicio de gestión"], ["Academy Management", "Gestión de la academia"],
  ["Sandman Management", "Gestión de Sandman"], ["Guide", "Guía"],
  ["Inbox", "Bandeja de entrada"], ["Management CC", "CC de gestión"],
  ["Assigned safety reports", "Informes de seguridad asignados"],
  ["Admissions", "Admisiones"], ["Leads", "Contactos potenciales"],
  ["Appointments", "Citas"], ["Proposals", "Propuestas"], ["Enrollment", "Inscripción"],
  ["Enrollment Flow", "Proceso de inscripción"], ["Promotional Deals", "Ofertas promocionales"],
  ["Pricing & Enrollment Setup", "Configuración de precios e inscripciones"],
  ["Pipeline History", "Historial de admisiones"], ["Members", "Miembros"],
  ["Member Access", "Acceso de miembros"], ["XP Management", "Gestión de XP"],
  ["Membership & Competition Tools", "Herramientas de membresía y competición"],
  ["Operations", "Operaciones"], ["Schedule", "Horario"],
  ["Competition Schedule", "Calendario de competiciones"], ["Attendance", "Asistencia"],
  ["Logistics", "Logística"], ["Inventory", "Inventario"], ["Reports", "Informes"],
  ["Billing", "Facturación"], ["Assigned access", "Acceso asignado"],
  ["Locations", "Sedes"], ["Programs", "Programas"], ["Access", "Acceso"],
  ["Choose the workspace", "Elija el área de trabajo"],
  ["Use Inbox, Admissions, Members, Operations or Billing to open the work that needs attention in your assigned academy.",
   "Use Bandeja de entrada, Admisiones, Miembros, Operaciones o Facturación para atender las tareas pendientes de su academia asignada."],
  ["Follow the handoff", "Continúe el proceso"],
  ["Complete each action in the workspace that owns it; use the drawer for related tools.",
   "Complete cada acción en el área correspondiente. Abra el menú lateral para acceder a las herramientas relacionadas."],
  ["Stay within scope", "Respete los límites de su acceso"],
  ["Review assigned access in the drawer. Do not substitute dashboard information for operational approvals.",
   "Revise su acceso asignado en el menú lateral. La información del panel no sustituye las autorizaciones operativas."]
]);

function mountPreferences(shell) {
  const drawer = shell.querySelector(".management-sidebar");
  const exit = drawer?.querySelector("#sidebarSignOutBtn");
  if (!exit) return;
  let settings = drawer.querySelector(".management-preferences");
  if (!settings) {
    settings = document.createElement("details");
    settings.className = "management-preferences";
    settings.innerHTML = `<summary>Settings</summary>
      <label><span>Appearance</span><select name="appearance">
        <option value="day">Day</option><option value="night">Night</option>
      </select></label>
      <label><span>Language</span><select name="language">
        <option lang="en" value="en">English</option><option lang="es" value="es">Español</option>
      </select></label>`;
    exit.before(settings);
    const theme = settings.querySelector('[name="appearance"]');
    const language = settings.querySelector('[name="language"]');
    try {
      const saved = languageKeys.map(key => localStorage.getItem(key))
        .find(value => ["en", "es", "sp"].includes(value));
      language.value = saved === "es" || saved === "sp" ? "es" : "en";
      theme.value = localStorage.getItem(themeKey) === "night" ? "night" : "day";
    } catch { /* Keep usable defaults when storage is blocked. */ }
    settings.addEventListener("change", event => {
      try {
        if (event.target === theme) localStorage.setItem(themeKey, theme.value);
        if (event.target === language) {
          for (const key of languageKeys) localStorage.setItem(key, language.value);
        }
      } catch { /* Apply for this page only. */ }
      renderPreferences(shell, settings);
    });
  }
  renderPreferences(shell, settings);
}

const originalLabels = new WeakMap();
function renderPreferences(shell, settings) {
  const lang = settings.querySelector('[name="language"]').value;
  const es = lang === "es";
  document.documentElement.dataset.managementTheme = settings.querySelector('[name="appearance"]').value;
  const drawer = shell.querySelector(".management-sidebar");
  drawer.lang = lang;
  drawer.setAttribute("aria-label", es ? "Navegación de gestión" : "Management navigation");
  shell.querySelector("#menuToggleBtn")?.setAttribute("aria-label",
    es ? "Abrir navegación de gestión" : "Open management navigation");
  // Only owned static labels. Never translate identity, scope values or records.
  const labels = shell.querySelectorAll(`
    .sidebar-brand strong, .sidebar-nav .sidebar-link span, .sidebar-section-label,
    .management-preferences summary, .management-preferences label span,
    .management-preferences [name="appearance"] option, .management-home-scope summary,
    .management-home-scope .scope-title, #sidebarSignOutBtn, #signOutBtn,
    .management-header__identity h1, .management-page-guide summary span,
    .management-page-guide__section strong, .management-page-guide__section p`);
  for (const label of labels) {
    if (label.children.length) continue;
    const source = originalLabels.get(label) || label.textContent.trim();
    if (!spanish.has(source)) continue;
    originalLabels.set(label, source);
    label.lang = lang;
    label.textContent = es ? spanish.get(source) : source;
  }
}

function ensureManagementShellFrame() {
  ensureStyles();
  const activeArea = document.body.dataset.managementArea || areaForPath();
  const shell = document.querySelector(".management-shell");
  const frame = shell ? normalizeShell(shell, activeArea) : buildLegacyShell(activeArea);
  mountHeaderGuide(frame);
  mountPreferences(frame);
  return frame;
}

ensureManagementShellFrame();

export { NAV_GROUPS, areaForPath, ensureManagementShellFrame };
