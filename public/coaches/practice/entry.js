import { functions, httpsCallable } from "/assets/js/firebase-init.js";
import { coachLoginUrl, requireCoach } from "/assets/js/coach-guard.js";
import { authorizedPracticeRooms, programsForLocation } from "/coaches/execution/session-builder/session-entry-policy.js";

const $ = (id) => document.getElementById(id);
const rooms = new Map();
let lookingUp = false;
let lookedUp = "";

function status(message, error = false) {
  const notice = $("entryStatus");
  notice.hidden = false;
  notice.textContent = message;
  notice.classList.toggle("is-error", error);
}

function readyPrograms() {
  const room = rooms.get($("practiceRoom").value);
  const programs = programsForLocation(room?.locationId).filter((p) => p.programId !== "manual-build");
  $("practiceProgram").replaceChildren(new Option("Choose a program", ""), ...programs.map((p) => new Option(p.label, p.programId)));
}

function scope() {
  const room = rooms.get($("practiceRoom").value);
  const program = programsForLocation(room?.locationId).find((p) => p.programId === $("practiceProgram").value && p.programId !== "manual-build");
  const date = $("sessionDateKey");
  if (!room || !program || !date.value || !date.checkValidity()) throw new Error("Choose the actual date, location, and program.");
  return {
    entryMode: "after-the-fact", sessionDateKey: date.value,
    program: program.programId, discipline: program.discipline, locationId: room.locationId, roomId: room.roomId,
  };
}

function resetLookup() {
  lookedUp = "";
  $("matchingPractices").replaceChildren();
  $("matchingPractices").hidden = true;
  $("newPractice").hidden = true;
  $("entryStatus").hidden = true;
}

function rosterHref(practiceId) {
  if (!practiceId || !/^[^/]{1,160}$/.test(practiceId)) throw new Error("A valid practice record was not returned.");
  return "/coaches/attendance/?session=" + encodeURIComponent(practiceId) + "&past=1";
}

async function findPractice() {
  if (lookingUp) return;
  resetLookup();
  const button = $("createPractice");
  try {
    const input = scope();
    const identity = JSON.stringify(input);
    lookingUp = true;
    button.disabled = true;
    status("Checking for a practice on that date…");
    const lookup = httpsCallable(functions, "recordCompletedPractice");
    const response = await lookup({ ...input, lookupOnly: true, practiceKey: "daily-grind" });
    if (JSON.stringify(scope()) !== identity) return;
    // Older releases do not understand lookupOnly. Never treat a missing list
    // as permission to create a second session.
    const candidates = response.data?.candidates;
    if (!Array.isArray(candidates)) throw new Error("This attendance entry requires the matching server release.");
    lookedUp = identity;
    if (!candidates.length) {
      $("newPractice").hidden = false;
      status("No matching practice was found.");
      return;
    }
    const list = $("matchingPractices");
    for (const item of candidates) {
      const description = [item.program || item.discipline || "Unassigned discipline", item.roomId,
        item.durationMinutes > 0 ? item.durationMinutes + " minutes" : "", item.key || "",
        item.openedAtLabel || "", item.status === "closed" ? "Closed · review only" : ""].filter(Boolean).join(" · ");
      const row = document.createElement(item.usable ? "a" : "p");
      row.textContent = item.usable ? description : description + " · Open the original Practice Operations record to confirm its discipline.";
      if (item.usable) row.href = rosterHref(item.practiceId);
      list.append(row);
    }
    list.hidden = false;
    status("Choose the existing practice. This avoids creating duplicate attendance.");
  } catch (error) {
    status(error?.message || "Could not look up the practice.", true);
  } finally {
    button.disabled = false;
    lookingUp = false;
  }
}

async function createRecord() {
  const button = $("createAttendanceRecord");
  if (button.disabled) return;
  try {
    const input = scope();
    if (JSON.stringify(input) !== lookedUp) throw new Error("Check for an existing practice first.");
    const duration = $("pastDuration");
    const key = $("pastPracticeKey").value.trim().toLowerCase();
    if (!duration.value || !duration.checkValidity()) throw new Error("Enter the real duration in minutes.");
    if (!/^[a-z0-9][a-z0-9._:-]{0,79}$/.test(key)) throw new Error("Enter the same valid practice key used for any earlier XP.");
    button.disabled = true;
    status("Preparing the practice attendance roster…");
    const create = httpsCallable(functions, "recordCompletedPractice");
    const response = await create({ ...input, practiceKey: key, durationMinutes: Number(duration.value) });
    location.assign(rosterHref(response.data?.practiceId));
  } catch (error) {
    status(error?.message || "Could not open attendance. Check for the practice before trying again.", true);
  } finally {
    button.disabled = false;
  }
}

async function initialize() {
  if (new URLSearchParams(location.search).get("mode") !== "after-the-fact") {
    location.replace("/coaches/practice/");
    return;
  }
  try {
    const coach = await requireCoach();
    const allowed = authorizedPracticeRooms(coach?.scope?.locationIds || [], coach?.isSystemAdmin === true);
    for (const room of allowed) {
      if (programsForLocation(room.locationId).some((p) => p.programId !== "manual-build")) rooms.set(room.value, room);
    }
    if (!rooms.size) return status("No authorized program is available for this Coach’s practice location.", true);
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });
    const now = Object.fromEntries(date.formatToParts(new Date()).map((part) => [part.type, part.value]));
    $("sessionDateKey").value = $("sessionDateKey").max = [now.year, now.month, now.day].join("-");
    $("coachOnHand").value = coach?.staff?.displayName || coach?.user?.displayName || coach?.email || "Signed-in Coach";
    $("practiceRoom").replaceChildren(...Array.from(rooms.values()).map((room) => new Option(room.locationId + " · " + room.label, room.value)));
    readyPrograms();
    $("practiceRoom").addEventListener("change", () => { readyPrograms(); resetLookup(); });
    $("practiceProgram").addEventListener("change", resetLookup);
    $("sessionDateKey").addEventListener("change", resetLookup);
    $("createPractice").addEventListener("click", findPractice);
    $("createAttendanceRecord").addEventListener("click", createRecord);
    $("entryPanel").hidden = false;
    $("entryStatus").hidden = true;
  } catch {
    status("Coach access is required. ", true);
    const link = document.createElement("a");
    link.href = coachLoginUrl();
    link.textContent = "Sign in as Coach";
    $("entryStatus").append(link);
  }
}

void initialize();
