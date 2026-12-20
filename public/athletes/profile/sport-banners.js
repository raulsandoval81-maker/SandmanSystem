// Use the normalized, assigned discipline already selected by the full profile.
const images = "/assets/img/pillars/";
const artBySport = new Map([
  ["wrestling", ["combat-hero-en-v1.png", "honor-hero-en-v1.png"]],
  ["boxing", ["combat-boxing-en-v1.png", "honor-boxing-en-v1.png"]],
  ["muay-thai", ["combat-muay-thai-en-v1.png", "honor-muay-thai-en-v1.png"]],
  ["mma", ["combat-mma-en-v1.png", "honor-mma-en-v1.png"]],
]);

export function renderSportBanners(doc, discipline) {
  const pair = artBySport.get(discipline);
  for (const [index, kind] of ["combat", "honor"].entries()) {
    const banner = doc.querySelector(`[data-progress-banner="${kind}"]`);
    const image = banner?.querySelector("img");
    if (!image) continue;
    if (pair) {
      image.src = images + pair[index];
    } else {
      image.removeAttribute("src");
    }
    banner.hidden = !pair;
  }
}
