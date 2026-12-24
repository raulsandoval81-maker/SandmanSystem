// Presentation only. Inputs have already passed the existing member schedule access checks.
import { prepareMemberCompetitionEvents, competitionCalendarDays, zonedEventAnchor } from "./competition-events.js";

const DAY = 86400000;
const formatDate = value => {
  const raw = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw || "Date pending";
  const date = new Date(raw + "T00:00:00Z");
  return Number.isNaN(date.getTime()) ? raw : new Intl.DateTimeFormat("en-US", {month:"short",day:"numeric",timeZone:"UTC"}).format(date);
};
export function compactDateRange(start, end) {
  return formatDate(start) + (end && end !== start ? " – " + formatDate(end) : "");
}
export function compactClockParts(event, now = new Date()) {
  const days = competitionCalendarDays(event, now);
  if (!Number.isFinite(days)) return [];
  if (days < 0) return [{value:"In progress",unit:""}];
  if (days >= 60) return [{value:days,unit:"days"}];
  const ms = Math.max(0, zonedEventAnchor(event).getTime() - now.getTime());
  if (!Number.isFinite(ms)) return [{value:days,unit:"days"}];
  if (days === 0 && !ms) return [{value:"Today",unit:""}];
  const d = Math.floor(ms / DAY);
  const h = Math.floor(ms % DAY / 3600000);
  const m = Math.floor(ms % 3600000 / 60000);
  return [...(d ? [{value:d,unit:"days"}] : []), {value:h,unit:"hours"}, ...(days < 30 ? [{value:m,unit:"minutes"}] : [])];
}
export function compactCountdown(event, now = new Date()) {
  const parts = compactClockParts(event, now);
  if (parts.length === 1) return parts[0].value + (parts[0].unit ? " " + parts[0].unit : "");
  return parts.map(part => part.value + part.unit[0]).join(" ");
}
function compactClockMarkup(event, now, esc) {
  return compactClockParts(event, now).map(part => `<span class="compact-clock-tile${part.unit ? "" : " compact-clock-status"}"><strong>${esc(part.value)}</strong>${part.unit ? "<small>" + esc({days:"DAYS",hours:"HRS",minutes:"MIN"}[part.unit]) + "</small>" : ""}</span>`).join("");
}
const dateKey = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : "9999-99-99";
const order = (a,b) => dateKey(a.date).localeCompare(dateKey(b.date));
export function compactScheduleLists(matched, review, academy, now = new Date(), zone = "America/Los_Angeles") {
  const competition = (events, needsReview) => prepareMemberCompetitionEvents(events, now).map(event => ({
    event, date:event.startDate, kind:"competition", needsReview
  }));
  const confirmed = competition(matched, false);
  const uncertain = competition(review, true);
  const today = new Intl.DateTimeFormat("en-CA", {timeZone:zone, year:"numeric", month:"2-digit", day:"2-digit"}).format(now);
  const other = (academy || []).filter(event => dateKey(event.date) >= today)
    .map(event => ({event,date:event.date,kind:"academy",needsReview:false})).sort(order);
  // Undated academy notices remain accessible but do not displace known upcoming dates.
  const eligible = [...confirmed, ...uncertain, ...other.filter(item => dateKey(item.date) !== "9999-99-99")].sort(order);
  const highlighted = eligible.slice(0,2);
  return {
    highlighted,
    competitions:[...confirmed, ...uncertain].filter(item => !highlighted.includes(item)).sort(order),
    academy:other.filter(item => !highlighted.includes(item))
  };
}
const safeUrl = value => {
  try {
    const url = new URL(String(value || ""), window.location.origin);
    return value && /^(https?):$/.test(url.protocol) ? url.href : "";
  } catch { return ""; }
};
function organization(event) {
  if (event.stage1CompetitionReview) return event.stage1CompetitionReview.organization || "ORG UNKNOWN";
  if (event.sanctionCard) return event.sanctionCard;
  const note = String(event.sanctionNote || "").toUpperCase();
  return ["SCWAY","USAW","AAU","RMN"].find(name => note.includes(name)) ||
    (String(event.name || "").toUpperCase().includes("RMN") ? "RMN" : "ORG UNKNOWN");
}
function status(item) {
  const review = item.event.stage1CompetitionReview;
  if (review?.match === "spectator") return "Spectator only";
  if (review?.match === "planning") return "Coach planning";
  return item.needsReview ? "Age/grade eligibility to confirm" : "Published";
}
function competitionRow(item, esc, now) {
  const e = item.event, review = e.stage1CompetitionReview;
  const groups = Array.isArray(review?.groups) ? review.groups : Array.isArray(e.ageGroups) ? e.ageGroups : [];
  const url = !item.needsReview ? safeUrl(e.registrationUrl) : "";
  const plan = e.stage2CompetitionPlan;
  const level = {developmental:"Developmental",open:"Open",advanced:"Advanced"}[plan?.level] || "";
  const invitation = plan?.invited ? (plan.audience === "elite" ? "Elite invitation" : "Coach-selected invitation") : "";
  const planLabel = [level, invitation].filter(Boolean).join(" · ");
  const identity = [compactDateRange(e.startDate,e.endDate), e.locationName || "Location pending", organization(e)].map(esc).join(" · ");
  return `<details class="compact-event-row${item.needsReview ? " compact-event-review" : ""}">
    <summary><span class="compact-event-identity"><strong>${esc(e.name || "Competition")}</strong><span>${identity}</span><span class="compact-event-status">${esc([status(item),planLabel].filter(Boolean).join(" · "))}</span></span><span class="compact-event-side"><span class="compact-countdown" role="group" aria-label="${esc(compactCountdown(e, now))}">${compactClockMarkup(e, now, esc)}</span><span class="compact-chevron" aria-hidden="true">⌄</span></span></summary>
    <div class="compact-event-detail"><p>${groups.length ? "Divisions: " + esc(groups.join(" · ")) : "Age groups not confirmed."}</p>${review?.note ? "<p>" + esc(review.note) + "</p>" : ""}${e.sanctionNote ? "<p>" + esc(e.sanctionNote) + "</p>" : ""}${item.needsReview ? "<p>Check organizer age/grade eligibility with your coach before registering. Weight class is a separate decision.</p>" : url ? '<a class="member-competition-action" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Registration / Details</a>' : "<p>Registration link pending.</p>"}</div>
  </details>`;
}
function academyRow(item, esc) {
  const e = item.event;
  return `<details class="compact-event-row"><summary><span class="compact-event-identity"><strong>${esc(e.title || "Academy event")}</strong><span>${esc(formatDate(e.date))}${e.location ? " · " + esc(e.location) : ""}</span></span><span class="compact-chevron" aria-hidden="true">⌄</span></summary><div class="compact-event-detail"><p>${esc(e.details || "See your coach for details.")}</p></div></details>`;
}
const timers = new WeakMap();
export function renderCompactSchedule(upcoming, competitions, legacy, matched, review, academy, esc, zone) {
  const now = new Date();
  const lists = compactScheduleLists(matched, review, academy, now, zone);
  const row = item => item.kind === "competition" ? competitionRow(item,esc,now) : academyRow(item,esc);
  upcoming.innerHTML = lists.highlighted.length ? lists.highlighted.map(row).join("") : (lists.competitions.length || lists.academy.length ? '<p class="muted-empty">No dated upcoming events. Check the schedule below.</p>' : '<p class="muted-empty"><span class="en">No upcoming events published.</span><span class="es">No hay eventos próximos publicados.</span></p>');
  upcoming.hidden = false;
  legacy.classList.add("compact-event-remainder");
  legacy.hidden = !lists.academy.length;
  legacy.innerHTML = lists.academy.length ? '<details class="compact-event-more"><summary>More academy events (' + lists.academy.length + ')</summary><div class="compact-event-list">' + lists.academy.map(row).join("") + '</div></details>' : "";
  const visible = lists.competitions.slice(0,4), rest = lists.competitions.slice(4);
  competitions.innerHTML = visible.length ? visible.map(row).join("") + (rest.length ? '<button type="button" class="compact-more-button" aria-expanded="false">Show more competitions (' + rest.length + ')</button><div class="compact-event-list" hidden>' + rest.map(row).join("") + '</div>' : "") : '<p class="muted-empty">No additional competitions are currently scheduled.</p>';
  const button = competitions.querySelector(".compact-more-button");
  if (button) button.addEventListener("click", () => {
    const expanded = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded", String(!expanded));
    button.nextElementSibling.hidden = expanded;
    button.textContent = expanded ? "Show more competitions (" + rest.length + ")" : "Show fewer competitions";
  });
  // Update text in place: never collapse open rows on a clock tick.
  clearInterval(timers.get(competitions));
  const elements = [upcoming,competitions].flatMap(c => [...c.querySelectorAll(".compact-countdown")]);
  const records = [...lists.highlighted.filter(item => item.kind === "competition"), ...lists.competitions];
  const tick = () => elements.forEach((el,i) => { if(records[i]) { const current = new Date(); el.innerHTML = compactClockMarkup(records[i].event,current,esc); el.setAttribute("aria-label",compactCountdown(records[i].event,current)); } });
  timers.set(competitions,setInterval(tick,60000));
}
