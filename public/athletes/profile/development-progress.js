// Presentation only. The profile still owns earned XP, unit thresholds and access.
export function renderDevelopmentProgress(target, {kind, unitXP, step}) {
  if (!target) return;
  const cap = Number.isFinite(step) && step > 0 ? Math.max(1, Math.round(step)) : 1;
  const xp = Number.isFinite(unitXP) ? Math.max(0, Math.min(cap, Math.round(unitXP))) : 0;
  const portion = xp / cap;
  const percent = Math.floor(portion * 100);
  const lane = kind === "honor" ? "Honor" : "Strength";
  target.setAttribute("role", "progressbar");
  target.setAttribute("aria-label", lane + " current unit");
  target.setAttribute("aria-valuemin", "0");
  target.setAttribute("aria-valuemax", String(cap));
  target.setAttribute("aria-valuenow", String(xp));
  target.setAttribute("aria-valuetext", `${xp} of ${cap} XP (${percent}%)`);
  target.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
    <circle class="development-progress__track" cx="50" cy="50" r="43" fill="none"/>
    ${xp > 0 ? `<circle class="development-progress__fill" cx="50" cy="50" r="43" fill="none" pathLength="100"
      stroke-dasharray="${portion * 100} 100" transform="rotate(-90 50 50)"/>` : ""}
  </svg><span class="development-progress__percent" aria-hidden="true">${percent}%</span>`;
  return `${xp} / ${cap} XP`;
}
