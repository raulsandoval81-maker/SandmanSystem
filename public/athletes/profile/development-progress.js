import { memberXpProgress, memberXpMilestone } from "../../assets/js/athlete-cleanup-copy.js";
import { normalizeStaffContext } from "../../assets/js/staff-context.js";
import { athleteBeltArt } from "../../assets/js/athlete-collection-belt-art.js";

export function developmentSegments(xp, step, slots) {
  if (!(step > 0) || !Number.isFinite(step) || !Number.isInteger(slots) || slots < 1 || slots > 24) return [];
  const earned = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  return Array.from({length: slots}, (_, index) => Math.round(100 * Math.min(1, Math.max(0, earned / step - index))));
}

// Presentation only. The profile still owns earned XP, unit thresholds and access.
export function renderDevelopmentProgress(target, {kind, unitXP, step, capXP, slots, showThreshold = true}) {
  if (!target) return;
  const cap = Number.isFinite(step) && step > 0 ? Math.max(1, Math.round(step)) : 1;
  const xp = Number.isFinite(unitXP) ? Math.max(0, Math.min(cap, Math.round(unitXP))) : 0;
  const portion = xp / cap;
  const percent = Math.floor(portion * 100);
  const lane = kind === "honor" ? "Honor" : "Strength";
  target.setAttribute("role", "progressbar");
  target.setAttribute("aria-label", lane + " current unit");
  target.setAttribute("aria-valuemin", "0");
  target.setAttribute("aria-valuemax", String(showThreshold ? cap : 100));
  target.setAttribute("aria-valuenow", String(showThreshold ? xp : percent));
  target.setAttribute("aria-valuetext", showThreshold ? `${xp} of ${cap} XP (${percent}%)` : `${memberXpProgress(xp, cap).amount} (${percent}%)`);
  target.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
    <circle class="development-progress__track" cx="50" cy="50" r="43" fill="none"/>
    ${xp > 0 ? `<circle class="development-progress__fill" cx="50" cy="50" r="43" fill="none" pathLength="100"
      stroke-dasharray="${portion * 100} 100" transform="rotate(-90 50 50)"/>` : ""}
  </svg><span class="development-progress__percent" aria-hidden="true">${percent}%</span>`;
  const details = target.closest?.(".development-unit-details");
  const strip = details?.querySelector("[data-development-segments]");
  if (strip) {
    const segments = developmentSegments(capXP, step, slots);
    const complete = segments.filter(fill => fill === 100).length;
    strip.setAttribute("role", "img");
    strip.setAttribute("aria-label", `${lane}: ${complete} of ${segments.length} units complete`);
    strip.innerHTML = segments.map((fill, i) =>
      `<span class="development-unit-segment" aria-hidden="true" style="--unit-fill:${fill}%"><span>${i + 1}</span></span>`
    ).join("");
    details.hidden = false;
  }
  return showThreshold ? `${xp} / ${cap} XP` : memberXpProgress(xp, cap).amount;
}

// A secondary Combat lane must never borrow another discipline's earned progress.
export function selectProfileCombatLane(athlete, discipline, normalize) {
  const tracks = Object.entries(athlete.disciplines || {});
  const root = normalize(athlete.primaryDiscipline || athlete.discipline || athlete.art || athlete.sport || "");
  if (root && root === discipline) return athlete;
  const match = tracks.find(([key]) => normalize(key) === discipline)?.[1];
  if (match && typeof match === "object" && !Array.isArray(match)) return match;
  const declared = Array.isArray(athlete.disciplineIds) ? athlete.disciplineIds.map(normalize).filter(Boolean) : [];
  return !root && !tracks.length && declared.length <= 1 && (!declared.length || declared[0] === discipline) ? athlete : {};
}

export function profileCombatTier(combat) {
  for (const raw of [combat.tier, combat.progressionTier, combat.tierCode]) {
    const tier = String(raw ?? "").trim().match(/^(?:T|R)?([0-4])$/i);
    if (tier) return Number(tier[1]);
  }
  const byName = {apprentice:0,warrior:1,hero:2,champion:2,veteran:3,legend:4,master:4,mastery:4};
  for (const raw of [combat.rankName, combat.tierName, combat.rank]) {
    const key = String(raw ?? "").trim().toLowerCase();
    if (Object.hasOwn(byName, key)) return byName[key];
  }
  return 0;
}

export function profilePath2LegendBelt(tier, discipline) {
  const starter = ["boxing","muay-thai","kickboxing","karate","taekwondo"].includes(discipline)
    ? "belt-p2l-apprentice-gray" : "belt-p2l-apprentice";
  return [starter,"belt-p2l-warrior","belt-p2l-champion","belt-p2l-veteran","belt-p2l-legend"][tier] || starter;
}

// Identical staff profile numbers; only authenticated family-facing display changes.
export function formatCombatXp(value, maximum, {showThreshold = true} = {}) {
  if (!showThreshold) {
    const progress = memberXpProgress(value, maximum);
    return progress.percent == null ? progress.amount : `${progress.amount} · ${progress.percent}%`;
  }
  const xp = Math.max(0, Math.round(Number(value) || 0));
  const cap = Math.max(0, Math.round(Number(maximum) || 0));
  if (!Number.isFinite(xp) || !Number.isFinite(cap)) return "— XP";
  if (!cap) return `${xp} XP`;
  return `${xp} / ${cap} XP · ${Math.min(100,Math.floor(xp / cap * 100))}%`;
}

// Only the signed-in viewer's own active staff record can retain staff-only presentation.
// Profile authorization has already happened; this does not authorize reads or grant roles.
export async function staffXpThresholdDisplay({user, athlete, readOwnStaff, isCurrent}) {
  if (!user?.uid || user.isAnonymous || !athlete || !isCurrent()) return false;
  if (athlete.authUid === user.uid || (athlete.authUid == null && athlete.id === user.uid)) return false;
  try {
    const staff = normalizeStaffContext(await readOwnStaff(user.uid) || {});
    return isCurrent() && staff.status === "active" && ["coach","management","admin"].includes(staff.role);
  } catch { return false; }
}

export function renderMemberXpMilestone(anchor, xp, cap, showThreshold) {
  const box = anchor?.closest(".rank-box");
  if (!box) return;
  box.querySelector("[data-member-xp-milestone]")?.remove();
  if (showThreshold) return;
  const message = memberXpMilestone(xp, cap);
  if (!message) return;
  const el = box.ownerDocument.createElement("p");
  el.dataset.memberXpMilestone = "";
  el.className = "muted";
  el.textContent = message;
  box.append(el);
}

/** Reuse existing badges. Show only the latest promotion the signed-in profile can verify. */
export function renderCombatCollection(doc, athlete) {
  const badgeHost = doc.getElementById("combatCollectedBadges");
  const badgeShelf = doc.querySelector("[data-collected-badges]");
  if (badgeHost && badgeShelf && badgeShelf.parentElement !== badgeHost) badgeHost.replaceChildren(badgeShelf);

  const list = doc.getElementById("collectedBeltsList");
  const status = doc.getElementById("collectedBeltsStatus");
  const count = doc.getElementById("collectedBeltsCount");
  if (!list || !status) return;
  list.replaceChildren();
  list.hidden = true;
  if (count) count.textContent = "0 earned";
  status.textContent = "No verified belt award is available to display.";
  const award = athlete?.testing?.lastPromotion;
  const tier = String(athlete?.tier || "").toUpperCase();
  const rank = String(athlete?.rankName || "").trim();
  const fromTier = String(award?.fromTier || "").toUpperCase();
  const promotedTo = String(award?.toTier || "").toUpperCase();
  const from = /^T([0-3])$/.exec(fromTier);
  const to = /^T([1-4])$/.exec(promotedTo);
  if (!from || !to || Number(to[1]) !== Number(from[1]) + 1 || promotedTo !== tier ||
      !award.promotedAt || !award.fromCycleId || !award.toCycleId ||
      award.fromCycleId === award.toCycleId || !rank) return;
  const item = doc.createElement("li");
  item.textContent = rank + " belt";
  item.insertAdjacentHTML?.("afterbegin", athleteBeltArt(promotedTo, {
    youth: /^F8[_-]/i.test(String(athlete?.id || athlete?.athleteId || ""))
  }));
  list.append(item);
  list.hidden = false;
  if (count) count.textContent = "1 earned";
  status.textContent = "Latest verified promotion";
}
