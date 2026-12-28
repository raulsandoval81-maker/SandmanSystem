// Adapters own authentication, destinations, attention and open/close state.
// Keep their live nodes (including localized labels and count subscriptions).
export function mountFrame({role, header, row = header, toggle, drawer, host, footer, caption}) {
  if (!header || !toggle || !drawer || header.hasAttribute("data-portal-header")) return;
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "/assets/css/portal-frame.css";
  document.head.append(style);
  header.dataset.portalHeader = role;
  row.dataset.portalRow = "";
  toggle.dataset.portalToggle = "";
  drawer.dataset.portalDrawer = role;
  toggle.setAttribute("aria-controls", drawer.id);
  if (toggle.parentElement === row) row.prepend(toggle);

  // Existing Parent and Athlete close controls already have translated labels.
  const close = drawer.querySelector(".parent-drawer-close,.athlete-drawer-close");
  if (!close) {
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "portal-dismiss";
    dismiss.setAttribute("aria-label", "Close navigation");
    dismiss.textContent = "×";
    dismiss.addEventListener("click", () => {
      toggle.click();
      toggle.focus();
    });
    drawer.prepend(dismiss);
  }

  const stamp = footer || document.createElement("footer");
  if (!footer) host.append(stamp);
  const label = caption || document.createElement("span");
  if (!caption) label.textContent = "Sandman System™ · " + role + " Experience";
  const crest = document.createElement("img");
  crest.src = "/assets/img/brand/sandman-combat-shield-transparent.png";
  crest.alt = "";
  crest.width = 28;
  crest.height = 32;
  crest.loading = "lazy";
  stamp.dataset.portalStamp = "";
  stamp.replaceChildren(crest, label);
  bindDisplay(role, drawer, toggle, label);

  const opened = () => toggle.getAttribute("aria-expanded") === "true";
  const controls = () => [...drawer.querySelectorAll("a[href],button:enabled,summary,select:enabled,input:enabled")]
    .filter(node => node.tabIndex >= 0 && node.getClientRects().length);
  let wasOpen = opened();
  function synchronize() {
    const persistent = getComputedStyle(toggle).display === "none";
    if (persistent && opened()) toggle.click();
    drawer.toggleAttribute("data-persistent", persistent);
    drawer.inert = !persistent && !opened();
    if (opened() && !drawer.contains(document.activeElement)) controls()[0]?.focus();
    if (drawer.inert && (drawer.contains(document.activeElement) || document.activeElement === document.body) && wasOpen) toggle.focus();
    wasOpen = opened();
  }
  new MutationObserver(synchronize).observe(toggle, {attributes:true, attributeFilter:["aria-expanded"]});
  window.addEventListener("resize", synchronize);
  style.addEventListener("load", synchronize);
  synchronize();
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.key !== "Tab" || !opened()) return;
    const items = controls();
    const start = items[0], end = items.at(-1);
    if (!drawer.contains(document.activeElement) || document.activeElement === (event.shiftKey ? start : end)) {
      event.preventDefault();
      (event.shiftKey ? end : start)?.focus();
    }
  });
}

// Keep bilingual labels on the original controls so navigation, badges and focus survive.
const copy = {
  "System-level message review and routing": "Revisión y derivación de mensajes del sistema",
  "System Administration": "Administración del sistema",
  "Refresh Messages": "Actualizar mensajes",
  "New": "Nuevos",
  "Needs Routing": "Por derivar",
  "Assigned": "Asignados",
  "Waiting": "En espera",
  "Closed": "Cerrados",
  "Status": "Estado",
  "Active Messages": "Mensajes activos",
  "New / Admin Review": "Nuevos / Revisión administrativa",
  "Needs Management": "Requiere gestión",
  "Waiting for Response": "En espera de respuesta",
  "Responded": "Respondidos",
  "All Messages": "Todos los mensajes",
  "Search": "Buscar",
  "More filters": "Más filtros",
  "Topic": "Tema",
  "All Topics": "Todos los temas",
  "General Question": "Pregunta general",
  "Promotions": "Promociones",
  "Clinics Near Me": "Clínicas deportivas cercanas",
  "Traveling Clinic Request": "Solicitud de clínica deportiva itinerante",
  "Partnership": "Colaboración",
  "Other": "Otro",
  "Organization": "Organización",
  "All Organizations": "Todas las organizaciones",
  "Unassigned": "Sin asignar",
  "Other Organization": "Otra organización",
  "Location": "Sede",
  "All Locations": "Todas las sedes",
  "System Team": "Equipo del sistema",
  "Incoming": "Entrantes",
  "Message Queue": "Cola de mensajes",
  "Loading messages…": "Cargando mensajes…",
  "No messages match the current filters.": "No hay mensajes que coincidan con los filtros actuales.",
  "Reception could not load the message queue.": "Recepción no pudo cargar la cola de mensajes.",
  "Message Review": "Revisión del mensaje",
  "Select a Message": "Seleccione un mensaje",
  "Choose a message from the queue to review its details and routing information.": "Elija un mensaje de la cola para revisar sus detalles y su derivación.",
  "Submitted date": "Fecha de envío",
  "Message": "Mensaje",
  "Contact & routing details": "Datos de contacto y derivación",
  "Email": "Correo electrónico",
  "Phone": "Teléfono",
  "Preferred Organization": "Organización preferida",
  "Preferred Location": "Sede preferida",
  "Source": "Origen",
  "Admin Routing": "Derivación administrativa",
  "Assign the Request": "Asignar la solicitud",
  "Organization / Academy": "Organización / Academia",
  "Choose organization": "Seleccione una organización",
  "Choose location": "Seleccione una sede",
  "Location Manager": "Responsable de la sede",
  "Choose manager": "Seleccione un responsable",
  "Priority": "Prioridad",
  "High": "Alta",
  "Urgent": "Urgente",
  "Management Notes": "Notas de gestión",
  "Route to Manager": "Derivar al responsable",
  "Select a message before routing.": "Seleccione un mensaje antes de derivarlo.",
  "Choose an organization and location.": "Seleccione una organización y una sede.",
  "Saving routing…": "Guardando la derivación…",
  "Message routed to the selected manager.": "Mensaje derivado al responsable seleccionado.",
  "Message sent to the organization and location management queue.": "Mensaje enviado a la cola de gestión de la organización y la sede.",
  "Routing could not be saved. Check admin access and Firestore rules.": "No se pudo guardar la derivación. Compruebe el acceso administrativo y las reglas de Firestore.",
  "Read-only system view": "Vista del sistema de solo lectura",
  "Operational health by location": "Estado operativo por sede",
  "Review location health without entering Management or Coach workflows. This workspace does not perform operational writes.": "Revise el estado de cada sede sin entrar en los procesos de Gestión o del entrenador. Esta área no modifica datos operativos.",
  "Loading oversight summary…": "Cargando resumen de supervisión…",
  "Loading read-only oversight summary…": "Cargando resumen de supervisión de solo lectura…",
  "Admin oversight could not be loaded.": "No se pudo cargar la supervisión administrativa.",
  "Refresh": "Actualizar",
  "Review what needs Coach attention now, then complete the work inside the operation that owns it.": "Revise lo que requiere su atención y complete el trabajo en el área responsable.",
  "Live Coach Queue": "Cola del entrenador en tiempo real",
  "Verifying Coach access…": "Verificando el acceso del entrenador…",
  "Review": "Revisar",
  "Prioritize": "Priorizar",
  "Open Owning Workflow": "Abrir el proceso correspondiente",
  "Close the Work": "Finalizar la tarea",
  "Management": "Gestión",
  "Management Notice": "Aviso de gestión",
  "No assessment requests pending.": "No hay solicitudes de evaluación pendientes.",
  "Admissions handoffs, operational requests, and follow-up from Academy Management appear here.": "Aquí aparecen las derivaciones de admisión, las solicitudes operativas y el seguimiento de Gestión de la academia.",
  "Open Management Notice": "Abrir aviso de gestión",
  "Strength": "Fuerza",
  "Strength Review": "Revisión de fuerza",
  "pending Iron Room logs": "registros pendientes de Iron Room",
  "Open Strength": "Abrir Fuerza",
  "Honor Review": "Revisión de Honor",
  "Review pending Honor submissions using Coach judgment.": "Revise las entregas pendientes de Honor según su criterio como entrenador.",
  "Open Honor": "Abrir Honor",
  "Conditioning": "Acondicionamiento",
  "pending requests": "solicitudes pendientes",
  "Open Conditioning": "Abrir Acondicionamiento",
  "Progression": "Progreso",
  "Recognition": "Reconocimientos",
  "Open Certificate Queue": "Abrir cola de certificados",
  "Testing": "Pruebas",
  "Testing Readiness": "Preparación para las pruebas",
  "Testing Operations": "Gestión de pruebas",
  "Owning Operations": "Áreas responsables",
  "Move the Work": "Continuar las tareas",
  "Daily Operations identifies work. These operations own completion.": "Operaciones diarias identifica las tareas. Estas áreas se encargan de completarlas.",
  "Plan, run, finalize attendance, award verified Daily Grind XP, and close practice.": "Planifique y dirija el entrenamiento, finalice la asistencia, otorgue los XP verificados de Daily Grind y cierre la sesión.",
  "Athlete Tracking": "Seguimiento de deportistas",
  "Review deep athlete intelligence and move into athlete-specific Coach workflows.": "Consulte la información detallada de cada deportista y acceda a sus procesos de entrenamiento.",
  "Handle communication, logistics, culture, and team-wide development focus.": "Gestione la comunicación, la logística, la cultura y el desarrollo del equipo.",
  "Events": "Eventos",
  "Prepare, run, record, and close competition work.": "Prepare, dirija, registre y finalice las actividades de competición.",
  "Coach → Management": "Entrenador → Gestión",
  "Request Missing XP": "Solicitar XP pendientes",
  "Submit historical missed practice credit for Management review. No Coach XP awarded.": "Envíe créditos de entrenamientos anteriores sin registrar para su revisión por Gestión. No se otorgan XP del entrenador.",
  "Standalone Coach Entry": "Acceso independiente del entrenador",
  "Coach XP Tool": "Herramienta de XP del entrenador",
  "Open the original Daily Grind roster tool without starting or closing a Session Builder practice. Existing safeguards apply.": "Abra la lista original de Daily Grind sin iniciar ni cerrar una práctica de Session Builder. Se mantienen las protecciones existentes.",
  "Coach Communications": "Comunicaciones del entrenador",
  "Open family threads, broadcasts, announcements, and schedule references.": "Abra las conversaciones familiares, comunicaciones generales, anuncios y horarios.",
  "None pending": "Nada pendiente",
  "Count unavailable": "Recuento no disponible",

  "Settings":"Configuración","Language":"Idioma","Appearance":"Apariencia","Day":"Día","Night":"Noche",
  "Menu":"Menú","Sign Out":"Cerrar sesión","Sign out":"Cerrar sesión","Parent":"Padres",
  "Coach Menu":"Menú del entrenador","Coach Home":"Inicio del entrenador","Coach Operations":"Operaciones del entrenador",
  "Emergency Operations":"Emergencias","Daily Operations":"Operaciones diarias","Practice Operations":"Entrenamientos",
  "Competition Operations":"Competiciones","Athlete Operations":"Deportistas","Team Operations":"Equipo",
  "System Operations":"Sistema","Competition Plan":"Plan de competición","Weekend Clipboard":"Plan del fin de semana",
  "Communication":"Comunicación","Logistics":"Logística","Culture":"Cultura","Team Progress":"Progreso del equipo",
  "Current Work":"Tareas actuales","Checking count…":"Contando…","Training Day":"Día de entrenamiento",
  "Development":"Desarrollo","People":"Personas","Messages":"Mensajes","Bulletin":"Boletín",
  "Review today’s open work, alerts, approvals, and follow-ups.":"Revise las tareas pendientes, alertas, aprobaciones y seguimientos de hoy.",
  "Build the practice, take attendance, run the room, and close it out.":"Prepare el entrenamiento, registre la asistencia, dirija la sesión y ciérrela.",
  "Review athlete progress, assessments, skills, testing, and recognition.":"Revise el progreso, las evaluaciones, las habilidades, las pruebas y los reconocimientos de los deportistas.",
  "Handle communication, family context, culture, logistics, and team needs.":"Gestione la comunicación, el contexto familiar, la cultura, la logística y las necesidades del equipo.",
  "Your Journey":"Tu recorrido","My Progress":"Mi progreso","View Progress":"Ver progreso","Train":"Entrenar",
  "See your rank and progress.":"Consulta tu rango y tu progreso.","Open Arsenal":"Abrir Arsenal",
  "See your progress and recent awards.":"Consulta tu progreso y tus reconocimientos recientes.",
  "Find your Combat, Strength, and Honor activities.":"Encuentra tus actividades de Combate, Fuerza y Honor.",
  "Combat, Strength, and Honor training.":"Entrenamiento de Combate, Fuerza y Honor.",
  "From Your Coach":"De tu entrenador","Open Bulletin":"Abrir boletín","Measure":"Medir",
  "Read coach announcements and notices.":"Lee los anuncios y avisos de tu entrenador.",
  "Watch for movement in your standing.":"Consulta los cambios en tu posición.",
  "View Leaderboard":"Ver clasificación","Leaderboard":"Clasificación","Profile":"Perfil","Sign in":"Iniciar sesión",
  "Three Types of Competition":"Tres tipos de competición","Myself":"Yo","Teammates":"Compañeros","Team":"Equipo",
  "Do your best. Improve every day.":"Da lo mejor de ti. Mejora cada día.",
  "Help each other get better.":"Ayúdense a mejorar.","We compete together.":"Competimos juntos.",
  "Workspace":"Espacio de trabajo","Admin Home":"Inicio de administración","Command Center":"Centro de mando",
  "Governance & Access":"Gobernanza y acceso","Staff & Roles":"Personal y funciones",
  "Operations Oversight":"Supervisión de operaciones","Oversight":"Supervisión","Admin Oversight":"Supervisión administrativa",
  "Assigned safety reports":"Informes de seguridad asignados","Reception":"Recepción","System":"Sistema",
  "Progression Audit":"Auditoría de progreso","XP Master Log":"Registro general de XP","XP Adjustments":"Ajustes de XP",
  "Reference":"Referencia","Doctrine":"Doctrina","Documents":"Documentos","Overview":"Resumen",
  "Welcome home":"Bienvenido","System Integrity":"Integridad del sistema","System governance and oversight":"Gobernanza y supervisión del sistema",
  "Owner Infrastructure":"Infraestructura del propietario","Coordinate ecosystem delivery":"Coordinar las entregas del ecosistema",
  "Owner only":"Solo el propietario","Protect system access":"Proteger el acceso al sistema","Access Control":"Control de acceso",
  "Operational Health":"Estado operativo","Review system-level routing":"Revisar la asignación de solicitudes del sistema",
  "Inspect system integrity":"Examinar la integridad del sistema","Integrity":"Integridad","Audit":"Auditoría",
  "Controlled Intervention":"Intervención controlada","Governance guidance":"Orientación sobre gobernanza",
  "Policies & Templates":"Políticas y plantillas","Creed · Code · Goal · Mission":"Credo · Código · Objetivo · Misión",
  "Review access, route system-level work, inspect integrity, and open established Admin tools without changing academy operations.":"Revise el acceso, asigne tareas del sistema, compruebe su integridad y abra las herramientas administrativas sin modificar las operaciones de la academia.",
  "Review staff profiles and administer approved staff roles.":"Revise los perfiles del personal y gestione las funciones aprobadas.",
  "Track roadmaps, recovery work, releases, evidence, approvals and verified outcomes behind a backend-enforced owner boundary.":"Consulte planes, recuperaciones, versiones, evidencias, aprobaciones y resultados verificados con acceso reservado al propietario por el servidor.",
  "Inspect location-level inbox, pipeline, member, attendance, schedule, and staffing health without entering operational workflows.":"Revise la bandeja de entrada, las admisiones, los miembros, la asistencia, los horarios y el personal de cada sede sin intervenir en las operaciones.",
  "Review and route unresolved public messages requiring system oversight.":"Revise y derive los mensajes públicos pendientes que requieren supervisión del sistema.",
  "Inspect existing cooldown, XP, stripe, and tier integrity checks.":"Revise los controles de integridad de los periodos de espera, XP, franjas y niveles.",
  "Review the established read-only XP ledger and receipts.":"Consulte el registro de XP y los comprobantes en modo de solo lectura.",
  "Open the existing Admin correction lane for authorized reconciliation.":"Abra la herramienta administrativa de corrección para realizar conciliaciones autorizadas.",
  "Review the governance principles that define the Admin role.":"Consulte los principios de gobernanza que definen la función administrativa.",
  "Open the existing Admin policy, waiver, and reference documents.":"Abra los documentos de políticas, exenciones y referencia de Administración."
};

function bindDisplay(role, drawer, toggle, caption) {
  const keys = ["sandman-language", "sandman-public-lang", "sandman-athlete-language", "lang", "coachHubLanguage"];
  const root = document.documentElement;
  const names = {Coach:"entrenadores", Admin:"administración", Parent:"padres", Athlete:"deportistas", Management:"gestión"};
  let language = keys.map(key => localStorage.getItem(key)).find(value => ["en","es","sp"].includes(value));
  language = language === "sp" ? "es" : language || "en";
  const exit = drawer.querySelector(".admin-nav__signout");
  if (role === "Admin" && exit) {
    const panel = document.createElement("details");
    panel.className = "admin-display";
    panel.innerHTML = `<summary>Settings</summary>
      <label><span>Appearance</span><select name="appearance"><option value="light">Day</option><option value="dark">Night</option></select></label>
      <label><span>Language</span><select name="language"><option value="en" lang="en">English</option><option value="es" lang="es">Español</option></select></label>`;
    exit.before(panel);
    const appearance = panel.querySelector('[name="appearance"]');
    const locale = panel.querySelector('[name="language"]');
    locale.value = language;
    appearance.value = ["night","dark"].includes(localStorage.getItem("sandman-theme")) ? "dark" : "light";
    root.dataset.adminTheme = appearance.value;
    appearance.onchange = () => {
      root.dataset.adminTheme = appearance.value;
      localStorage.setItem("sandman-theme", appearance.value);
    };
    locale.onchange = () => {
      for (const key of keys) localStorage.setItem(key, locale.value);
      render(locale.value);
    };
  }
  const selectors = {
    Admin: ".admin-header :is(h1,.admin-eyebrow),.admin-menu-toggle span,.oversight-toolbar button,.reception-shell :is(.reception-header__description,.reception-eyebrow:not(#detailTopic),.reception-summary-card__label,label,dt,summary),.reception-header h1,.reception-panel-heading h2,.reception-detail-empty :is(h2,h3,p),#routeMessageButton,#refreshMessagesButton,#receptionLoadingState,#receptionEmptyState,#receptionErrorState,:is(#topicFilter,#statusFilter,#locationFilter,#organizationFilter,#routingPriority) option[value],.reception-routing-form option[value=''],.admin-nav-group :is(h2,a),.admin-display :is(summary,span,option),.admin-nav__signout,.admin-hero :is(h1,h2,p),.admin-quick-link-main :is(p,h3),.admin-section__heading :is(h2,p),[id^=admin-tab-],.admin-menu-toggle",
    Coach: ".daily-hero :is(p,h1,span),.daily-flow span,.priority-label,.priority-heading h2,.priority-card > p,.daily-panel header :is(h2,p),.operation-card :is(h3,p,span),.daily-page .action-link,.coach-shell__drawer-role,.coach-shell__nav-label,.coach-shell__nav-link,.coach-shell__context-nav a,.coach-shell__page-name,.family-priority-card :is(strong,p,span)",
    Athlete: ".athlete-journey-card :is(span,strong,p),.youth-home-culture :is(strong,p,h2,h3),.system-header .tab",
    Parent: ".parent-member-header a"
  };
  // Capture only template text nodes. Never walk a message, identity, roster, form value or legal document.
  const dynamic = role === "Admin" ? "#routingFormStatus,#oversightStatus" :
    role === "Coach" ? "[data-operation-status],.mini-list__empty" : "";
  const translated = new WeakMap();
  function refreshStatus(element) {
    if (element.children.length) return;
    const current = element.textContent.trim();
    const saved = translated.get(element);
    const en = saved && copy[saved] === current ? saved : current;
    if (!Object.hasOwn(copy,en)) return;
    translated.set(element,en);
    const next = language === "es" ? copy[en] : en;
    if (current !== next) element.textContent = next;
  }
  if (dynamic) {
    const observer = new MutationObserver(() => document.querySelectorAll(dynamic).forEach(refreshStatus));
    for (const target of document.querySelectorAll(dynamic + (role === "Coach" ? ",.daily-page .mini-list" : ""))) {
      observer.observe(target,{childList:true,subtree:true});
    }
  }
  const labels = [];
  if (selectors[role]) for (const element of document.querySelectorAll(selectors[role])) {
    for (const node of element.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const source = node.data.trim().replace(/\s+/g," ");
      if (Object.hasOwn(copy, source)) labels.push({node, source, original:node.data});
    }
  }
  const originalCaption = caption.textContent;
  const originalMenu = toggle.getAttribute("aria-label");
  const close = drawer.querySelector(".portal-dismiss,.parent-drawer-close,.athlete-drawer-close");
  const originalClose = close?.getAttribute("aria-label");
  function render(lang) {
    language = lang;
    const es = lang === "es";
    if (dynamic) document.querySelectorAll(dynamic).forEach(refreshStatus);
    if (role === "Admin") {
      for (const [id,en,spanish] of [
        ["messageSearch","Name, email, topic, or message","Nombre, correo, tema o mensaje"],
        ["managementNotes","Add internal routing notes","Añada notas internas de derivación"]
      ]) {
        const field = document.querySelector(".reception-shell #"+id);
        if (field) field.placeholder = es ? spanish : en;
      }
    }
    if (role === "Admin") root.lang = lang;
    drawer.lang = lang;
    drawer.querySelector("nav")?.setAttribute("lang", lang);
    for (const {node,source,original} of labels) {
      if (node.data !== original && node.data.trim() !== copy[source]) continue;
      node.data = es ? original.replace(original.trim(), () => copy[source]) : original;
    }
    if (originalCaption.startsWith("Sandman System™ · ")) {
      caption.textContent = es ? "Sandman System™ · Experiencia de " + names[role] : originalCaption;
    }
    if (originalMenu) toggle.setAttribute("aria-label", es ? "Menú de " + names[role] : originalMenu);
    if (originalClose) close.setAttribute("aria-label", es ? "Cerrar menú" : originalClose);
  }
  render(language);
  if (role === "Coach" || role === "Athlete") {
    document.addEventListener(role.toLowerCase()+":display-language", event => render(event.detail));
  }
  if (role === "Parent") window.addEventListener("parent:language-change", event => render(event.detail.language));
}
