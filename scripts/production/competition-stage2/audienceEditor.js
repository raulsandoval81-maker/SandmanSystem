function audienceLabel(plan = {}) {
  const levels = {developmental:"Developmental",open:"Open",advanced:"Advanced"};
  const audiences = {eligible:"All eligible",selected:"Coach selected",elite:"Elite invitation"};
  return plan.needsReview ? "Audience needs review" : `${levels[plan.level] || "Open"} · ${audiences[plan.audience] || "All eligible"}`;
}

async function openAudienceEditor(record) {
  if (!academyLocationId || loading || saving || publishing) return;
  if (document.getElementById("competitionAudienceDialog")) return;
  const academy = academyLocationId;
  const status = el("competitionStatus");
  const dialog = document.createElement("dialog");
  dialog.id = "competitionAudienceDialog";
  dialog.style.cssText = "width:min(92vw,38rem);max-height:85dvh;overflow:auto;border:1px solid #ccc;border-radius:14px;padding:1.25rem;background:white;color:#202020";
  const title = document.createElement("h2");
  title.textContent = "Audience & competition level";
  const eventName = document.createElement("p"); eventName.textContent = record.name;
  const output = document.createElement("p"); output.setAttribute("role","status"); output.textContent = "Loading authorized roster…";
  const close = document.createElement("button"); close.type="button"; close.className="button secondary"; close.textContent="Close";
  close.onclick=()=>dialog.close();
  dialog.append(title,eventName,output,close);
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
  try {
    const result = (await callList({scopeAction:"competition-plan",locationId:academy,eventId:record.eventId})).data;
    if (!dialog.open) return;
    if (academy!==academyLocationId || !result?.ok || result.eventId!==record.eventId || !Array.isArray(result.roster)) throw new Error("Roster or event scope changed. Reopen this event.");
    const form=document.createElement("form");
    const makeSelect=(label,choices,current)=>{
      const wrap=document.createElement("label");wrap.style.display="block";wrap.style.margin="12px 0";
      const caption=document.createElement("span");caption.textContent=label;
      const field=document.createElement("select");field.style.display="block";field.style.width="100%";
      for(const [value,text] of choices)field.append(new Option(text,value));
      field.value=current;wrap.append(caption,field);form.append(wrap);return field;
    };
    const plan=result.plan||{};
    if (!Number.isSafeInteger(plan.revision)) throw new Error("Stored audience requires administrator review.");
    const level=makeSelect("Competition level",[["developmental","Developmental"],["open","Open"],["advanced","Advanced"]],plan.level||"open");
    const audience=makeSelect("Who sees this competition?",[["eligible","All eligible athletes"],["selected","Selected athletes / small group"],["elite","Elite · individual invitations"]],plan.audience||"eligible");
    const info=document.createElement("p");info.textContent="Selection is an invitation, not confirmation that an athlete qualifies. Organizer rules still apply.";form.append(info);
    const search=document.createElement("input");search.type="search";search.placeholder="Find athlete";search.setAttribute("aria-label","Find athlete");
    const roster=document.createElement("div");roster.style.cssText="max-height:235px;overflow:auto;border:1px solid #ddd;border-radius:8px;padding:10px";
    const group=document.createElement("div");group.append(search,roster);form.append(group);
    const selected=new Set(plan.selectedAthleteIds||[]);
    const rows=[];
    function addRow(athlete,stale=false){
      const row=document.createElement("label");row.style.cssText="display:block;padding:6px;border-bottom:1px solid #eee";
      const box=document.createElement("input");box.type="checkbox";box.checked=selected.has(athlete.athleteId);
      const blocked=stale||!athlete.selectable;
      box.disabled=blocked&&!box.checked;
      box.onchange=()=>{if(box.checked)selected.add(athlete.athleteId);else{selected.delete(athlete.athleteId);if(blocked)box.disabled=true;}};
      const description=document.createElement("span");
      const status=stale?"No longer on this roster":athlete.eligibility==="match"?"Division match":athlete.eligibility==="review"?"Confirm division":"Not eligible";
      description.textContent=" "+athlete.displayName+" · "+status;
      if(blocked)description.style.color="#777";
      row.append(box,description);roster.append(row);rows.push({row,filter:(athlete.displayName+" "+athlete.athleteId).toLowerCase()});
    }
    for(const athlete of result.roster)addRow(athlete);
    for(const id of selected)if(!result.roster.some(a=>a.athleteId===id))addRow({athleteId:id,displayName:id},true);
    if(!rows.length){const empty=document.createElement("p");empty.textContent="No athletes on this academy and discipline roster.";roster.append(empty);}
    search.oninput=()=>{for(const {row,filter} of rows)row.hidden=!filter.includes(search.value.trim().toLowerCase());};
    const updateSelectionVisibility=()=>{group.hidden=audience.value==="eligible";};
    audience.onchange=updateSelectionVisibility;updateSelectionVisibility();
    const save=document.createElement("button");save.type="submit";save.className="button primary";save.textContent="Save audience & level";form.append(save);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(academy!==academyLocationId || save.disabled)return;
      if(audience.value==="eligible" && plan.audience && plan.audience!=="eligible" &&
        !window.confirm("Make this competition visible to all otherwise eligible athletes? Existing individual invitations will be cleared."))return;
      save.disabled=true;close.disabled=true;output.textContent="Saving audience only…";
      try {
        const response=(await callSave({eventId:record.eventId,locationId:academy,
          competitionPlan:{level:level.value,audience:audience.value,selectedAthleteIds:audience.value==="eligible"?[]:[...selected],expectedRevision:plan.revision,expectedEvent:result.expectedEvent}})).data;
        if(!response?.ok || response.eventId!==record.eventId)throw new Error("Audience save not verified.");
        status.textContent="Audience saved. Event dates and publication were not changed.";
        dialog.close();await load();
      } catch(error){output.textContent="Save failed: "+String(error?.message||"Unknown error");save.disabled=false;close.disabled=false;}
    };
    output.textContent=plan.needsReview?"Event details changed since the previous audience selection. Review before saving.":"Choose the level and audience.";
    dialog.insertBefore(form,close);
  } catch(error){if(dialog.open)output.textContent="Unable to open audience editor: "+String(error?.message||"Unknown error");}
}
