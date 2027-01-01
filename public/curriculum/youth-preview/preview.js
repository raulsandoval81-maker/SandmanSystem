// Retired bookmarks resolve through the canonical role guard.
const params = new URLSearchParams(location.search);
const slug = new Map([["wrestling","wrestling"],["boxing","boxing"],["muay-thai","kickboxing"]]).get(params.get("discipline"));
const view = params.get("view");
if (view === "admin") location.replace("/admin/curriculum/");
else if (slug && view === "coach") location.replace("/coaches/cards/youth/z2h-" + slug + "/");
else if (slug && view === "athlete") location.replace("/athletes/arsenal/combat/z2h/" + slug + "/study/skilltree.html?id=" + encodeURIComponent(params.get("athleteId") || ""));
else document.querySelector("#status").textContent = "Curriculum unavailable.";
