import { functions, httpsCallable } from "/assets/js/firebase-init.js";

const formatDate = date => new Intl.DateTimeFormat("en-US", {timeZone:"UTC",dateStyle:"medium"})
  .format(new Date(date + "T00:00:00Z"));

export function mountCeremonySchedule(form, quarter, summary, onScopeChange, {loadStaff, editable = false}) {
  const call = httpsCallable(functions, "ceremonySchedule");
  const get = name => form.elements.namedItem(name);
  const year = get("year"), date = get("date");
  const save = get("save"), reload = get("reload");
  const status = form.querySelector("[role=status]");
  const now = new Intl.DateTimeFormat("en-US", {year:"numeric",month:"numeric"}).formatToParts();
  year.value = now.find(p => p.type === "year").value;
  const currentQuarter = `Q${Math.floor((Number(now.find(p => p.type === "month").value) - 1) / 3) + 1}`;
  quarter.value = currentQuarter;
  onScopeChange();
  let loaded = null, token = 0, maySave = false;

  function scope() {
    return {year:year.valueAsNumber, quarter:quarter.value};
  }
  const key = () => JSON.stringify(scope());
  function ready(enabled) {
    if (save) date.disabled = save.disabled = !(enabled && maySave);
  }
  function render(plan) {
    if (save) date.value = plan?.date || "";
    if (!plan) {
      summary.textContent = "Not scheduled";
      return;
    }
    summary.textContent = formatDate(plan.date);
  }
  async function load() {
    const n = ++token, requested = scope(), scopeKey = key();
    loaded = null;
    ready(false);
    render(null);
    if (!year.validity.valid) {
      summary.textContent = "Schedule not loaded";
      status.textContent = "Choose a valid year.";
      return;
    }
    summary.textContent = "Checking schedule…";
    status.textContent = "Loading saved schedule…";
    try {
      const {data} = await call({action:"load", ...requested});
      if (n !== token || scopeKey !== key()) return;
      loaded = { key:scopeKey, revision:data.plan?.revision ?? 0 };
      render(data.plan);
      status.textContent = data.plan ? "Saved staff schedule loaded." : "No date saved for this selection.";
      ready(true);
    } catch {
      if (n !== token) return;
      summary.textContent = "Schedule unavailable";
      status.textContent = "Couldn’t verify the saved schedule. Try reloading it.";
    }
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!maySave || !save || !loaded || loaded.key !== key() || !form.reportValidity()) return;
    const n = ++token, current = loaded;
    const payload = { action:"save", ...scope(), date:date.value, revision:current.revision };
    ready(false);
    status.textContent = "Saving ceremony schedule…";
    try {
      const {data} = await call(payload);
      if (n !== token || current.key !== key()) return;
      loaded = { key:current.key, revision:data.plan.revision };
      render(data.plan);
      status.textContent = "Saved for staff. No ranks changed and no notifications were sent.";
      ready(true);
    } catch (err) {
      if (n !== token) return;
      const code = err?.code;
      if (code === "functions/invalid-argument") {
        status.textContent = err.message || "Check the date.";
        ready(true);
      } else {
        loaded = null;
        status.textContent = code === "functions/aborted"
          ? "Another Admin changed this ceremony. Reload the schedule before saving."
          : "Couldn’t confirm the save. Reload the schedule before trying again.";
      }
    }
  });
  const first = get("firstGraduation"), find = get("findNext"), result = form.querySelector("[data-ceremony-next]");
  if (first && find && result) {
    let lookup = 0;
    first.addEventListener("change", () => {
      ++lookup;
      find.disabled = false;
      result.textContent = "";
    });
    find.addEventListener("click", async () => {
      if (!first.value || !first.reportValidity()) {
        result.textContent = "Enter your team’s first local graduation date.";
        return;
      }
      const n = ++lookup, afterDate = first.value;
      find.disabled = true;
      result.textContent = "Checking the next national date…";
      try {
        const {data} = await call({action:"next", afterDate});
        if (n !== lookup) return;
        result.textContent = data.plan ? `Next national date: ${formatDate(data.plan.date)}. Celebrate in your city.`
          : data.quarter ? `Admin hasn’t set the date for ${data.quarter} ${data.year} yet.` : "No later quarter is available.";
      } catch {
        if (n === lookup) result.textContent = "Couldn’t check the next national date. Try again.";
      } finally {
        if (n === lookup) find.disabled = false;
      }
    });
  }
  for (const input of [year, quarter]) input.addEventListener("change", load);
  reload.addEventListener("click", load);
  ready(false);
  loadStaff().then(({staff}) => {
    maySave = editable && staff.role === "admin";
    if (editable) {
      for (const field of form.querySelectorAll("[data-ceremony-edit]")) field.hidden = !maySave;
    }
    if (first && find) first.disabled = find.disabled = false;
    year.disabled = reload.disabled = false;
    load();
  }).catch(() => {
    summary.textContent = "Schedule unavailable";
    status.textContent = "Sign in with an authorized staff account to view this schedule.";
  });
  return {load, currentQuarter};
}
