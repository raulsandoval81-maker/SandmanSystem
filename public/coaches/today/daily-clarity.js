/* Displays existing count nodes only. No auth, data, XP or publishing logic. */
(function () {
  "use strict";
  const node = id => document.getElementById(id);
  const rawIds = ["count-strength","count-iron","count-conditioning","count-conditioning-requests"];
  const watched = [...rawIds,"count-management-notices","management-assessment-summary","dashboard-publish-status"];
  let elapsed = false;
  const count = id => {
    const value = node(id)?.textContent.trim() || "";
    return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
  };
  const missing = () => elapsed ? "Unavailable" : "…";
  function show(id, text, label) {
    const el = node(id);
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
    el.setAttribute("aria-label", label || text);
  }
  function refresh() {
    const values = rawIds.map(count);
    if (values.every(value => value !== null)) {
      const total = values.reduce((sum,value) => sum + value,0);
      show("strength-review-ping", values[0] + " Strength · " + total + " known", values[0] + " pending Strength, " + total + " known pending Strength, conditioning and Iron Room signals; Spartan session status inside review");
    } else if (node("count-strength")?.textContent === "Unavailable") show("strength-review-ping", "Unavailable");
    else show("strength-review-ping", missing(), "Strength review count " + (elapsed ? "unavailable" : "loading"));
    const management = count("count-management-notices");
    const summary = node("management-assessment-summary")?.textContent || "";
    const managementUnavailable = /unavailable/i.test(summary);
    show("management-review-ping", managementUnavailable ? "Unavailable" : management === null ? missing() : String(management));
    const error = /publish failed|no location scope available/i.test(node("dashboard-publish-status")?.textContent || "");
    const warn = node("dashboard-count-warning");
    if (warn) warn.hidden = !error;
  }
  const observer = new MutationObserver(refresh);
  watched.map(node).filter(Boolean).forEach(el => observer.observe(el,{subtree:true,childList:true,characterData:true}));
  refresh();
  setTimeout(() => {
    elapsed = true;
    refresh();
    for (const id of ["count-honor","count-recognition","count-testing"]) {
      const el = node(id);
      if (el && count(id) === null) show(id,"Unavailable");
    }
  },15000);
})();
