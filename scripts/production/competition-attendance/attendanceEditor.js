async function openAttendanceEditor(record) {
  if (!academyLocationId || loading || saving || publishing || document.getElementById("competitionAttendanceDialog")) return;
  const academy = academyLocationId;
  const dialog = document.createElement("dialog");
  dialog.id = "competitionAttendanceDialog";
  dialog.style.cssText = "width:min(92vw,42rem);max-height:85dvh;overflow:auto;border:1px solid currentColor;border-radius:14px;padding:1.25rem;background:Canvas;color:CanvasText";
  const add=(tag,text,parent=dialog)=>{const x=document.createElement(tag);if(text)x.textContent=text;parent.append(x);return x;};
  add("h2","Competition Attendance").id="competitionAttendanceTitle";
  dialog.setAttribute("aria-labelledby","competitionAttendanceTitle");
  add("p",record.name);
  const output=add("p","Loading authorized competition roster…");
  output.setAttribute("role","status");
  const close=add("button","Close");
  close.type="button";close.className="button secondary";close.onclick=()=>dialog.close();
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
  try {
    const result=(await callList({scopeAction:"competition-attendance",locationId:academy,eventId:record.eventId})).data;
    if(!dialog.open)return;
    if(academy!==academyLocationId||result?.ok!==true||result.eventId!==record.eventId||!Array.isArray(result.roster)||!Array.isArray(result.rows)||!Number.isSafeInteger(result.revision))throw new Error("Roster scope changed. Reopen this event.");
    const form=document.createElement("form");
    dialog.insertBefore(form,close);
    add("p","Plan the athletes you expect, then confirm who actually attends. An invitation or attendance does not award XP.",form);
    if(result.restrictedCount)add("p",result.restrictedCount+" previously recorded athlete(s) are no longer in this roster. Their saved history is unchanged.",form);
    if(!result.canCheckIn)add("p","Actual attendance opens on the scheduled event date. You can plan now.",form);
    const search=add("input","",form);search.type="search";search.placeholder="Find athlete";search.setAttribute("aria-label","Find athlete");search.style.cssText="width:100%;margin-bottom:10px";
    const list=add("div","",form);list.style.cssText="max-height:48dvh;overflow:auto;border:1px solid GrayText;border-radius:8px;padding:10px";
    const prior=new Map(result.rows.map(r=>[r.athleteId,r])), rows=[];
    for(const athlete of result.roster){
      const row=add("fieldset","",list);row.style.cssText="margin:0 0 8px;padding:8px;min-width:0";
      add("legend",athlete.displayName+(athlete.visitor?" · Approved visitor":""),row);
      if(athlete.eligibility==="review")add("small","Organizer division needs confirmation.",row);
      const old=prior.get(athlete.athleteId)||{athleteId:athlete.athleteId,planned:false,attendance:"unconfirmed"};
      const planLabel=add("label","",row);planLabel.style.display="block";
      const planned=add("input","",planLabel);planned.type="checkbox";planned.checked=old.planned;planned.disabled=result.readOnly;
      planLabel.append(" Intended participant");
      const attendanceLabel=add("label","Attendance ",row);attendanceLabel.style.display="block";
      const actual=add("select","",attendanceLabel);
      for(const [value,label] of [["unconfirmed","Not confirmed"],["present","Present"],["absent","Absent"]])actual.append(new Option(label,value));
      actual.value=old.attendance;actual.disabled=!result.canCheckIn;
      rows.push({row,old,planned,actual,filter:(athlete.displayName+" "+athlete.athleteId).toLowerCase()});
    }
    if(!rows.length)add("p","No eligible current athletes for this academy and discipline.",list);
    search.oninput=()=>{for(const r of rows)r.row.hidden=!r.filter.includes(search.value.trim().toLowerCase());};
    const save=add("button","Save competition attendance",form);save.type="submit";save.className="button";
    save.disabled=!rows.length||result.readOnly;
    form.onsubmit=async e=>{
      e.preventDefault();if(save.disabled||academy!==academyLocationId)return;
      const changed=rows.map(r=>({athleteId:r.old.athleteId,planned:r.planned.checked,attendance:r.actual.value})).filter((x,i)=>x.planned!==rows[i].old.planned||x.attendance!==rows[i].old.attendance);
      if(!changed.length){output.textContent="No changes to save.";return;}
      save.disabled=true;close.disabled=true;output.textContent="Saving attendance only…";
      try{
        const response=(await callSave({eventId:record.eventId,locationId:academy,competitionAttendance:{expectedRevision:result.revision,expectedEvent:result.expectedEvent,rows:changed}})).data;
        if(!response?.ok||response.eventId!==record.eventId||response.revision!==result.revision+1)throw new Error("Attendance save not verified.");
        el("competitionStatus").textContent="Competition attendance saved. No XP awarded.";
        dialog.close();
      }catch(error){output.textContent="Save failed: "+String(error?.message||"Unknown error");save.disabled=false;close.disabled=false;}
    };
    output.textContent="Review the roster and save your changes.";
  }catch(error){if(dialog.open)output.textContent="Unable to open competition attendance: "+String(error?.message||"Unknown error");}
}
