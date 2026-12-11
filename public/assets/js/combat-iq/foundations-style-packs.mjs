// This is a second restriction on the already eligible catalog, not an age
// override. The caller must pass only packs allowed by the active sport and
// profile policy and mark a pack ready only after loading its reviewed bank.
export function foundationsStylePacks(eligible, { age, activeDiscipline, readyPackIds = [] } = {}) {
  if (!Number.isInteger(age) || age < 0 || age > 120) return [];
  if (activeDiscipline !== "wrestling") return eligible.filter(pack => pack.sport === activeDiscipline);
  const defaultId = age < 14 ? "usaw-kids-folkstyle-2027" : "cif-central-hs-folkstyle-2027";
  const ready = new Set(readyPackIds);
  const normal = eligible.find(pack => pack.sport === "wrestling" && pack.id === defaultId);
  if (!normal) return [];
  const additional = eligible.filter(pack => pack.sport === "wrestling" && ready.has(pack.id)
    && (pack.style === "freestyle" || (age >= 14 && pack.style === "greco-roman")));
  return [normal, ...additional];
}
