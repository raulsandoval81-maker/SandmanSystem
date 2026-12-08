// Match Athlete OS without mounting the drawer or touching trainer state.
try {
  document.documentElement.dataset.athleteTheme =
    localStorage.getItem("sandman-athlete-theme") === "night" ? "night" : "day";
} catch {
  document.documentElement.dataset.athleteTheme = "day";
}
