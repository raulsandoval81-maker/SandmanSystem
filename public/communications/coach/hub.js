import { publishAttention } from "/assets/js/member-attention-badges.js";
import { functions,httpsCallable } from "/assets/js/firebase-init-para.js";
import { requireCoach } from "/assets/js/coach-guard.js";
import { renderMessageInbox, isArchivedMessage } from "/assets/js/person-first-messages.js";

// Keep the current authorization and read-only list source. Group only the
// summaries returned by the server. Opening a thread is still deliberate.
const coachAccess = await requireCoach();
const openIdEl = document.getElementById("open-id");
const btnOpen = document.getElementById("btn-open");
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
  statusEl.textContent = rows.length ? "" : "No active conversations.";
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
function openThreadById() {
  const id=String(openIdEl?.value || "").trim().toUpperCase();
  if (!id) return;
  window.location.href=threadHref(threadRows.find(row=>row.athleteUid===id)?.id || id);
}
btnOpen?.addEventListener("click",openThreadById);
openIdEl?.addEventListener("keydown",event=>{
  if(event.key!=="Enter")return;
  event.preventDefault();
  openThreadById();
});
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
