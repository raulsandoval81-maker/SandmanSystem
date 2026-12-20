// Display colors only. Never changes rank, XP, or earned stripes.
export function youthCurrentBeltClass(rank, discipline) {
  const label = String(rank || "").trim().toLowerCase();
  const sport = String(discipline || "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (label === "shadow") {
    if (["wrestling", "submission-grappling", "grappling", "bjj", "judo"].includes(sport)) return "belt-youth-shadow-white";
    if (["boxing", "muay-thai", "muaythai", "kickboxing"].includes(sport)) return "belt-youth-shadow-gray";
    return "";
  }
  const ranks = {prospect:"prospect", competitor:"competitor", contender:"contender", champion:"champion"};
  return Object.hasOwn(ranks,label) ? "belt-youth-" + ranks[label] : "";
}
