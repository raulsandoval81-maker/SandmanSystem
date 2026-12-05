import { normalizePortraitStyle, portraitStyleSettings, styleOptions } from "./athlete-portrait-style.js";

import { positionSportAccessories } from "./athlete-rank-portrait.js";

export function addPortraitEditor(root, art, {key, isCurrent, storage = () => window.localStorage}) {
  if (!root || !art || !key || !isCurrent()) return;
  const settings = portraitStyleSettings(key, storage);
  const supportsSport = Boolean(art.getAttribute("data-sport-kit"));
  const availableStyle = (input) => {
    const style = normalizePortraitStyle(input);
    if (!supportsSport && style.shirt === "sport") style.shirt = "classic";
    if (style.shirt !== "sport" && style.pose === "sport-stance") style.pose = "ready";
    return style;
  };
  let saved = availableStyle(settings.load());
  const paint = (style) => {
    const choices = availableStyle(style);
    for (const [part, value] of Object.entries(choices)) art.dataset[part] = value;
    const fullBody = choices.shirt === "sport";
    if (fullBody) root.setAttribute("data-fit","sport");
    else root.removeAttribute("data-fit");
    const svg = art.querySelector("svg");
    svg?.setAttribute("viewBox", fullBody ? "0 -4 264 309" : "0 0 264 198");
    svg?.setAttribute("preserveAspectRatio","xMidYMid meet");
    positionSportAccessories(art, choices.pose, choices.shirt);
  };
  const doc = root.ownerDocument;
  const node = (type, text) => {
    const result = doc.createElement(type);
    if (text) result.textContent = text;
    return result;
  };
  const button = (text) => Object.assign(node("button", text), {type: "button"});
  const container = node("div");
  container.className = "rank-portrait__edit";
  const open = button("Make it mine");
  let customized = settings.hasSaved();
  const updateTrigger = () => {
    open.classList.toggle("rank-portrait__edit-pencil", customized);
    open.textContent = customized ? "✎" : "Make it mine";
    open.setAttribute("aria-label", customized ? "Edit avatar" : "Make it mine");
    open.title = customized ? "Edit avatar" : "";
  };
  updateTrigger();
  const form = node("section");
  form.hidden = true;
  form.id = "rank-portrait-style";
  open.setAttribute("aria-controls", form.id);
  open.setAttribute("aria-expanded", "false");
  form.append(node("p", "Style only. Your earned rank and stripes stay the same."));
  const fields = {};
  const labels = {avatar: "Avatar", tone: "Skin tone", hair: "Hair", shirt: "Shirt style", pose: "Pose"};
  for (const [category, options] of Object.entries(styleOptions)) {
    const label = node("label", labels[category]);
    const select = node("select");
    select.setAttribute("aria-label", labels[category]);
    for (const [key, name] of Object.entries(options)) {
      if (!supportsSport && (key === "sport" || key === "sport-stance")) continue;
      const option = node("option", name);
      option.value = key;
      select.append(option);
    }
    fields[category] = select;
    label.append(select);
    form.append(label);
  }
  const read = () => Object.fromEntries(Object.entries(fields).map(([key, select]) => [key, select.value]));
  const syncPose = () => {
    const special = Array.from(fields.pose.options).find((option) => option.value === "sport-stance");
    if (!special) return;
    special.hidden = special.disabled = fields.shirt.value !== "sport";
    if (special.disabled && fields.pose.value === special.value) fields.pose.value = "ready";
  };
  const load = () => {
    for (const [key, select] of Object.entries(fields)) select.value = saved[key];
    syncPose();
  };
  const live = node("p");
  live.setAttribute("role", "status");
  live.className = "rank-portrait__edit-status";
  const close = () => {
    form.hidden = true;
    open.hidden = false;
    open.setAttribute("aria-expanded", "false");
    open.focus();
  };
  const save = button("Save on this device");
  const cancel = button("Cancel");
  form.append(save, cancel);
  container.append(open, form, live);
  root.append(container);
  paint(saved);
  const openEditor = () => {
    if (!isCurrent()) return;
    live.classList.remove("is-error");
    live.textContent = "";
    load();
    form.hidden = false;
    open.setAttribute("aria-expanded", "true");
    open.hidden = true;
    fields.tone.focus();
  };
  open.addEventListener("click", openEditor);
  const view = doc.defaultView;
  const openFromSettings = () => {
    if (!isCurrent() || view?.location.hash !== "#edit-avatar") return;
    openEditor();
    const url = new URL(view.location.href);
    url.hash = "";
    view.history.replaceState(view.history.state, "", url);
  };
  view?.addEventListener("hashchange", openFromSettings);
  openFromSettings();
  form.addEventListener("change", () => { if (isCurrent()) { syncPose(); paint(read()); } });
  cancel.addEventListener("click", () => { if (!isCurrent()) return; paint(saved); close(); });
  save.addEventListener("click", () => {
    if (!isCurrent()) return;
    const next = availableStyle(read());
    if (!settings.save(next)) { live.classList.add("is-error"); live.textContent = "Couldn't save on this device. Your previous look is unchanged."; return; }
    saved = next;
    customized = true;
    updateTrigger();
    paint(saved);
    live.classList.remove("is-error");
    live.textContent = "Look saved on this device.";
    close();
  });
}

// Switch the profile view only. The caller supplies the already-resolved
// disciplines; this control never grants enrollment or changes progression.
export function addPortraitDisciplineSwitcher(root, {key, isCurrent, athleteId, disciplines, active, storage = () => window.localStorage}) {
  if (!key || !isCurrent() || !root || root.hidden || !athleteId) return false;
  const caption = root.querySelector(".rank-portrait__caption");
  const view = root.ownerDocument.defaultView;
  const choices = [...new Set(disciplines)].filter((value) => typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(value));
  if (!caption || !view || choices.length < 2 || !choices.includes(active)) return false;

  const doc = root.ownerDocument;
  const label = doc.createElement("label");
  label.className = "rank-portrait__discipline";
  const captionText = doc.createElement("span");
  captionText.textContent = "Combat discipline";
  const select = doc.createElement("select");
  for (const value of choices) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = value === "mma" ? "MMA" : value.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    select.append(option);
  }
  select.value = active;
  select.addEventListener("change", () => {
    const next = select.value;
    if (!isCurrent() || !choices.includes(next) || next === active) {
      select.value = active;
      return;
    }
    const url = new URL(view.location.href);
    url.searchParams.set("discipline", next);
    if (url.hash === "#edit-avatar") url.hash = "";
    try { storage().setItem(`sandman_active_discipline_${athleteId}`, next); } catch {}
    view.location.replace(url.toString());
  });
  label.append(captionText, select);
  caption.append(label);
  return true;
}
