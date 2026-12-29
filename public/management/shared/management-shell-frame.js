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

const languageKeys = ["sandman-language", "sandman-public-lang", "sandman-athlete-language", "lang", "coachHubLanguage"];
const themeKey = "sandman-management-theme";
const spanish = new Map([
  ["Operations could not be loaded.", "No se pudieron cargar las operaciones."],
  ["Checking staff session...", "Verificando la sesión del personal…"],
  ["Loading admissions requests...", "Cargando solicitudes de admisión…"],
  ["Staff access required. Redirecting to login...", "Se requiere acceso de personal. Redirigiendo al inicio de sesión…"],
  ["Unable to load admissions requests.", "No se pudieron cargar las solicitudes de admisión."],
  ["Saving admissions request...", "Guardando la solicitud de admisión…"],
  ["Admissions request updated.", "Solicitud de admisión actualizada."],
  ["Unable to update this request.", "No se pudo actualizar esta solicitud."],
  ["Deleting admissions request...", "Eliminando la solicitud de admisión…"],
  ["Only an administrator can delete admissions requests.", "Solo un administrador puede eliminar solicitudes de admisión."],
  ["Unable to delete this request.", "No se pudo eliminar esta solicitud."],
  ["Loading appointments...", "Cargando citas…"],
  ["No active enrollment cases in this view.", "No hay expedientes de inscripción activos en esta vista."],
  ["Select an enrollment case to see the full story.", "Seleccione un expediente de inscripción para ver su historial."],
  ["No proposal history recorded.", "No hay historial registrado para esta propuesta."],
  ["History could not be loaded for this case.", "No se pudo cargar el historial de este expediente."],
  ["Loading history…", "Cargando historial…"],
  ["Next:", "Siguiente:"],
  ["Next action:", "Próxima acción:"],
  ["Enrollment case", "Expediente de inscripción"],
  ["Open Billing", "Abrir facturación"],
  ["Open Enrollment", "Abrir inscripción"],
  ["Open Proposals", "Abrir propuestas"],
  ["Historical payments received", "Pagos anteriores recibidos"],
  ["Recent history", "Historial reciente"],
  ["Balance to resolve:", "Saldo por resolver:"],
  ["Payment recorded.", "Pago registrado."],
  ["Payment is not complete.", "El pago está incompleto."],
  ["Digital enrollment handoff exists.", "Ya existe una derivación digital para la inscripción."],
  ["Intake has not been submitted.", "No se ha enviado el formulario de ingreso."],
  ["Loading operations…", "Cargando operaciones…"],
  ["Current location operations loaded.", "Se cargaron las operaciones de la sede actual."],
  ["Verifying Management access…", "Verificando el acceso de gestión…"],
  ["Loading pipeline cases…", "Cargando los expedientes de admisión…"],
  ["No locations are assigned to this Management profile.", "Este perfil de gestión no tiene sedes asignadas."],
  ["Unable to load pipeline history.", "No se pudo cargar el historial de admisiones."],
  ["Loading enrollment flow…", "Cargando el proceso de inscripción…"],
  ["Checking for returned Coach assessment…", "Buscando una evaluación devuelta por el entrenador…"],
  ["Select an athlete first.", "Seleccione primero a un deportista."],
  ["Complete every administrative resolution field.", "Complete todos los campos de la resolución administrativa."],
  ["Recording administrative inactivity resolution…", "Registrando la resolución administrativa sobre la inactividad…"],
  ["Loading…", "Cargando…"],
  ["Gray", "Gris"],
  ["White", "Blanco"],
  ["Yellow", "Amarillo"],
  ["Orange", "Naranja"],
  ["Green", "Verde"],
  ["Blue", "Azul"],
  ["Purple", "Morado"],
  ["Brown", "Marrón"],
  ["Black", "Negro"],
  ["Gray · Apprentice", "Gris · Apprentice"],
  ["In stock", "Disponible"],
  ["Low stock", "Existencias bajas"],
  ["No stock matches these filters.", "No hay existencias que coincidan con estos filtros."],
  ["No stock imported yet.", "Aún no se han importado existencias."],
  ["No inventory movements recorded.", "No hay movimientos de inventario registrados."],
  ["Start time must use 24-hour HH:MM format.", "Use el formato HH:MM de 24 horas para la hora de inicio."],
  ["End time must use 24-hour HH:MM format.", "Use el formato HH:MM de 24 horas para la hora de finalización."],
  ["End time must be later than start time.", "La hora de finalización debe ser posterior a la de inicio."],
  ["Category must be combat or fitness.", "La categoría debe ser combat o fitness."],
  ["Provider must be sandman or yesc.", "El proveedor debe ser sandman o yesc."],
  ["Keep the schedule notice within 300 characters.", "El aviso de horario debe tener un máximo de 300 caracteres."],
  ["Choose today or a future date.", "Elija la fecha de hoy o una fecha posterior."],
  ["Schedule notice updated in draft. Save or publish explicitly.", "Aviso actualizado en el borrador. Guárdelo o publíquelo para aplicar el cambio."],
  ["Edit", "Editar"],
  ["Remove", "Quitar"],
  ["Room", "Sala"],
  ["Opened", "Apertura"],
  ["Present", "Presentes"],
  ["Checked in", "Registrados"],
  ["Checked In", "Registrados"],
  ["Finalized Present", "Asistencia confirmada"],
  ["Removed / Corrected", "Eliminados o corregidos"],
  ["finalized", "finalizada"],
  ["pending review", "pendiente de revisión"],
  ["No check-ins recorded.", "No hay entradas registradas."],
  ["Not finalized yet.", "La asistencia aún no se ha confirmado."],
  ["No removals recorded.", "No hay bajas registradas."],
  ["No open practices at your location.", "No hay prácticas abiertas en su sede."],
  ["No attendance sessions are awaiting Coach review.", "No hay sesiones de asistencia pendientes de revisión por el entrenador."],
  ["No recent finalized attendance sessions.", "No hay sesiones de asistencia finalizadas recientemente."],
  ["No finalized attendance to report.", "No hay asistencia finalizada para el informe."],
  ["No discipline participation to report.", "No hay participación por disciplina para el informe."],
  ["No recent finalized sessions.", "No hay sesiones finalizadas recientemente."],
  ["Athlete ID or name", "ID o nombre del deportista"],
  ["Find Athlete", "Buscar deportista"],
  ["Searching existing athletes…", "Buscando deportistas registrados…"],
  ["No athlete found in your Management scope.", "No se encontró ningún deportista dentro de su ámbito de gestión."],
  ["Existing athlete found. Review Member Access below.", "Deportista encontrado. Revise el acceso de miembros a continuación."],
  ["Existing athlete selected. Review Member Access below.", "Deportista seleccionado. Revise el acceso de miembros a continuación."],
  ["Shirt Inventory", "Inventario de camisetas"],
  ["Operations · Physical Stock", "Operaciones · Existencias físicas"],
  ["Loading inventory…", "Cargando inventario…"],
  ["Shirts on hand", "Camisetas disponibles"],
  ["Youth shirts", "Camisetas juveniles"],
  ["Adult shirts", "Camisetas para adultos"],
  ["Low-stock variants", "Variantes con pocas existencias"],
  ["Stockroom", "Almacén"],
  ["Available shirts", "Camisetas disponibles"],
  ["Group", "Grupo"],
  ["All groups", "Todos los grupos"],
  ["Youth", "Juvenil"],
  ["Adult", "Adulto"],
  ["All colors", "Todos los colores"],
  ["Color / item", "Color / artículo"],
  ["Size", "Talla"],
  ["On hand", "Disponible"],
  ["Status", "Estado"],
  ["Audited stock movement", "Movimiento de inventario auditado"],
  ["Receive, issue or adjust shirts", "Recibir, entregar o ajustar camisetas"],
  ["Action", "Acción"],
  ["Received / purchased", "Recepción / compra"],
  ["Issued", "Entrega"],
  ["Returned", "Devolución"],
  ["Damaged / discarded", "Daño / descarte"],
  ["Count correction (+ or −)", "Corrección del recuento (+ o −)"],
  ["Age group", "Grupo de edad"],
  ["Quantity", "Cantidad"],
  ["Athlete ID", "ID del deportista"],
  ["(required to link to athlete)", "(obligatorio para vincular al deportista)"],
  ["Note / reason", "Nota / motivo"],
  ["Record movement", "Registrar movimiento"],
  ["Audit trail", "Registro de auditoría"],
  ["Recent movements", "Movimientos recientes"],
  ["When", "Fecha y hora"],
  ["Shirt", "Camiseta"],
  ["Athlete / note", "Deportista / nota"],
  ["Invalid quantity.", "Cantidad no válida."],
  ["Recording movement…", "Registrando movimiento…"],
  ["Importing opening stock…", "Importando inventario inicial…"],
  ["Opening stock was already imported.", "Ya se importó el inventario inicial."],
  ["Received stock increases inventory.", "Las recepciones aumentan las existencias."],
  ["Adds purchased or received shirts to available stock.", "Añade las camisetas compradas o recibidas a las existencias disponibles."],
  ["Subtracts shirts. Supply an existing athlete ID, or explain the operational issue.", "Descuenta camisetas. Indique el ID de un deportista registrado o explique el motivo operativo de la entrega."],
  ["Adds returned shirts; optionally link to an existing athlete.", "Añade camisetas devueltas. Puede vincularlas a un deportista registrado."],
  ["Subtracts unusable shirts and requires a reason.", "Descuenta camisetas inutilizables y requiere un motivo."],
  ["Adds or subtracts stock using a signed quantity; requires a reason.", "Suma o resta existencias según el signo de la cantidad. Se requiere un motivo."],
  ["Daily", "Diario"],
  ["Weekly", "Semanal"],
  ["All", "Todos"],
  ["Combat", "Combate"],
  ["Daily Schedule", "Horario diario"],
  ["Weekly Schedule", "Horario semanal"],
  ["Print Schedule", "Imprimir horario"],
  ["+ Add Class", "+ Añadir clase"],
  ["No schedule yet", "Aún no hay horario"],
  ["No schedule has been created for this location.", "No se ha creado un horario para esta sede."],
  ["Class", "Clase"],
  ["Category", "Categoría"],
  ["Provider", "Proveedor"],
  ["Time", "Hora"],
  ["Actions", "Acciones"],
  ["Schedule Notice", "Aviso de horario"],
  ["Save Draft", "Guardar borrador"],
  ["Preview", "Vista previa"],
  ["Publish", "Publicar"],
  ["Draft", "Borrador"],
  ["Unpublished", "Sin publicar"],
  ["Published copy loaded", "Versión publicada cargada"],
  ["Loading location schedule…", "Cargando el horario de la sede…"],
  ["Review this draft, then save or publish explicitly.", "Revise el borrador y elija guardar o publicar."],
  ["This location has no draft or published schedule.", "Esta sede no tiene borrador ni horario publicado."],
  ["Draft saved. Published audiences are unchanged.", "Borrador guardado. No cambió el público del horario publicado."],
  ["Published successfully. All schedule audiences now read this version.", "Publicado correctamente. Todos los destinatarios del horario ya ven esta versión."],
  ["Attendance Reports", "Informes de asistencia"],
  ["Attendance Visibility", "Consulta de asistencia"],
  ["Loading attendance…", "Cargando asistencia…"],
  ["Loading reports…", "Cargando informes…"],
  ["Attendance could not be loaded.", "No se pudo cargar la asistencia."],
  ["Reports could not be loaded.", "No se pudieron cargar los informes."],
  ["Pending Review", "Pendiente de revisión"],
  ["Open Practices", "Entrenamientos abiertos"],
  ["Finalized Sessions", "Sesiones finalizadas"],
  ["Recent Finalized Sessions", "Sesiones finalizadas recientes"],
  ["Participation", "Participación"],
  ["Total recorded attendances", "Total de asistencias registradas"],
  ["Attendance Totals", "Totales de asistencia"],
  ["Participation Breakdown", "Desglose de participación"],
  ["By Day", "Por día"],
  ["By Discipline", "Por disciplina"],
  ["History", "Historial"],

  ["No accessible reports on this page.", "No hay informes accesibles en esta página."],
  ["Report unavailable.", "Informe no disponible."],
  ["Assigned reports unavailable.", "Informes asignados no disponibles."],
  ["Message permanently deleted.", "Mensaje eliminado permanentemente."],
  ["The message could not be deleted.", "No se pudo eliminar el mensaje."],
  ["Paid", "Pagado"], ["Payment pending", "Pago pendiente"], ["Get Payment Link", "Obtener enlace de pago"],
  ["ACTIVE","ACTIVOS"], ["WAITING","EN ESPERA"], ["RESPONDED","RESPONDIDOS"], ["CLOSED","CERRADOS"],
  ["Unread","Sin leer"], ["open","abierta"], ["closed","cerrada"], ["resolved","resuelta"], ["email","correo electrónico"],
  ["Teen · Guardian visible","Adolescente · Visible para el tutor"],
  ["Private · Parent & Coach","Privada · Padres y entrenador"],
  ["Adult · Coach","Adulto · Entrenador"],
  ["Keep local questions and staff conversations moving.", "Dé seguimiento a las consultas locales y las conversaciones del personal."],
  ["Public and local academy messages.", "Mensajes del público y de la academia local."],
  ["Loading inbox activity…", "Cargando actividad de la bandeja de entrada…"],
  ["messages waiting", "mensajes pendientes"],
  ["Internal conversations and follow-through.", "Conversaciones internas y seguimiento."],
  ["Move families through the existing admissions process.", "Acompañe a las familias durante el proceso de admisión."],
  ["Review interest and route new inquiries.", "Revise el interés y derive nuevas consultas."],
  ["Loading admissions activity…", "Cargando actividad de admisiones…"],
  ["leads in scope", "contactos asignados"],
  ["Manage introductory visits and admissions decisions.", "Gestione las visitas iniciales y las decisiones de admisión."],
  ["Loading appointment activity…", "Cargando actividad de citas…"],
  ["upcoming", "próximas"],
  ["Review offers and the next approved step.", "Revise las ofertas y el siguiente paso aprobado."],
  ["Loading proposal activity…", "Cargando actividad de propuestas…"],
  ["active proposals", "propuestas activas"],
  ["Review intake and activate paid enrollments.", "Revise el ingreso y active las inscripciones pagadas."],
  ["Loading enrollment activity…", "Cargando actividad de inscripción…"],
  ["paid enrollments", "inscripciones pagadas"],
  ["See the current stage of each case.", "Consulte la etapa actual de cada caso."],
  ["Promotions", "Promociones"],
  ["Manage introductory offers and trial visits.", "Gestione las ofertas iniciales y las visitas de prueba."],
  ["Prepare membership pricing using approved policy.", "Prepare los precios de membresía según la política aprobada."],
  ["Find a case and resume its workflow.", "Busque un caso y reanude el proceso."],
  ["Support existing athletes and families.", "Apoye a los deportistas y familias actuales."],
  ["Manage Parent and Athlete account access.", "Gestione el acceso a cuentas de padres y deportistas."],
  ["Review verified experience and authorized corrections.", "Revise la experiencia verificada y las correcciones autorizadas."],
  ["Access official memberships and credentials.", "Acceda a las membresías y acreditaciones oficiales."],
  ["Keep the academy ready for training.", "Mantenga la academia preparada para los entrenamientos."],
  ["Manage classes, providers and locations.", "Gestione clases, proveedores y sedes."],
  ["Review events and provide authorized fallback support.", "Revise los eventos y preste el apoyo autorizado cuando se necesite."],
  ["See open, pending and finalized practices.", "Consulte entrenamientos abiertos, pendientes y finalizados."],
  ["Coordinate daily operations and exceptions.", "Coordine las operaciones diarias y las excepciones."],
  ["Manage shirt stock and movements.", "Gestione las existencias y los movimientos de camisetas."],
  ["Review finalized participation and attendance.", "Revise los registros finalizados de participación y asistencia."],
  ["Monitor payments and financial follow-through.", "Supervise pagos y seguimiento financiero."],
  ["Review payment activity and billing follow-through.", "Revise la actividad de pagos y el seguimiento de facturación."],

  ["Management Inbox", "Bandeja de entrada de Gestión"],
  ["Refresh", "Actualizar"],
  ["Local Communications", "Comunicaciones locales"],
  ["Messages", "Mensajes"],
  ["Review messages for your assigned academy locations.", "Revise los mensajes de las sedes de la academia que tiene asignadas."],
  ["Active", "Activos"],
  ["Waiting", "En espera"],
  ["Responded", "Respondidos"],
  ["Search", "Buscar"],
  ["Loading messages...", "Cargando mensajes…"],
  ["Messages could not be loaded.", "No se pudieron cargar los mensajes."],
  ["No messages in this view.", "No hay mensajes en esta vista."],
  ["Select a message to review.", "Seleccione un mensaje para revisarlo."],
  ["Message Detail", "Detalle del mensaje"],
  ["Contact", "Contacto"],
  ["Submitted", "Enviado"],
  ["Pending", "Pendiente"],
  ["Message", "Mensaje"],
  ["Pass Payment", "Pago del pase"],
  ["Attendance not confirmed", "Asistencia sin confirmar"],
  ["No payment started", "Pago sin iniciar"],
  ["Hosted Stripe checkout link", "Enlace de pago alojado en Stripe"],
  ["Open Payment Link", "Abrir enlace de pago"],
  ["Copy Link", "Copiar enlace"],
  ["Pass Actions", "Acciones del pase"],
  ["Confirm Attendance", "Confirmar asistencia"],
  ["Collect Payment", "Cobrar"],
  ["Response Draft", "Borrador de respuesta"],
  ["Editable response", "Respuesta editable"],
  ["Response Type", "Tipo de respuesta"],
  ["Select a response", "Seleccione una respuesta"],
  ["Copy Response", "Copiar respuesta"],
  ["Send Email", "Enviar correo"],
  ["Mark Responded", "Marcar como respondido"],
  ["Close / Archive", "Cerrar / Archivar"],
  ["More Options", "Más opciones"],
  ["Contact & Routing Details", "Datos de contacto y derivación"],
  ["Email", "Correo electrónico"],
  ["Phone", "Teléfono"],
  ["Organization", "Organización"],
  ["Location", "Sede"],
  ["Routing Stage", "Etapa de derivación"],
  ["Assignment", "Asignación"],
  ["Coach Input", "Opinión del entrenador"],
  ["Assign a coach only when coaching expertise is needed for the response.", "Asigne un entrenador solo si necesita su experiencia técnica para responder."],
  ["Coach", "Entrenador"],
  ["Select an active coach", "Seleccione un entrenador activo"],
  ["Management Notes", "Notas de Gestión"],
  ["Assign Coach", "Asignar entrenador"],
  ["Admin Guidance", "Orientación administrativa"],
  ["Need Help?", "¿Necesita ayuda?"],
  ["Use this when policy, system access, unusual billing, or another issue is outside local Management authority.", "Use esta opción si una cuestión de políticas, acceso, facturación excepcional u otro asunto excede la autoridad de la gestión local."],
  ["Request System Admin Guidance", "Solicitar orientación al administrador del sistema"],
  ["Advanced Actions", "Acciones avanzadas"],
  ["Danger Zone", "Zona de riesgo"],
  ["Permanently remove test messages, duplicates, or junk only. Old or completed conversations should use Close / Archive instead.", "Elimine permanentemente solo mensajes de prueba, duplicados o basura. Para conversaciones antiguas o terminadas, use Cerrar / Archivar."],
  ["Delete Message", "Eliminar mensaje"],
  ["Internal Operations", "Operaciones internas"],
  ["Select a message first.", "Seleccione primero un mensaje."],
  ["This message does not have an email address.", "Este mensaje no tiene dirección de correo electrónico."],
  ["Write a response before sending.", "Escriba una respuesta antes de enviarla."],
  ["The email could not be sent.", "No se pudo enviar el correo."],
  ["Marking message responded...", "Marcando el mensaje como respondido…"],
  ["Message marked responded by Management.", "Gestión marcó el mensaje como respondido."],
  ["The response status could not be saved.", "No se pudo guardar el estado de la respuesta."],
  ["Closing message...", "Cerrando el mensaje…"],
  ["Message closed and stored in Management Intelligence.", "Mensaje cerrado y guardado en Management Intelligence."],
  ["The message could not be closed.", "No se pudo cerrar el mensaje."],
  ["Deleting message...", "Eliminando el mensaje…"],
  ["Select a pass request first.", "Seleccione primero una solicitud de pase."],
  ["Preparing the secure payment link...", "Preparando el enlace de pago seguro…"],
  ["Payment link ready. The pass remains pending until Stripe confirms payment.", "Enlace de pago listo. El pase sigue pendiente hasta que Stripe confirme el pago."],
  ["The payment link could not be prepared.", "No se pudo preparar el enlace de pago."],
  ["Confirming attendance...", "Confirmando la asistencia…"],
  ["Attendance confirmed. Payment collection is now available.", "Asistencia confirmada. Ya puede cobrar."],
  ["Attendance could not be confirmed.", "No se pudo confirmar la asistencia."],
  ["Payment link copied.", "Enlace de pago copiado."],
  ["Copy was unavailable. The payment link is selected for manual copy.", "No se pudo copiar. El enlace de pago está seleccionado para copiarlo manualmente."],
  ["Requesting System Admin guidance...", "Solicitando orientación al administrador del sistema…"],
  ["System Admin guidance requested. Management still owns the response.", "Se solicitó orientación al administrador del sistema. Gestión sigue siendo responsable de responder."],
  ["System Admin guidance could not be requested.", "No se pudo solicitar orientación al administrador del sistema."],
  ["Select an active coach.", "Seleccione un entrenador activo."],
  ["Assigning coach...", "Asignando entrenador…"],
  ["Message assigned to the selected coach.", "Mensaje asignado al entrenador seleccionado."],
  ["Coach assignment could not be saved.", "No se pudo guardar la asignación del entrenador."],
  ["No suggested response is available to copy.", "No hay una respuesta sugerida para copiar."],
  ["Suggested response copied.", "Respuesta sugerida copiada."],
  ["Copy failed. The response has been selected for manual copy.", "No se pudo copiar. La respuesta está seleccionada para copiarla manualmente."],
  ["Management CC", "CC de gestión"],
  ["SANDMAN / COMMUNICATIONS", "SANDMAN / COMUNICACIONES"],
  ["Review conversations shared with Management. Public inquiries remain in the Management Inbox.", "Revise las conversaciones compartidas con Gestión. Las consultas públicas permanecen en la bandeja de entrada de Gestión."],
  ["Report a safety concern ↗", "Informar de un problema de seguridad ↗"],
  ["Reporting options are available even when messaging is closed or limited.", "Puede enviar informes incluso cuando la mensajería esté cerrada o limitada."],
  ["Loading conversations…", "Cargando conversaciones…"],
  ["Sign in to open conversations.", "Inicie sesión para abrir las conversaciones."],
  ["Conversation history", "Historial de conversaciones"],
  ["No conversations yet.", "Aún no hay conversaciones."],
  ["← Conversations", "← Conversaciones"],
  ["Management CC is active for new messages.", "La copia a Gestión está activa para los mensajes nuevos."],
  ["Continue by email", "Continuar por correo electrónico"],
  ["Resolved", "Resuelto"],
  ["Write a new email. History is never attached.", "Escriba un nuevo correo. Nunca se adjunta el historial."],
  ["Please try again.", "Vuelva a intentarlo."],
  ["SAFEGUARDING", "PROTECCIÓN"],
  ["Use a private screen. If you recognize a conflict, close the report and follow your external safeguarding procedure. Keep case details out of email and coaching messages.", "Use una pantalla privada. Si detecta un conflicto, cierre el informe y siga el procedimiento externo de protección. No incluya detalles del caso en correos ni en mensajes de entrenamiento."],
  ["Sign in with the assigned reviewer account.", "Inicie sesión con la cuenta de revisión asignada."],
  ["Load more", "Cargar más"],
  ["Close report", "Cerrar informe"],
  ["← Back to Member Access", "← Volver a Acceso de miembros"],
  ["Management Tools", "Herramientas de gestión"],
  ["Parent / Guardian Connection", "Conexión con padre, madre o tutor"],
  ["Connect a parent or guardian to an existing athlete profile when access is added after enrollment or activation.", "Vincule a un padre, madre o tutor con el perfil existente del deportista cuando se añada el acceso después de la inscripción o activación."],
  ["Athlete UID", "UID del deportista"],
  ["Parent / Guardian Email", "Correo del padre, madre o tutor"],
  ["Link Parent", "Vincular al padre, madre o tutor"],
  ["Quick Access", "Acceso rápido"],
  ["Open Athlete", "Abrir deportista"],
  ["Copy Athlete Link", "Copiar enlace del deportista"],
  ["Results", "Resultados"],
  ["Welcome home", "Bienvenido"],
  ["Management Workspace", "Área de gestión"],
  ["Keep your academy running.", "Mantenga su academia en marcha."],
  ["Review and respond", "Revisar y responder"],
  ["Open the message that needs attention. Handle local matters directly; use Coach Input only for coaching expertise and request System Admin guidance for policy, access, unusual billing or other matters outside local authority.", "Abra el mensaje pendiente. Resuelva directamente los asuntos locales. Solicite la opinión del entrenador solo para cuestiones técnicas y la orientación del administrador del sistema para políticas, acceso, facturación excepcional u otros asuntos que excedan su autoridad local."],
  ["Choose the right response", "Elegir la respuesta adecuada"],
  ["Send Email sends the draft; Mark Responded records a reply handled elsewhere. Close / Archive a resolved conversation rather than deleting its record.", "Enviar correo envía el borrador. Marcar como respondido registra una respuesta enviada por otro medio. Use Cerrar / Archivar para una conversación resuelta en lugar de eliminar su registro."],
  ["Keep the case in its owning workspace", "Gestionar cada caso en su área"],
  ["Inbox is for communication within assigned locations. Open the appropriate lead, appointment, proposal, billing, enrollment, member or XP workflow for actual changes.", "La bandeja de entrada sirve para comunicarse dentro de las sedes asignadas. Para realizar cambios, abra el proceso correspondiente de contactos, citas, propuestas, facturación, inscripción, miembros o XP."],
  ["Triage new interest", "Clasificar nuevas consultas"],
  ["Review the family, program interest and contact information. Follow up and normally schedule an Admissions Appointment.", "Revise los datos de la familia, el programa de interés y la información de contacto. Haga el seguimiento y, por lo general, programe una cita de admisión."],
  ["Route the next step", "Dirigir el siguiente paso"],
  ["Send normally scheduled families to Appointments. Use the approved Walk-In Enrollment path only when eligible; retain the admissions history when moving directly to pricing and proposal.", "Envíe a Citas a las familias con cita programada. Use la inscripción sin cita aprobada solo si corresponde. Conserve el historial de admisión al pasar directamente a precios y propuesta."],
  ["Respect roles", "Respetar las funciones"],
  ["Management owns lead triage. Coach handles requested technical evaluation only. Lead review does not finalize pricing, collect payment, complete Intake or award starting XP.", "Gestión clasifica los contactos. El entrenador solo realiza la evaluación técnica solicitada. Revisar un contacto no fija precios definitivos, cobra pagos, completa el ingreso ni concede XP iniciales."],
  ["Schedule a family visit", "Programar una visita familiar"],
  ["Review upcoming visits or select the lead, date, time and host. Send the appointment confirmation and coordinate Coach verification if prior experience needs assessment.", "Revise las próximas visitas o seleccione el contacto, la fecha, la hora y la persona que recibirá a la familia. Envíe la confirmación y coordine la verificación del entrenador si hay que evaluar experiencia previa."],
  ["After the visit", "Después de la visita"],
  ["Record the outcome in Admissions Decision. Eligible families continue to Prospect Builder and Proposals.", "Registre el resultado en Decisión de admisión. Las familias que cumplan los requisitos pasan al preparador de ofertas y a Propuestas."],
  ["Management owns scheduling, confirmation and admissions coordination. Families confirm attendance; Coaches own requested technical evaluation. This page does not approve offers, collect payment, complete Intake or set starting XP.", "Gestión programa, confirma y coordina las admisiones. Las familias confirman la asistencia y los entrenadores realizan las evaluaciones técnicas solicitadas. Aquí no se aprueban ofertas, cobran pagos, completan formularios de ingreso ni fijan XP iniciales."],
  ["Record the outcome", "Registrar el resultado"],
  ["Review the appointment, record the family’s enrollment decision and capture the approved Coach recommendation when applicable.", "Revise la cita, registre la decisión de inscripción de la familia e incluya la recomendación aprobada del entrenador cuando corresponda."],
  ["Choose the next step", "Elegir el siguiente paso"],
  ["Qualified families continue to Prospect Builder and Proposals. Keep cancellations, no-shows, reschedules and families not enrolling in the appropriate follow-up path.", "Las familias que cumplan los requisitos pasan al preparador de ofertas y a Propuestas. Mantenga las cancelaciones, ausencias, reprogramaciones y familias que no se inscriban en el seguimiento correspondiente."],
  ["Management records the authoritative admissions decision; the family states its decision and Coach provides technical recommendations. No payment, Intake or activation happens here.", "Gestión registra la decisión oficial de admisión. La familia comunica su decisión y el entrenador aporta recomendaciones técnicas. Aquí no se realizan pagos, trámites de ingreso ni activaciones."],
  ["Manage the issued proposal", "Gestionar la propuesta emitida"],
  ["Open the case at its current stage. Use the appropriate Review & Confirm path; correct the proposal only when the offer needs to change.", "Abra el caso en su etapa actual. Use la vía correspondiente de Revisión y confirmación. Corrija la propuesta solo si debe cambiar la oferta."],
  ["Follow payment and enrollment", "Seguir el pago y la inscripción"],
  ["The guardian reviews and confirms the locked terms personally through in-person or secure email Review & Confirm. Unpaid online arrangements go to Stripe; existing cash/check Paid-in-Full arrangements go to Management reconciliation without a second charge. Verified payment leads to Management-controlled Intake.", "El tutor revisa y confirma personalmente las condiciones bloqueadas, en persona o por correo seguro. Los acuerdos en línea pendientes de pago pasan a Stripe. Los ya pagados en su totalidad en efectivo o con cheque pasan a conciliación de Gestión sin un segundo cobro. Tras verificar el pago, Gestión controla el ingreso."],
  ["Respect authority", "Respetar las atribuciones"],
  ["Staff cannot confirm on the guardian’s behalf. Stripe verifies online payments; Management verifies historical cash/check deposits. Proposal acceptance, Review & Confirm, payment and Intake are separate; this page does not complete waiver, medical or emergency Intake, activate athletes or award starting XP.", "El personal no puede confirmar en nombre del tutor. Stripe verifica los pagos en línea y Gestión verifica los depósitos anteriores en efectivo o cheque. La aceptación, la revisión y confirmación, el pago y el ingreso son pasos separados. Aquí no se completan exenciones ni datos médicos o de emergencia, no se activan deportistas ni se otorgan XP iniciales."],
  ["Prepare the family offer", "Preparar la oferta familiar"],
  ["Review each athlete, choose approved training access, disciplines and billing term, then apply only approved adjustments. Check the price summary.", "Revise a cada deportista, elija el acceso a entrenamientos aprobado, las disciplinas y el plazo de facturación. Aplique solo los ajustes aprobados y compruebe el resumen de precios."],
  ["Issue through Proposals", "Continuar en Propuestas"],
  ["Send the prepared package to Proposals for issuance, acceptance, guardian Review & Confirm, checkout and payment.", "Envíe el paquete preparado a Propuestas para su emisión, aceptación, revisión y confirmación por el tutor, trámite de compra y pago."],
  ["Management owns membership configuration and approved pricing; Coach recommendations inform training access only. The family does not edit the locked offer here. No payment, waiver, medical Intake, activation or starting XP is completed here.", "Gestión configura la membresía y los precios aprobados. Las recomendaciones del entrenador solo orientan el acceso al entrenamiento. La familia no edita aquí la oferta bloqueada. Aquí no se realizan pagos, exenciones, ingresos médicos, activaciones ni asignaciones de XP iniciales."],
  ["Manage paid enrollment", "Gestionar la inscripción pagada"],
  ["Open the paid case, issue the correct Intake invitation, monitor delivery and submission, review the completed Intake and complete the authorized activation steps.", "Abra el caso pagado, emita la invitación de ingreso correcta, supervise la entrega y el envío de datos, revise el formulario completado y realice los pasos de activación autorizados."],
  ["After activation", "Después de la activación"],
  ["Continue to roster placement and any required Coach assessment. Management validates authoritative starting placement and XP where applicable.", "Continúe con la asignación al grupo y la evaluación del entrenador que corresponda. Gestión valida la ubicación inicial oficial y los XP cuando proceda."],
  ["Payment alone does not send Intake or activate an athlete. The family or adult athlete supplies Intake information and acknowledgments. Management owns issuance, review and activation; Coach owns technical assessment. No independent XP minting here.", "El pago por sí solo no envía la invitación de ingreso ni activa al deportista. La familia o el deportista adulto aporta los datos y reconocimientos de ingreso. Gestión emite, revisa y activa. El entrenador realiza la evaluación técnica. Aquí no se generan XP de forma independiente."],
  ["Review the case", "Revisar el caso"],
  ["Select a paid or active enrollment case to see its complete state and next unresolved handoff.", "Seleccione un caso de inscripción pagado o activo para ver su estado completo y el próximo paso pendiente."],
  ["Continue in the owning workspace", "Continuar en el área responsable"],
  ["Use the indicated next step rather than performing the same action twice. Stripe establishes Stripe payment state; approved Management cash recording establishes cash payment state.", "Siga el paso indicado para evitar repetir acciones. Stripe establece el estado de los pagos realizados por Stripe. El registro de efectivo aprobado de Gestión establece el estado de los pagos en efectivo."],
  ["Management controls Intake handoff, review and activation. Payment does not itself activate an athlete.", "Gestión controla la entrega y revisión del formulario de ingreso y la activación. El pago por sí solo no activa al deportista."],
  ["Find an existing member", "Buscar un miembro existente"],
  ["Search by Athlete ID or name. Review Parent and Athlete access, send or resend first-time access, record Parent approval for direct Athlete access under age 14 when required, or send recovery for an active account.", "Busque por identificador o nombre del deportista. Revise el acceso de padres y deportistas, envíe o reenvíe el primer acceso, registre cuando se requiera la aprobación parental para el acceso directo de menores de 14 años o envíe la recuperación de una cuenta activa."],
  ["Continue the access workflow", "Continuar el proceso de acceso"],
  ["The member uses the issued or recovered account. For a later guardian relationship, open Parent / Guardian Connection.", "El miembro usa la cuenta emitida o recuperada. Para vincular posteriormente a un tutor, abra Conexión con padre, madre o tutor."],
  ["Management administers existing account access; required Parent approval still controls direct Athlete access. Do not recreate enrollment, change pricing, billing, membership, progression, rank, XP or the athlete record here.", "Gestión administra el acceso a cuentas existentes. La aprobación parental exigida sigue siendo necesaria para el acceso directo del deportista. No repita la inscripción ni cambie aquí precios, facturación, membresía, progreso, rango, XP ni datos del deportista."],
  ["Locate a case", "Localizar un caso"],
  ["Search for the family or athlete, review the current stage and activity history.", "Busque a la familia o al deportista y revise la etapa actual y el historial de actividad."],
  ["Resume work", "Reanudar el trabajo"],
  ["Open the owning workspace when follow-up is needed: Leads, Appointments, Proposals, Billing, Enrollment or Member Access as appropriate.", "Para dar seguimiento, abra el área correspondiente de contactos potenciales, citas, propuestas, facturación, inscripción o acceso de miembros."],
  ["Read-only context", "Consulta de solo lectura"],
  ["Pipeline History reflects recorded lifecycle state. Perform changes only in the workspace authorized to make them.", "El historial de admisiones refleja las etapas registradas. Haga cambios únicamente en el área autorizada para ello."],
  ["Review promotional requests", "Revisar solicitudes promocionales"],
  ["Confirm the campaign or visit type, update status, respond and route a qualified family into formal admissions.", "Confirme la campaña o el tipo de visita, actualice el estado, responda y derive a la familia que cumpla los requisitos al proceso formal de admisión."],
  ["Continue formal admissions", "Continuar la admisión formal"],
  ["Use the appropriate Lead or Appointment path, then Admissions Decision, Prospect Builder, Proposal, Review & Confirm, payment and Enrollment as applicable.", "Siga la vía correspondiente de contacto o cita y, según proceda, la decisión de admisión, la preparación de la oferta, la propuesta, la revisión y confirmación, el pago y la inscripción."],
  ["Management owns review, response and routing. Promotional interest or status does not authorize proposal acceptance, payment, Intake, activation, roster placement or progression.", "Gestión revisa, responde y deriva las solicitudes. El interés o estado promocional no autoriza la aceptación de propuestas, pagos, ingreso, activación, asignación a un grupo ni progreso."],
  ["Review shared conversations", "Revisar conversaciones compartidas"],
  ["Open conversations shared with Management. Keep public inquiries in Management Inbox.", "Abra las conversaciones compartidas con Gestión. Mantenga las consultas públicas en la bandeja de entrada de Gestión."],
  ["Follow up appropriately", "Dar seguimiento adecuado"],
  ["Use the established communication path; use the reporting link when a safety concern needs reporting, even if messaging is closed or limited.", "Use el canal de comunicación establecido. Si debe informar de un problema de seguridad, use el enlace de informes aunque la mensajería esté cerrada o limitada."],
  ["Protect privacy", "Proteger la privacidad"],
  ["Review only conversations you are authorized to see; do not copy private details into unrelated messages.", "Revise solo las conversaciones autorizadas. No copie datos privados en mensajes ajenos al asunto."],
  ["Review assigned reports", "Revisar los informes asignados"],
  ["Use a private screen and sign in with your assigned reviewer account. Open only the reports assigned to you.", "Use una pantalla privada e inicie sesión con su cuenta de revisión asignada. Abra solo los informes que tenga asignados."],
  ["Close when necessary", "Cerrar cuando sea necesario"],
  ["If you recognize a conflict, close the report and follow your external safeguarding procedure.", "Si detecta un conflicto, cierre el informe y siga el procedimiento externo de protección."],
  ["Keep report details out of email and coaching messages. The existing assigned-reviewer access and reporting procedures still apply.", "No incluya detalles de informes en correos ni mensajes de entrenamiento. Siguen vigentes los procedimientos de acceso para revisores asignados y de notificación."],
  ["Review payment cases", "Revisar casos de pago"],
  ["Use Needs Action, Waiting, Paid / Ready and Closed. Open the appropriate case and follow the next billing step.", "Use Requiere atención, En espera, Pagado / Listo y Cerrado. Abra el caso correspondiente y siga el próximo paso de facturación."],
  ["Continue after verified payment", "Continuar tras verificar el pago"],
  ["Incomplete checkout stays in the Proposal or Billing workflow. Verified paid cases return to Management Enrollment for the controlled Intake handoff.", "Las compras incompletas permanecen en Propuestas o Facturación. Los casos con pago verificado vuelven a Inscripción de Gestión para el trámite controlado de ingreso."],
  ["Respect payment authority", "Respetar las atribuciones de pago"],
  ["Stripe or the approved payment-recording workflow establishes payment state. Do not manually substitute lifecycle stages, confirm for a family, activate an athlete or change account access or XP here.", "Stripe o el proceso aprobado de registro de pagos establece el estado del pago. No sustituya etapas manualmente, confirme por la familia, active deportistas ni cambie el acceso a cuentas o los XP aquí."],
  ["Manage the academy calendar", "Gestionar el calendario de la academia"],
  ["Select the authorized location and review classes, type, provider, day, time and availability. Edit only when a schedule change is needed.", "Seleccione la sede autorizada y revise las clases, tipo, proveedor, día, hora y disponibilidad. Edite solo si se necesita un cambio de horario."],
  ["Publish the current schedule", "Publicar el horario actual"],
  ["Use the existing draft and publish controls. The published schedule is the operational reference for staff and applicable athlete-facing views.", "Use los controles de borrador y publicación existentes. El horario publicado es la referencia operativa para el personal y las vistas aplicables de los deportistas."],
  ["Management owns schedule publication; Coaches and providers may supply class information and availability. Schedule does not record attendance, finalize competition plans, change membership or progression.", "Gestión publica el horario. Los entrenadores y proveedores pueden aportar información sobre clases y disponibilidad. El horario no registra asistencia, finaliza planes de competición ni cambia membresías o progreso."],
  ["Review upcoming events", "Revisar próximos eventos"],
  ["Review the authorized program schedule. Provide fallback support when needed; maintain event details, dates, sanction information and status using the existing editor.", "Revise el calendario autorizado del programa. Preste apoyo cuando sea necesario y mantenga los datos del evento, fechas, información de homologación y estado con el editor existente."],
  ["Publish only when appropriate", "Publicar solo cuando corresponda"],
  ["New events are drafts; saving does not change publication state. Use the existing publication workflow for the correct authorized schedule.", "Los eventos nuevos son borradores. Guardar no cambia su estado de publicación. Use el proceso de publicación existente para el calendario autorizado correcto."],
  ["Coach normally owns competition planning, readiness and technical entry decisions. Management has fallback authority for event maintenance and publication, not Coach technical decisions.", "El entrenador suele encargarse de los planes de competición, la preparación y las decisiones técnicas de participación. Gestión puede suplirlo en el mantenimiento y la publicación de eventos, pero no en decisiones técnicas."],
  ["Review practices", "Revisar entrenamientos"],
  ["Review open practices, sessions awaiting Coach review and finalized attendance for assigned locations.", "Revise los entrenamientos abiertos, las sesiones pendientes de revisión del entrenador y la asistencia finalizada de las sedes asignadas."],
  ["Follow up in the owning workflow", "Dar seguimiento en el proceso correspondiente"],
  ["Open or pending sessions continue through Coach attendance review. Finalized sessions become part of the attendance and reporting record.", "Las sesiones abiertas o pendientes continúan en la revisión de asistencia del entrenador. Las finalizadas pasan al registro de asistencia e informes."],
  ["Coaches own corrections and finalization; Management has location-scoped visibility and operational oversight. No independent XP award or adjustment here.", "Los entrenadores corrigen y finalizan la asistencia. Gestión tiene visibilidad y supervisión operativa de sus sedes. Aquí no se otorgan ni ajustan XP de forma independiente."],
  ["Coordinate daily operations", "Coordinar las operaciones diarias"],
  ["Review active practices, attendance exceptions, the location schedule and shirt stockroom.", "Revise los entrenamientos activos, las excepciones de asistencia, el horario de la sede y el almacén de camisetas."],
  ["Open the owning workspace", "Abrir el área responsable"],
  ["Use Attendance for practice follow-up, Schedule for class changes or Inventory for stock movements. Keep other work in its owning tool.", "Use Asistencia para dar seguimiento a entrenamientos, Horario para cambiar clases e Inventario para movimientos de existencias. Mantenga las demás tareas en sus herramientas correspondientes."],
  ["Management owns coordination and escalation, not overrides of attendance, schedule, billing, reports or athlete progression.", "Gestión coordina y eleva asuntos. No anula decisiones de asistencia, horarios, facturación, informes ni progreso de los deportistas."],
  ["Review stock", "Revisar existencias"],
  ["Filter existing shirts by age group, color and size. Review totals, low stock and recent movements.", "Filtre las camisetas por grupo de edad, color y talla. Revise los totales, las existencias bajas y los movimientos recientes."],
  ["Record a verified movement", "Registrar un movimiento verificado"],
  ["Use the existing receipt, issue, return, damage or count-correction workflow. Link an existing athlete ID only when appropriate. The opening count can be imported only once per location.", "Use el proceso existente de recepción, entrega, devolución, daño o corrección de recuento. Vincule un identificador de deportista existente solo cuando corresponda. El recuento inicial solo se puede importar una vez por sede."],
  ["Only authorized location inventory is managed here. Issuing a shirt never changes XP, stripes, rank, enrollment or billing.", "Aquí solo se gestiona el inventario de las sedes autorizadas. Entregar una camiseta nunca cambia los XP, las franjas, el rango, la inscripción ni la facturación."],
  ["Review attendance trends", "Revisar tendencias de asistencia"],
  ["Review finalized-session totals, participation, pending reviews, daily attendance patterns, disciplines and recent finalized sessions for assigned locations.", "Revise los totales de sesiones finalizadas, la participación, las revisiones pendientes, los patrones diarios de asistencia, las disciplinas y las sesiones finalizadas recientes de las sedes asignadas."],
  ["Follow up at the source", "Dar seguimiento en el origen"],
  ["Use trends to identify operational follow-up, then return to Coach attendance or the owning Management tool for a correction.", "Use las tendencias para detectar asuntos pendientes y vuelva a Asistencia del entrenador o a la herramienta de Gestión correspondiente para corregirlos."],
  ["Reports summarize recorded source data; do not use them as a second place to change underlying records.", "Los informes resumen los datos registrados en origen. No los use como un segundo lugar para modificar los registros originales."],
  ["Select an athlete and discipline", "Seleccionar deportista y disciplina"],
  ["Open a returned Coach experience assessment or find an existing athlete for a legitimate administrative XP correction. Confirm the exact athlete, discipline and appropriate form.", "Abra una evaluación de experiencia devuelta por el entrenador o busque a un deportista existente para una corrección administrativa legítima de XP. Confirme el deportista, la disciplina y el formulario exactos."],
  ["Review experience and corrections", "Revisar experiencia y correcciones"],
  ["Coach evaluates prior experience; Management approves or rejects recognition and records final placement. 1 Year: 200 XP now · 2 Years: 200 now + 200 held · 3+ Years: 300 now + 300 held. Use administrative corrections only for verified Delayed Onboarding, Downtime Recovery, Paper Reconciliation or Correction.", "El entrenador evalúa la experiencia previa. Gestión aprueba o rechaza el reconocimiento y registra la ubicación final. 1 año: 200 XP ahora · 2 años: 200 ahora + 200 en reserva · 3 años o más: 300 ahora + 300 en reserva. Use correcciones administrativas solo para casos verificados de incorporación tardía, recuperación por interrupción, conciliación de documentos en papel o corrección."],
  ["Management finalizes experience recognition and administrative corrections. Keep them separate from normal earned XP, testing, promotion, Strength, Honor and competition awards.", "Gestión finaliza el reconocimiento de experiencia y las correcciones administrativas. Manténgalos separados de los XP obtenidos normalmente, pruebas, ascensos y premios de Fuerza, Honor y competición."],
  ["Prepare approved pricing", "Preparar los precios aprobados"],
  ["Configure the family membership using the approved pricing catalog and adjustments. Review calculated amounts and the applicable payment arrangement.", "Configure la membresía familiar con el catálogo de precios y los ajustes aprobados. Revise los importes calculados y el acuerdo de pago aplicable."],
  ["Continue to the offer", "Continuar con la oferta"],
  ["Carry the finalized pricing into the relevant proposal or enrollment workflow. The family reviews the issued terms before payment through the existing Review & Confirm flow.", "Lleve el precio final al proceso de propuesta o inscripción correspondiente. La familia revisa las condiciones emitidas antes del pago mediante el proceso existente de Revisión y confirmación."],
  ["Management owns approved pricing and adjustments. Neither family nor Coach changes rates here. This tool does not collect payment, complete Intake, activate an athlete or change progression or XP.", "Gestión administra los precios y ajustes aprobados. Ni la familia ni el entrenador cambian tarifas aquí. Esta herramienta no cobra pagos, completa el ingreso, activa deportistas ni cambia el progreso o los XP."],
  ["Find official resources", "Buscar recursos oficiales"],
  ["Open or copy the appropriate governing-body link for an athlete or family’s membership, renewal, registration or credential needs.", "Abra o copie el enlace del organismo rector correspondiente para las necesidades de membresía, renovación, inscripción o acreditación del deportista o su familia."],
  ["Continue in the official system", "Continuar en el sistema oficial"],
  ["Complete the required action in the external system and return to the relevant Sandman workflow for follow-through.", "Complete la acción requerida en el sistema externo y vuelva al proceso correspondiente de Sandman para el seguimiento."],
  ["External bodies own their membership, credential and registration records. These links do not change Sandman billing, enrollment, roster status, rank, XP or progression.", "Los organismos externos gestionan sus registros de membresía, acreditación e inscripción. Estos enlaces no cambian la facturación, inscripción, pertenencia al grupo, rango, XP ni progreso en Sandman."],
  ["Find the existing case", "Buscar el caso existente"],
  ["Search the family, athlete or proposal ID within your authorized academy. Select the exact record and review verified payment and agreement evidence.", "Busque por familia, deportista o identificador de propuesta dentro de su academia autorizada. Seleccione el registro exacto y revise las pruebas verificadas de pago y acuerdo."],
  ["Resolve in the correct workflow", "Resolver en el proceso correcto"],
  ["Paid-in-Full recovery is read-only; continue to Enrollment without recording payment again. Only an unsigned eligible draft can use the existing historical cash/check allocation preview and audited save.", "La recuperación de pagos completos es de solo lectura. Continúe a Inscripción sin volver a registrar el pago. Solo un borrador elegible sin firma permite usar la vista previa de asignación histórica de efectivo o cheque y el guardado auditado."],
  ["Collected totals remain fixed; signed or paid proposals cannot be edited. Review the evidence and exact adjustment before saving. No new charge, receipt, or athlete activation here; agreement changes require family Review & Confirm.", "Los totales cobrados permanecen fijos. Las propuestas firmadas o pagadas no se pueden editar. Revise las pruebas y el ajuste exacto antes de guardar. Aquí no se generan nuevos cargos, recibos ni activaciones. Los cambios del acuerdo requieren revisión y confirmación de la familia."],
  ["Confirm the existing athlete", "Confirmar el deportista existente"],
  ["Enter the actual Athlete UID and verified Parent / Guardian email. Use the established staff-authorized linking workflow for an existing athlete after enrollment or activation.", "Introduzca el UID real del deportista y el correo verificado del padre, madre o tutor. Use el proceso de vinculación autorizado para el personal tras la inscripción o activación de un deportista existente."],
  ["Review the result", "Revisar el resultado"],
  ["Check the returned status. Use Open Athlete or Copy Athlete Link only for the correct athlete and authorized purpose, then return to Member Access as needed.", "Compruebe el estado devuelto. Use Abrir deportista o Copiar enlace del deportista solo para el deportista correcto y un fin autorizado. Después vuelva a Acceso de miembros si corresponde."],
  ["Protect access", "Proteger el acceso"],
  ["Confirm the relationship and scope before submitting; the existing staff authorization and guardian access safeguards remain in force. Linking or copying a link does not change the athlete’s identity, journey, progression, XP or enrollment.", "Confirme la relación y el alcance antes de enviar. Siguen vigentes la autorización del personal y las protecciones del acceso del tutor. Vincular o copiar un enlace no cambia la identidad, el recorrido, el progreso, los XP ni la inscripción del deportista."],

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
  const anchor = exit || shell.querySelector(".management-guide-slot");
  if (!anchor) return;
  let settings = shell.querySelector(".management-preferences");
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
    anchor.before(settings);
    const theme = settings.querySelector('[name="appearance"]');
    const language = settings.querySelector('[name="language"]');
    try {
      const saved = languageKeys.map(key => localStorage.getItem(key))
        .find(value => ["en", "es", "sp"].includes(value));
      language.value = saved === "es" || saved === "sp" ? "es" : "en";
      theme.value = ["dark", "night"].includes(localStorage.getItem("sandman-theme") || localStorage.getItem(themeKey)) ? "night" : "day";
    } catch { /* Keep usable defaults when storage is blocked. */ }
    settings.addEventListener("change", event => {
      try {
        if (event.target === theme) {
          localStorage.setItem(themeKey, theme.value);
          localStorage.setItem("sandman-theme", theme.value === "day" ? "light" : "dark");
        }
        if (event.target === language) {
          for (const key of languageKeys) localStorage.setItem(key, language.value);
        }
      } catch { /* Apply for this page only. */ }
      renderPreferences(shell, settings);
    });
  }
  renderPreferences(shell, settings);
}

// Only fixed template controls and application feedback. Never scan result rows or editable values.
const operationFeedback = "#appointmentCount,#flowVisibleCount,#pageStatus,#logisticsStatus,#competitionStatus,#historyStatus,#flowStatus,#experienceValidationStatus,#inactivityResolutionStatus,#paperReportStatus,#coachRecoveryStatus,#searchStatus,#inventoryStatus,#movementGuidance,#scheduleMessage,#scheduleViewLabel,#scheduleLocationStatus,#reportsStatus,#attendanceStatus";
const sessionLists = "#openSessions,#pendingSessions,#finalizedSessions";
const reportLists = "#dailyBreakdown,#disciplineBreakdown,#recentFinalized";
function operationalText(id, source) {
  let match;
  if (id === "historyStatus" && (match = /^(\d+) of (\d+) cases shown\.$/.exec(source))) {
    return `Expedientes mostrados: ${match[1]} de ${match[2]}.`;
  }
  if (id === "appointmentCount" && (match = /^(\d+) upcoming appointments?$/.exec(source))) {
    return match[1] === "1" ? "1 próxima cita" : `${match[1]} próximas citas`;
  }
  if (id === "flowVisibleCount" && (match = /^(\d+) records?$/.exec(source))) {
    return match[1] + (match[1] === "1" ? " registro" : " registros");
  }
  if (id === "flowStatus" && (match = /^(\d+) active enrollment cases loaded\.$/.exec(source))) {
    return `Expedientes de inscripción activos cargados: ${match[1]}.`;
  }
  if (id === "pageStatus" && (match = /^(\d+) admissions requests loaded\.$/.exec(source))) {
    return `Solicitudes de admisión cargadas: ${match[1]}.`;
  }
  if (id === "reportsStatus" && (match = /^(\d+) finalized sessions? included\.$/.exec(source))) {
    return match[1] === "1" ? "Se incluyó 1 sesión finalizada." : `Se incluyeron ${match[1]} sesiones finalizadas.`;
  }
  if (id === "attendanceStatus" && (match = /^(\d+) location-scoped attendance sessions? loaded\.$/.exec(source))) {
    return match[1] === "1" ? "Se cargó 1 sesión de asistencia de la sede." : `Se cargaron ${match[1]} sesiones de asistencia de la sede.`;
  }
  if (id === "searchStatus" && (match = /^(\d+) athletes found\. Select one\.$/.exec(source))) {
    return `Se encontraron ${match[1]} deportistas. Seleccione uno.`;
  }
  if (id === "inventoryStatus" && (match = /^Movement recorded\. Remaining: (\d+)$/.exec(source))) {
    return `Movimiento registrado. Existencias restantes: ${match[1]}`;
  }
  return spanish.get(source);
}
const originalLabels = new WeakMap();
function renderPreferences(shell, settings) {
  const lang = settings.querySelector('[name="language"]').value;
  const es = lang === "es";
  document.documentElement.dataset.managementTheme = settings.querySelector('[name="appearance"]').value;
  const drawer = shell.querySelector(".management-sidebar");
  settings.lang = lang;
  document.documentElement.dataset.managementLanguage = lang;
  const footer = shell.querySelector("[data-portal-stamp] span");
  if (footer && /^Sandman System™ · (Management Experience|Experiencia de gestión)$/.test(footer.textContent)) {
    footer.textContent = "Sandman System™ · " + (es ? "Experiencia de gestión" : "Management Experience");
  }
  if (drawer) drawer.lang = lang;
  drawer?.setAttribute("aria-label", es ? "Navegación de gestión" : "Management navigation");
  shell.querySelector("#menuToggleBtn")?.setAttribute("aria-label",
    es ? "Abrir navegación de gestión" : "Open management navigation");
  // Only owned static labels. Never translate identity, scope values or records.
  const labels = shell.querySelectorAll(`
    ${operationFeedback}, :is(#flowList,#flowDetail) :is(.flow-empty,.flow-next,.flow-actions a,.flow-metric span,.eyebrow,.flow-step-label,.flow-step small,.flow-history-disclosure summary,.flow-alert strong), #stockRows :is(td:first-child,td:nth-child(2),td:last-child),#movementRows td[colspan],:is(#filterColor,#movementColor) option,#scheduleRows .schedule-action-btn, :is(${sessionLists}) :is(.session-fact > span,.status-pill,.detail-panel h3,.detail-panel > p.muted,.empty-state),
    :is(${reportLists}) > .empty-state, #memberSearchForm :is(label,button),
    #movementForm :is(label,small,button), :is(#movementAction,#movementGroup,#filterGroup) option[value],
    #filterColor option[value=""], label:has(> :is(#filterGroup,#filterColor)),
    .management-page-content:has(#movementForm) :is(h1,h2,thead th,.eyebrow,article > span:first-child),
    .management-main:has(#scheduleLocation) :is(.schedule-filter,thead th,label[for="scheduleLocation"]),
    #printScheduleBtn,#addClassBtn,#scheduleNoticeBtn,#saveDraftBtn,#previewScheduleBtn,#publishScheduleBtn,
    #scheduleEmptyState > :is(h2,h3,p),#openHeading,#pendingHeading,#historyHeading,
    .management-page-content:has(#reportsStatus,#attendanceStatus,#memberSearchForm) h1,
    .management-page-content:has(#reportsStatus) :is(.metric-card > span,.report-panel > h2,.report-panel > .eyebrow),
    .portal-arrival h2,.workspace-heading > div:first-child :is(h2,p),.management-quick-tabs button,
    .management-quick-heading :is(h2,p),.management-quick-link-main :is(h3,p),.management-quick-metric span,
    .inbox-header :is(h1,.eyebrow,button),.inbox-layout :is(button:not(.message-item),label,dt,summary,.section-label,.management-action-label,.management-action-help),
    .inbox-layout .panel-heading :is(h2,.muted),.inbox-option .muted,#loadingState,#emptyState,#errorState,#detailEmpty,
    #detailStatus,#passPaymentPanel a,#passAttendanceStatus,#passPaymentStatus,#formStatus,
    .inbox-layout select option[value=""],.management-page-content > footer span,
    .cc-heading > :is(small,h1,p),.cc-safeguarding :is(p,a),#coachConversationStatus,[data-cc-label],
    .standalone-management > :is(small,h1,p),.standalone-management :is(#more,#close,#status),
    .standalone-management .card > :is(h1,h2,p),.standalone-management a[href="/management/members/"],
    #parentLinkForm :is(label,button),.standalone-management .card button,
    .sidebar-brand strong, .sidebar-nav .sidebar-link span, .sidebar-section-label,
    .management-preferences summary, .management-preferences label span,
    .management-preferences [name="appearance"] option, .management-home-scope summary,
    .management-home-scope .scope-title, #sidebarSignOutBtn, #signOutBtn,
    .management-header__identity h1, .management-page-guide summary span,
    .management-page-guide__section strong, .management-page-guide__section p`);
  for (const label of labels) {
    for (const node of label.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const current = node.data.trim();
      const last = originalLabels.get(node);
      const source = last && current === last.display ? last.source : current;
      const translation = operationalText(label.id, source.replace(/\s+/g, " "));
      if (!translation) continue;
      label.lang = lang;
      const next = es ? translation : source;
      originalLabels.set(node, {source, display:next});
      if (node.data.trim() !== next) node.data = next;
    }
  }
  for (const [selector, en, translated] of [
    ["#memberSearch", "F4_0001 or athlete name", "F4_0001 o nombre del deportista"],
    ["#movementAthlete", "Existing athlete ID", "ID de un deportista registrado"],
    ["#movementNote", "e.g. New shipment, athlete issue, damaged shirt", "Ej. nuevo envío, entrega a deportista, camiseta dañada"],
    ["#messageSearch", "Name, email, topic...", "Nombre, correo, tema…"],
    ['.inbox-layout textarea[placeholder]', "Add internal notes for the coach...", "Añada notas internas para el entrenador…"]
  ]) {
    const field = shell.querySelector(selector);
    if (field && [en, translated].includes(field.placeholder)) field.placeholder = es ? translated : en;
  }
  shell.querySelector(".inbox-views")?.setAttribute("aria-label", es ? "Vista de la bandeja de entrada" : "Inbox view");
  shell.querySelector(".portal-dismiss")?.setAttribute("aria-label", es ? "Cerrar menú" : "Close navigation");
}

const watched = new WeakSet();
function watchDisplay(shell) {
  if (watched.has(shell)) return;
  watched.add(shell);
  const observer = new MutationObserver(() => {
    const settings = shell.querySelector(".management-preferences");
    if (settings) renderPreferences(shell, settings);
  });
  for (const target of shell.querySelectorAll([operationFeedback, sessionLists, reportLists, "#flowList,#flowDetail,#stockRows,#movementRows,#filterColor,#movementColor,#scheduleRows"].join(",") + ",#detailStatus,#collectPassPaymentButton,#formStatus,#errorState,#passAttendanceStatus,#passPaymentStatus,#coachConversationStatus,#coachConversationList,#status,.inbox-layout select")) {
    observer.observe(target, {childList:true, characterData:true, subtree:true});
  }
}

function ensureManagementShellFrame() {
  // Standalone tools keep their own layout and access handlers. Never mount an
  // authenticated navigation shell on the shared safety review route.
  if (["/management/hub/messages.html", "/communications/safety-review.html",
       "/intake-management/parent-link-tool.html"].includes(location.pathname)) {
    const main = document.querySelector("main");
    if (!main) return;
    main.classList.add("standalone-management");
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = "/management/shared/standalone-display.css";
    document.head.append(style);
    mountPreferences(main);
    watchDisplay(main);
    return main;
  }
  ensureStyles();
  const activeArea = document.body.dataset.managementArea || areaForPath();
  const shell = document.querySelector(".management-shell");
  const frame = shell ? normalizeShell(shell, activeArea) : buildLegacyShell(activeArea);
  mountHeaderGuide(frame);
  mountPreferences(frame);
  watchDisplay(frame);
  return frame;
}

ensureManagementShellFrame();

export { NAV_GROUPS, areaForPath, ensureManagementShellFrame };
