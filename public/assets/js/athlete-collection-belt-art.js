// Decorative art only: this module does not determine earned awards or rank.
const PALETTES = {
  youth: ["#f4f1e8", "#e4d2b4", "#f4ca52", "#f19442", "#40996c"],
  older: ["#f4f1e8", "#4779d1", "#8558aa", "#805342", "#262626"],
};
const GRAY = "#9ca3af";
const STRIKING = new Set(["boxing", "kickboxing", "muay-thai", "muaythai", "karate", "taekwondo"]);

export function athleteBeltArt(tier, { youth = false, discipline = "" } = {}) {
  if (!/^T[0-4]$/.test(tier)) return "";
  const index = Number(tier.slice(1));
  const track = youth ? PALETTES.youth : PALETTES.older;
  const fill = index === 0 && STRIKING.has(discipline.toLowerCase()) ? GRAY : track[index];
  const trim = youth && index === 4 ? "#d6dbe0" : "#c4a163";
  return `<svg class="athlete-belt-art" aria-hidden="true" focusable="false" width="148" height="38" viewBox="0 0 240 62" xmlns="http://www.w3.org/2000/svg">
  <rect x="2" y="9" width="236" height="44" rx="6" fill="${fill}" stroke="#292521" stroke-width="2"/>
  <path d="M10 16h220M10 46h220" stroke="#1c1714" stroke-opacity=".45" stroke-dasharray="2 2"/>
  <rect x="77" y="10" width="86" height="42" rx="4" fill="#171411" stroke="${trim}" stroke-width="2"/>
  <text x="120" y="28" fill="#f4d69c" font-family="system-ui,sans-serif" font-weight="800" font-size="12" text-anchor="middle">SANDMAN</text>
  <text x="120" y="42" fill="#f4d69c" font-family="system-ui,sans-serif" font-weight="800" font-size="12" text-anchor="middle">COMBAT</text>
</svg>`;
}
