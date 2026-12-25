// Adapters own authentication, destinations, attention and open/close state.
// Keep their live nodes (including localized labels and count subscriptions).
export function mountFrame({role, header, row = header, toggle, drawer, host, footer, caption}) {
  if (!header || !toggle || !drawer || header.hasAttribute("data-portal-header")) return;
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "/assets/css/portal-frame.css";
  document.head.append(style);
  header.dataset.portalHeader = role;
  row.dataset.portalRow = "";
  toggle.dataset.portalToggle = "";
  drawer.dataset.portalDrawer = role;
  toggle.setAttribute("aria-controls", drawer.id);
  if (toggle.parentElement === row) row.prepend(toggle);

  // Existing Parent and Athlete close controls already have translated labels.
  const close = drawer.querySelector(".parent-drawer-close,.athlete-drawer-close");
  if (!close) {
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "portal-dismiss";
    dismiss.setAttribute("aria-label", "Close navigation");
    dismiss.textContent = "×";
    dismiss.addEventListener("click", () => {
      toggle.click();
      toggle.focus();
    });
    drawer.prepend(dismiss);
  }

  const stamp = footer || document.createElement("footer");
  if (!footer) host.append(stamp);
  const label = caption || document.createElement("span");
  if (!caption) label.textContent = "Sandman System™ · " + role + " Experience";
  const crest = document.createElement("img");
  crest.src = "/assets/img/brand/sandman-combat-shield-transparent.png";
  crest.alt = "";
  crest.width = 28;
  crest.height = 32;
  crest.loading = "lazy";
  stamp.dataset.portalStamp = "";
  stamp.replaceChildren(crest, label);

  const opened = () => toggle.getAttribute("aria-expanded") === "true";
  const controls = () => [...drawer.querySelectorAll("a[href],button:enabled,summary,select:enabled,input:enabled")]
    .filter(node => node.tabIndex >= 0 && node.getClientRects().length);
  let wasOpen = opened();
  function synchronize() {
    const persistent = getComputedStyle(toggle).display === "none";
    if (persistent && opened()) toggle.click();
    drawer.toggleAttribute("data-persistent", persistent);
    drawer.inert = !persistent && !opened();
    if (opened() && !drawer.contains(document.activeElement)) controls()[0]?.focus();
    if (drawer.inert && (drawer.contains(document.activeElement) || document.activeElement === document.body) && wasOpen) toggle.focus();
    wasOpen = opened();
  }
  new MutationObserver(synchronize).observe(toggle, {attributes:true, attributeFilter:["aria-expanded"]});
  window.addEventListener("resize", synchronize);
  style.addEventListener("load", synchronize);
  synchronize();
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.key !== "Tab" || !opened()) return;
    const items = controls();
    const start = items[0], end = items.at(-1);
    if (!drawer.contains(document.activeElement) || document.activeElement === (event.shiftKey ? start : end)) {
      event.preventDefault();
      (event.shiftKey ? end : start)?.focus();
    }
  });
}
