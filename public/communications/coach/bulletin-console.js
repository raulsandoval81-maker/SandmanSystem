import { functions, httpsCallable } from "/assets/js/firebase-init-para.js";
import { esc } from "../shared/announcements-ui.js";
const callable = httpsCallable(functions, "bulletin");
export async function request(values) {
  return (await callable({ ...values, role: "coach" })).data;
}

export async function targets(prefix) {
  const field = (name) => document.getElementById(prefix + "-" + name);
  const location = field("facility"),
    journey = field("journey"),
    preview = field("preview");
  const label = (el) => el.selectedOptions[0]?.textContent.trim();
  function update() {
    const resource = field("category")?.value === "Family Resource";
    journey.disabled = resource;
    if (resource) journey.value = "all";
    preview.textContent = location.value
      ? "Recipient preview · " +
        [
          label(location),
          label(field("audience-type")),
          field("scope").value === "all"
            ? "All disciplines"
            : label(field("discipline")),
          label(journey),
        ].join(" · ") +
        " · Enrolled recipients only. Nothing sent."
      : "Choose an authorized facility to preview recipients.";
  }
  document.addEventListener("change", update);
  const { locations } = await request({ action: "facilities" });
  for (const id of locations) location.add(new Option(id, id));
  if (locations.length === 1) location.value = locations[0];
  update();
  if (!locations.length)
    preview.textContent =
      "No verified publishing facility. Contact your administrator.";
  return async (data) => {
    if (!location.value) throw Error("Choose a facility.");
    const result = await request({
      ...data,
      action: "publish",
      locationId: location.value,
      journey: journey.value,
    });
    journey.value = "all";
    setTimeout(update);
    return result;
  };
}
export function moderation(item) {
  if (item.athleteId || item.athleteUid || item.kind === "lane") return "";
  const button = (action, label) =>
    '<button type="button" class="btn" data-action="' +
    action +
    '">' +
    label +
    "</button>";
  return (
    '<div class="actions" data-post="' +
    esc(item.id) +
    '" data-pinned="' +
    !!item.pinned +
    '" data-title="' +
    esc(item.title) +
    '" data-message="' +
    esc(item.message) +
    '">' +
    button("pin", item.pinned ? "Unpin" : "Pin") +
    button(
      item.archived ? "unarchive" : "archive",
      item.archived ? "Restore" : "Archive",
    ) +
    button("edit", "Edit") +
    button("delete", "Delete") +
    "</div>"
  );
}
export function bindModerator(reload) {
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-post] button[data-action]");
    if (!button) return;
    const {
      post: id,
      pinned,
      title,
      message,
    } = button.closest("[data-post]").dataset;
    const { action } = button.dataset;
    const payload = { id, action };
    if (action === "pin") payload.pinned = pinned !== "true";
    else if (action === "edit") {
      payload.title = prompt("Edit title", title);
      if (!payload.title) return;
      payload.message = prompt("Edit message", message);
      if (!payload.message) return;
    } else if (!confirm(button.textContent + " this notice?")) return;
    button.disabled = true;
    try {
      await request(payload);
      await reload();
    } catch (error) {
      alert(error.message);
    } finally {
      button.disabled = false;
    }
  });
}
