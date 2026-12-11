// Explicit, release-authorized banks only. This catalog never loads review
// sheets, unpublished drafts, or other age/ruleset banks.
const entries = Object.freeze({
  "usaw-kids-folkstyle-2027": "/data/combat-iq/v2/match-decisions-usaw-kids-folkstyle-2027.json",
  "cif-central-hs-folkstyle-2027": "/data/combat-iq/v2/match-decisions-cif-central-hs-folkstyle-2027.json",
  "usaw-freestyle-iq1-2027": "/data/combat-iq/v2/match-decisions-usaw-freestyle-iq1-2027.json",
  "usaw-greco-roman-iq1-2027": "/data/combat-iq/v2/match-decisions-usaw-greco-roman-iq1-2027.json",
  "usa-boxing-core-2026": "/data/combat-iq/v2/match-decisions-usa-boxing-core-2026.json",
  "ifma-youth-core-2026": "/data/combat-iq/v2/match-decisions-ifma-youth-core-2026.json"
});
export async function loadMatchDecisionsBank(packId, age, fetchBank = fetch) {
  const url = Object.hasOwn(entries, packId) ? entries[packId] : null;
  if (!url || !Number.isInteger(age)) return [];
  const response = await fetchBank(url, {cache:"no-cache"});
  if (!response.ok) throw new Error("Match Decisions bank could not be loaded");
  const bank = await response.json();
  if (bank.packId !== packId || !Array.isArray(bank.scenarios)) throw new Error("Match Decisions bank does not match this ruleset");
  return bank.scenarios.filter(q => (q?.reviewStatus !== "owner-authorized-post-launch-review" || bank.releaseAuthorization === "owner-authorized-post-launch-review") && q?.packId === packId && Number.isInteger(q.minimumAge)
    && Number.isInteger(q.maximumAge) && q.minimumAge <= age && age <= q.maximumAge);
}
