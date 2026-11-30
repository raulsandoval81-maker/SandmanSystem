const STORAGE_KEY = "sandman-management-theme";
const root = document.documentElement;
const workspace = document.querySelector("[data-management-engine]");

function savedTheme() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "day" || value === "night" ? value : "day";
  } catch {
    return "day";
  }
}

function applyTheme(theme, button) {
  root.dataset.managementTheme = theme;
  if (button) {
    const night = theme === "night";
    button.textContent = night ? "Day appearance" : "Night appearance";
    button.setAttribute("aria-pressed", String(night));
  }
}

function engineNavigation(active) {
  const nav = document.createElement("nav");
  nav.className = "management-engine-switcher";
  nav.setAttribute("aria-label", "Management engines");
  const links = [
    ["pricing", "Pricing & Enrollment", "/management/pricing/"],
    ["proposal", "Proposal Management", "/connect/proposals/"],
    ["edge-case", "Exception Resolution", "/management/manual-edge-case-proposal/"],
    ["history", "Pipeline History", "/management/pipeline-history/"],
  ];
  for (const [id, label, href] of links) {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = label;
    if (id === active) link.setAttribute("aria-current", "page");
    nav.append(link);
  }
  const toggle = document.createElement("button");
  toggle.className = "management-theme-toggle";
  toggle.type = "button";
  toggle.setAttribute("aria-label", "Toggle Management appearance");
  toggle.addEventListener("click", () => {
    const next = root.dataset.managementTheme === "night" ? "day" : "night";
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* preference remains session-only */ }
    applyTheme(next, toggle);
  });
  nav.append(toggle);
  applyTheme(savedTheme(), toggle);
  return nav;
}

if (workspace) {
  document.body.classList.add("management-engine-workspace");
  const active = workspace.dataset.managementEngine;
  workspace.insertBefore(engineNavigation(active), workspace.firstElementChild);
}
