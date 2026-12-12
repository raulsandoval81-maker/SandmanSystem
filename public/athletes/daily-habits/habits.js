import { auth, db, collection, doc, query, where, limit, addDoc, deleteDoc, serverTimestamp } from "/assets/js/firebase-init.js";
import { getDocsFromServer } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";
import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { athleteExperience } from "/assets/js/athlete-journey-routes.js";
import { dayKey, recentDays, prepareEntry, describeEntry, summarizeWeek, MEALS, TRAINING } from "./model.mjs";

const el = id => document.getElementById(id);
const app = el("daily-habits-app");
const form = el("entry-form");
const kindButtons = [...document.querySelectorAll("[data-kind]")];
const kindNames = { food:"Food",water:"Water",training:"Training",sleep:"Sleep" };
const timeLabel = new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"numeric",minute:"2-digit"});
let scope = null, activeUid = null, selected = dayKey(), entries = null, kind = null;
let readId = 0, busy = false, lastDay = dayKey(), originButton;
const logStatus = text => { el("log-status").textContent = text; };
function node(tag, text) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
}
function handleAuthFailure(text) {
  readId++;
  app.hidden = true;
  scope = null;
  entries = null;
  form.reset();
  el("entry-fields").replaceChildren();
  el("entries").replaceChildren();
  el("week").replaceChildren();
  el("loading").hidden = true;
  el("auth-error").textContent = text;
  el("auth-error").hidden = false;
}
function stillOwner() {
  return Boolean(scope && auth.currentUser?.uid === activeUid && !auth.currentUser.isAnonymous);
}
function render() {
  if (!stillOwner()) return;
  const days = recentDays();
  if (!days.some(day=>day.key===selected)) selected = dayKey();
  const displayDay = selected === dayKey() ? "Today’s timeline" :
    new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"long",month:"short",day:"numeric"})
      .format(new Date(selected + "T00:00:00Z"));
  el("timeline-title").textContent = displayDay;
  const ul = el("entries");
  ul.replaceChildren();
  el("week").replaceChildren();
  if (!entries) {
    el("week-summary").textContent = "";
    return;
  }
  const onDay = entries.filter(entry=>entry.day===selected).sort((a,b)=>(b.createdAt?.seconds??0)-(a.createdAt?.seconds??0));
  el("timeline-note").textContent = onDay.length ? "" : "Nothing logged for this day yet.";
  for (const entry of onDay) {
    const [title,description] = describeEntry(entry);
    const line = node("li"), body = node("div"), del = node("button","Remove");
    const when = entry.createdAt?.toDate ? timeLabel.format(entry.createdAt.toDate()) : "";
    body.append(node("strong",title),node("span",description+(when ? " · "+when : "")));
    del.type = "button";
    del.className = "habits-secondary";
    del.setAttribute("aria-label","Remove "+title.toLowerCase()+" entry");
    del.addEventListener("click",async()=>{
      if (!stillOwner() || busy || !window.confirm("Remove this entry from your log?")) return;
      del.disabled = true;
      busy = true;
      try {
        await deleteDoc(doc(scope,entry.id));
        if (!stillOwner()) return;
        entries = entries.filter(row=>row.id !== entry.id);
        render();
        logStatus("Entry removed.");
      } catch { if (stillOwner()) logStatus("Couldn’t remove the entry. Try again."); }
      finally {del.disabled = false; busy = false;}
    });
    line.append(body,del);
    ul.append(line);
  }
  const summary = summarizeWeek(days,entries);
  const count = summary.filter(day=>day.logged).length;
  el("week-summary").textContent = count + (count === 1 ? " day logged" : " days logged") + " · private";
  const controls = node("div");
  controls.className = "habits-week-days";
  for (const day of summary) {
    const choice = node("button",day.label);
    choice.type = "button";
    choice.dataset.day = day.key;
    choice.setAttribute("aria-pressed",String(day.key===selected));
    choice.setAttribute("aria-label", day.label+", "+day.key+(day.logged?", has entries":", no entries"));
    choice.addEventListener("click",()=>{
      selected = day.key;
      render();
      el("week").querySelector('[data-day="'+day.key+'"]')?.focus();
    });
    controls.append(choice);
  }
  el("week").append(controls);
  for (const [key,label] of [["training","Training week"],["sleep","Sleep week"]]) {
    el("week").append(node("strong",label));
    const row = node("div");
    row.className = "habits-week-row";
    for (const day of summary) {
      const mark = node("span",day[key]?"✓":"·");
      if (day[key]) mark.className = "logged";
      mark.setAttribute("aria-label",day.label+(day[key]?" logged":" not logged"));
      row.append(mark);
    }
    el("week").append(row);
  }
}
async function refresh() {
  if (!stillOwner()) return;
  const revision = ++readId;
  const days = recentDays();
  try {
    const result = await getDocsFromServer(query(scope,where("day",">=",days[0].key),where("day","<=",days[6].key),limit(351)));
    if (revision!==readId || !stillOwner()) return;
    entries = result.docs.map(d=>({...d.data(),id:d.id}));
    render();
    if (entries.length === 351) el("timeline-note").textContent = "Showing the first 351 entries this week.";
    el("reload-entries").hidden = true;
  } catch {
    if (revision!==readId || !stillOwner()) return;
    entries = null;
    render();
    el("timeline-note").textContent = "Couldn’t load your entries right now.";
    el("reload-entries").hidden = false;
  }
}
function fields() {
  const parent = el("entry-fields");
  parent.replaceChildren();
  function field(name,label,options) {
    const caption = node("label",label), control = node(Array.isArray(options)?"select":"input");
    control.id = "habit-" + name;
    control.name = name;
    caption.htmlFor = control.id;
    if (Array.isArray(options)) {
      for (const choice of options) {
        const option = node("option",choice);
        option.value = choice;
        control.append(option);
      }
    } else Object.assign(control,options);
    parent.append(caption,control);
  }
  if (kind==="food") {
    field("meal","Meal",MEALS);
    field("note","What did you have?",{type:"text",maxLength:100,required:true,placeholder:"Example: oatmeal and berries",autocomplete:"off"});
  } else if (kind==="training") {
    field("session","Training type",TRAINING);
    field("amount","Minutes (optional)",{type:"number",min:1,max:300,step:1,inputMode:"numeric"});
  } else if (kind==="water") {
    field("amount","Amount (fl oz)",{type:"number",min:1,max:128,step:1,inputMode:"numeric",required:true});
  } else {
    field("amount","Hours slept last night",{type:"number",min:0,max:24,step:.25,inputMode:"decimal",required:true});
  }
}
function closeForm() {
  form.hidden = true;
  form.reset();
  kind = null;
  originButton?.focus();
}
for (const button of kindButtons) button.addEventListener("click",()=>{
  if (!stillOwner() || busy) return;
  originButton = button;
  kind = button.dataset.kind;
  el("entry-title").textContent = "Log " + kindNames[kind].toLowerCase();
  logStatus("");
  fields();
  form.hidden = false;
  el("entry-fields").querySelector("input, select")?.focus();
});
el("cancel-entry").addEventListener("click",()=>{if (!busy) closeForm();});
el("reload-entries").addEventListener("click",refresh);
form.addEventListener("submit",async event=>{
  event.preventDefault();
  if (!stillOwner() || busy) return;
  let entry;
  try {entry = prepareEntry(kind,Object.fromEntries(new FormData(form)));}
  catch(error) {logStatus(error.message);return;}
  busy = true;
  el("save-entry").disabled = true;
  logStatus("Saving…");
  try {
    await addDoc(scope,{...entry,createdAt:serverTimestamp()});
    if (!stillOwner()) return;
    selected = entry.day;
    closeForm();
    logStatus("Entry saved.");
    await refresh();
  } catch {if (stillOwner()) logStatus("Couldn’t save the entry. Your input is still here.");}
  finally {busy=false;el("save-entry").disabled=false;}
});
window.addEventListener("focus",()=>{
  if (stillOwner() && dayKey()!==lastDay) {
    lastDay = dayKey();
    selected = lastDay;
    refresh();
  }
});
try {
  const self = await resolveSignedInSelfAthlete();
  const user = auth.currentUser;
  if (!user || user.isAnonymous || !self.athleteId || !self.athlete) {
    handleAuthFailure("Sign in with your Athlete account to open your private log.");
  } else {
    activeUid = user.uid;
    scope = collection(db,"athleteDailyHabits",activeUid,"profiles",self.athleteId,"entries");
    document.body.classList.toggle("f4-athlete",athleteExperience(self.athlete,self.athleteId)==="full");
    onAuthStateChanged(auth,next=>{
      if (next?.uid!==activeUid || next?.isAnonymous) handleAuthFailure("Your session changed. Reload after signing in.");
    });
    el("loading").hidden = true;
    app.hidden = false;
    el("timeline-note").textContent = "Loading entries…";
    await refresh();
  }
} catch {handleAuthFailure("Couldn’t open Daily Habits right now. Refresh to try again.");}
