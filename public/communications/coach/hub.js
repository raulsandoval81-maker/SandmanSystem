import { publishAttention } from "/assets/js/member-attention-badges.js";
import { functions,httpsCallable } from "/assets/js/firebase-init-para.js";
import { requireCoach } from "/assets/js/coach-guard.js";
import { renderMessageInbox, isArchivedMessage } from "/assets/js/person-first-messages.js";

// Keep the current authorization and read-only list source. Group only the
// summaries returned by the server. Opening a thread is still deliberate.
const coachAccess = await requireCoach();
const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
let threadRows = [];

function threadHref(id) {
  return `/communications/coach/coach-thread.html?athleteUid=${encodeURIComponent(id)}`;
}
async function loadThreads() {
  const result = await httpsCallable(functions,"quickMessages")({action:"list"});
  threadRows = result.data.threads.filter(t=>t.role==="coach")
    .sort((a,b)=>b.updatedAt-a.updatedAt);
}
function renderActive() {
  const rows = threadRows.filter(row=>!isArchivedMessage(row));
  statusEl.textContent = "";
  const empty = document.getElementById("message-empty");
  if (empty) empty.hidden = rows.length !== 0;
  renderMessageInbox(listEl, rows, threadHref);
}
function renderArchive() {
  const panel = document.getElementById("conversation-archive");
  const summary = document.getElementById("archive-summary");
  const status = document.getElementById("archive-status");
  const list = document.getElementById("archive-list");
  if (!panel || !summary || !status || !list) return;
  const rows = threadRows.filter(isArchivedMessage);
  const unread = rows.filter(row=>row.unread === true).length;
  summary.textContent = "Archive · " + rows.length + (unread ? " · " + unread + " unread" : "");
  if (unread) panel.open = true;
  status.textContent = rows.length ? "" : "No archived conversations.";
  renderMessageInbox(list, rows, threadHref);
}
async function loadHub() {
  statusEl.textContent = "Loading…";
  const empty = document.getElementById("message-empty");
  if (empty) empty.hidden = true;
  try {
    await loadThreads();
    publishAttention("messages",threadRows.filter(row=>row.unread).length);
    renderActive();
    renderArchive();
  } catch (error) {
    console.error("[coach-hub] thread load failed:",error);
    threadRows = [];
    listEl.replaceChildren();
    document.getElementById("archive-list")?.replaceChildren();
    const archiveSummary = document.getElementById("archive-summary");
    if (archiveSummary) archiveSummary.textContent = "Archive";
    statusEl.textContent = "Failed to load conversations.";
    const archiveStatus = document.getElementById("archive-status");
    if (archiveStatus) archiveStatus.textContent = "Failed to load archived conversations.";
  }
}
await loadHub();
let refreshing=false;
let lastRefreshAt=Date.now();
async function refreshOnReturn() {
  if(refreshing || document.visibilityState==="hidden")return;
  if(Date.now()-lastRefreshAt<1500)return;
  refreshing=true;
  try { await loadHub(); }
  finally { lastRefreshAt=Date.now();refreshing=false; }
}
window.addEventListener("focus",()=>{void refreshOnReturn();});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")void refreshOnReturn();});

// Only the scoped callable provides roster and recipient choices. The
// server revalidates the exact assignment, relationship and consent on send.
const newBtn=document.getElementById("new-message");
const form=document.getElementById("new-message-form");
const search=document.getElementById("recipient-search");
const results=document.getElementById("recipient-results");
const select=document.getElementById("recipient-select");
const newStatus=document.getElementById("new-status");
const send=document.getElementById("new-send");
const subject=document.getElementById("new-subject");
const message=document.getElementById("new-body");
let roster=[], selected=null, recipients=[], selecting=false, sending=false, generation=0;
const api=(action, fields={})=>httpsCallable(functions,"quickMessages")({action,...fields}).then(r=>r.data);
function clearRecipients(){
  recipients=[];select.replaceChildren(new Option("Choose an athlete first",""));
  select.disabled=true;send.disabled=true;
}
function resetNew(){
  generation++;selected=null;selecting=false;form.reset();results.replaceChildren();
  clearRecipients();newStatus.textContent="";
}
function renderMatches(){
  const q=search.value.trim().toLowerCase();
  results.replaceChildren();
  if(!q){results.textContent="Enter a name or athlete ID.";return;}
  const found=roster.filter(a=>[a.name,a.athleteId].some(v=>String(v||"").toLowerCase().includes(q))).slice(0,30);
  if(!found.length){results.textContent="No assigned athletes found.";return;}
  for(const a of found){
    const button=document.createElement("button");
    button.type="button";button.textContent=a.name+" · "+a.athleteId+(a.discipline?" · "+a.discipline:"");
    button.addEventListener("click",()=>{void choose(a);});
    results.append(button);
  }
}
async function choose(a){
  const request=++generation;selected=a;selecting=true;clearRecipients();
  results.replaceChildren();search.value=a.name+" · "+a.athleteId;newStatus.textContent="Checking authorized recipients…";
  try {
    const data=await api("coachRecipients",{athleteId:a.athleteId});
    if(request!==generation)return;
    recipients=data.recipients||[];
    select.replaceChildren(new Option("Select recipient",""));
    recipients.forEach((r,i)=>select.add(new Option(r.label,String(i))));
    select.disabled=recipients.length===0;
    newStatus.textContent=recipients.length?"":"No authorized recipient is available.";
  } catch(e) {
    if(request===generation)newStatus.textContent="Recipients unavailable. Check assignment or guardian access.";
  } finally {if(request===generation)selecting=false;}
}
newBtn?.addEventListener("click",async()=>{
  if(sending)return;
  if(!form.hidden){form.hidden=true;resetNew();return;}
  resetNew();roster=[];form.hidden=false;search.disabled=true;const request=++generation;
  newStatus.textContent="Loading assigned roster…";
  try {const data=await api("coachRoster");if(request!==generation)return;roster=data.athletes||[];newStatus.textContent="";search.disabled=false;renderMatches();search.focus();}
  catch(e){if(request===generation){search.disabled=false;newStatus.textContent="Could not load your assigned roster.";}}
});
document.getElementById("new-cancel")?.addEventListener("click",()=>{if(!sending){form.hidden=true;resetNew();newBtn.focus();}});
search?.addEventListener("input",()=>{generation++;selected=null;selecting=false;clearRecipients();newStatus.textContent="";renderMatches();});
select?.addEventListener("change",()=>{send.disabled=select.value===""||selecting||sending;});
form?.addEventListener("submit",async e=>{
  e.preventDefault();const recipient=select.value===""?null:recipients[Number(select.value)];
  if(sending||selecting||!selected||!recipient||!subject.value.trim()||!message.value.trim())return;
  sending=true;send.disabled=true;search.disabled=true;select.disabled=true;subject.disabled=true;message.disabled=true;
  newStatus.textContent="Sending private message…";
  try {
    const data=await api("coachCreate",{athleteId:selected.athleteId,mode:recipient.mode,
      ...(recipient.guardianUid?{guardianUid:recipient.guardianUid}:{}),subject:subject.value,body:message.value});
    if(!data.id)throw Error("No conversation ID returned");
    window.location.href=threadHref(data.id);
  } catch(e){
    newStatus.textContent="Message not confirmed. Check the conversation inbox before trying again.";
    sending=false;search.disabled=false;select.disabled=false;subject.disabled=false;message.disabled=false;send.disabled=false;
  }
});
