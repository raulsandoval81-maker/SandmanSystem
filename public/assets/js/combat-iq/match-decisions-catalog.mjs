// No draft or fixture enters the hosted game. Add a bank only after its coach
// review and release validation. Loaded only for the current eligible pack.
const entries = Object.freeze({});
export async function loadMatchDecisionsBank(packId, age, fetchBank = fetch) {
  const url = Object.hasOwn(entries, packId) ? entries[packId] : null;
  if (!url || !Number.isInteger(age)) return [];
  const response = await fetchBank(url, {cache:"no-cache"});
  if (!response.ok) throw new Error("Match Decisions bank could not be loaded");
  const bank = await response.json();
  if (bank.packId !== packId || !Array.isArray(bank.scenarios)) throw new Error("Match Decisions bank does not match this ruleset");
  return bank.scenarios.filter(q => q?.packId === packId && Number.isInteger(q.minimumAge)
    && Number.isInteger(q.maximumAge) && q.minimumAge <= age && age <= q.maximumAge);
}
