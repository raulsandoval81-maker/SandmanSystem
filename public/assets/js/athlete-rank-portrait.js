import { renderDigitalBelt } from "./digital-belt.js";

// Presentation only. The signed-in profile supplies its existing rank and belt model.
const beltClassPattern = /^belt-(?:z2h|p2l|q2m|r2g)-[a-z-]+$/;
const shirtColorPattern = /^(?:#[0-9a-f]{3}(?:[0-9a-f]{3})?|white|gray|grey|black|yellow|orange|green|blue|purple|brown|gold|red)$/i;
const sportTop = (back = false) => `<g class="portrait-sport-top" fill="#181d25" stroke="#10151b" stroke-width="2.7" stroke-linejoin="round">
  <path d="${back ? "M100 99q32 19 64 0l13 2q-3 23-8 32l-5 39h-64l-5-39q-5-9-8-32z" : "M100 100q8 24 32 25 24-1 32-25l11 4q-2 23-7 31l-4 38h-64l-4-38q-5-8-7-31z"}"/>
  <path d="m98 103-7 3 9 31 4 33m62-67 7 3-9 31-4 33" fill="none" stroke="var(--portrait-shirt)" stroke-width="4"/>
</g>`;
const glovePair = (x,y) => `<g class="kit-boxing" fill="#171b23" stroke="#080e14" stroke-width="2.2">
  <ellipse cx="${x}" cy="${y}" rx="12" ry="14"/><ellipse cx="${264-x}" cy="${y}" rx="12" ry="14"/>
  <path d="M${x-8} ${y+6}h16m${264-2*x-16} 0h16" fill="none" stroke="var(--portrait-shirt)" stroke-width="3"/>
</g>`;
const wrapPair = (x,y) => `<g class="kit-muay-thai" fill="none" stroke="var(--portrait-shirt)" stroke-width="2.5" stroke-linecap="round">
  <path d="M${x-7} ${y}h14m-13 4h12m${264-2*x-13} -4h14m-13 4h12"/>
</g>`;
const mmaGlovePair = (x,y) => `<g class="kit-mma mma-glove-detail" stroke-linejoin="round">
 ${[false,true].map(mirror=>`<g transform="${mirror?'translate(264 0) scale(-1 1) ':''}translate(${x} ${y})">
  <path d="M-7-7Q-4-12 2-11Q8-10 9-5L8 1Q6 5 4 6L4 10H-6l-1-5-3-2Q-12 0-10-3z" fill="#1b2130" stroke="#10141d" stroke-width="1.6"/>
  <path d="M-6-7Q0-11 6-7L5-3Q-1-4-6-1z" fill="#434454"/>
  <path d="M-5 2q5-2 10 0l-1 2h-8z" fill="var(--portrait-side,#a7765b)" stroke="none"/>
  <path d="M-6 6h9" fill="none" stroke="var(--portrait-shirt)" stroke-width="1.6" stroke-linecap="round"/>
 </g>`).join("")}
</g>`;
const armInk = 'fill="var(--portrait-side,#a7765b)" stroke="#322a2e" stroke-width="2.7" stroke-linejoin="round"';
// Full-body art cannot reuse the casual arms: the cropped tee silhouette
// ends at the wrists and relies on the tee sleeves to connect the shoulders.
const pairedSportArms = (outline, details) =>
  [false, true].map((mirror) => `<g${mirror ? ' transform="translate(264 0) scale(-1 1)"' : ''}>
    <path ${armInk} d="${outline}"/>
    <path d="${details}" fill="none" stroke="#65473d" stroke-width="1.5" stroke-linecap="round"/>
  </g>`).join("");
const sportEaseArms = pairedSportArms(
  "M102 106 Q86 100 77 114 Q70 124 69 137 L64 158 Q61 166 62 173 Q63 182 69 184 Q75 186 78 180 L81 170 Q83 166 79 163 L89 140 L100 122 Z",
  "M78 170 Q74 168 73 174 M66 175 L68 179 M70 175 L72 180"
);
const sportReadyArms = pairedSportArms(
  "M89 108 Q81 107 76 118 L68 138 Q61 153 68 160 Q75 167 84 159 Q89 154 91 142 L98 119 Q103 117 105 111 Q106 105 100 102 Q94 99 90 105 Z",
  "M91 110 L97 113 M95 106 L101 109"
);
const sportBackArms = pairedSportArms(
  "M101 104 Q89 101 80 94 L64 63 L65 55 L62 48 Q60 42 55 42 Q48 41 47 48 Q46 54 49 62 L50 68 L61 103 Q73 120 93 126 L101 115 Z",
  "M51 57 L55 59 L59 56 M51 50 L54 52"
);
const sportStances = `<g class="portrait-sport-stance">
  <g class="kit-wrestling"><path ${armInk} d="M100 108q-13-6-25 7l-26 32q-5 2-8 8-3 6 2 11 6 4 11 0l9-10 15-13 13-9 9-16zM164 108q13-6 25 7l26 32q5 2 8 8 3 6-2 11-6 4-11 0l-9-10-15-13-13-9-9-16z"/><path d="m45 157 7 4m-8 0 5 3m170-7-7 4m8 0-5 3" stroke="#6b4d3e" fill="none" stroke-width="1.5"/></g>
  <g class="kit-boxing"><path ${armInk} d="M88 110q-16 7-19 30-1 13 9 14 8-1 10-12l13-30-11-10zM176 110q16 7 19 30 1 13-9 14-8-1-10-12l-13-30 11-10z"/>${glovePair(94,100).replace('class="kit-boxing"','')}</g>
  <g class="kit-muay-thai"><path ${armInk} d="M84 113q-18 8-16 22 1 7 9 8 10 0 13-9l5-21 2-14q0-6-6-6-6 1-7 8zm96 0q18 8 16 22-1 7-9 8-10 0-13-9l-5-21-2-14q0-6 6-6 6 1 7 8z"/>${wrapPair(89,108).replace('class="kit-muay-thai"','')}</g>
  <g class="kit-mma"><path ${armInk} d="M86 112 65 129q-7 5-6 13t10 8l17-8q8-6 11-14l9-20-12-7zM178 112l21 17q7 5 6 13t-10 8l-17-8q-8-6-11-14l-9-20 12-7z"/>${mmaGlovePair(94,110).replace('class="kit-mma"','')}</g>
</g>`;
const sportLegs = `<g class="portrait-sport-legs">
  <ellipse cx="132" cy="282" rx="54" ry="6" fill="#0c1319" opacity=".65"/>
  <path d="M103 205h25l-5 34-5 31 4 9h-27l4-11-1-31zM161 205h-25l5 34 5 31-4 9h27l-4-11 1-31z" fill="var(--portrait-side,#a7765b)" stroke="#322a2e" stroke-width="2.5"/>
  <g class="kit-wrestling">
    <path d="M101 161h62l3 56-27 1-7-21-7 21-27-1z" fill="#181d25" stroke="#10151b" stroke-width="2.8"/>
    <path d="m102 169-2 42m62-42 2 42" fill="none" stroke="var(--portrait-shirt)" stroke-width="4"/>
  </g>
  <g class="kit-boxing">
    <path d="M97 165h70l7 62-32 3-10-31-10 31-32-3z" fill="#212530" stroke="#10151b" stroke-width="2.8"/>
    <path d="m99 174-6 49m72-49 6 49" fill="none" stroke="var(--portrait-shirt)" stroke-width="5"/>
  </g>
  <g class="kit-muay-thai">
    <path d="M98 165h68l13 47q-15 12-40 7l-7-17-7 17q-25 5-40-7z" fill="#202731" stroke="#10151b" stroke-width="2.8"/>
    <path d="M88 211q13 8 35 6m18 0q22 2 35-6" fill="none" stroke="var(--portrait-shirt)" stroke-width="4"/>
  </g>
  <g class="kit-mma">
    <path d="M97 165h70l7 56-34 2-8-22-8 22-34-2z" fill="#181d25" stroke="#10151b" stroke-width="2.8"/>
    <path class="portrait-old-mma-trim" d="M98 171h68m-62 14-10 29m66-29 10 29" fill="none" stroke="var(--portrait-shirt)" stroke-width="3.5" stroke-linecap="round"/>
    <path class="portrait-old-mma-lace" d="m130 172-3 5m7-5 3 5" stroke="#c3cad4" stroke-width="1.5" fill="none"/>
  </g>
  <g class="kit-laced-shoes" fill="#161b24" stroke="#0d131a" stroke-width="2.5">
    <path d="M100 251h20v22l6 7q-1 4-31 3l-5-3 9-10zM164 251h-20v22l-6 7q1 4 31 3l5-3-9-10z"/>
    <path d="m95 279 28 1m46-1-28 1m-38-20 13 6m-1-7-11 7m44-6 13 6m-1-7-11 7" fill="none" stroke="var(--portrait-shirt)" stroke-width="1.8"/>
  </g>
</g>`;

const classicMatSinglet = (back=false) => `<g class="portrait-wrestling-singlet kit-wrestling" stroke-linejoin="round">
  <path d="${back?'M103 98 113 96Q132 122 151 96L161 98Q158 118 168 130L161 154Q163 178 164 202L138 204 132 188 126 204 100 202Q100 177 103 154L96 130Q106 116 103 98Z':'M103 98 112 97Q116 129 132 129Q148 129 152 97L161 98Q158 118 168 130L161 154Q163 178 164 202L138 204 132 188 126 204 100 202Q100 177 103 154L96 130Q106 116 103 98Z'}" fill="var(--portrait-singlet-fill,#302744)" stroke="#10151b" stroke-width="2.7"/>
  <path d="M112 98Q116 ${back?118:129} 132 ${back?119:129}Q148 ${back?118:129} 152 98M103 100q2 18-6 29l6 25-2 47m60-101q-2 18 6 29l-6 25 2 47M101 201l24 1m14 0 24-1" fill="none" stroke="var(--portrait-shirt)" stroke-width="2.25"/>
  <path d="M102 197h23m15 0h22" fill="none" stroke="#ded7ee" stroke-opacity=".68" stroke-width="1.1"/>
</g>`;
const softenedSportTop = (back=false) => `<g class="portrait-soft-sport-waist">
  <path d="${back?'M100 99q32 19 64 0l13 2q-3 23-8 32l-5 31q-32 11-64 0l-5-31q-5-9-8-32z':'M100 100q8 24 32 25 24-1 32-25l11 4q-2 23-7 31l-4 29q-32 11-64 0l-4-29q-5-8-7-31z'}" fill="#181d25"/>
  <path d="${back?'M100 99q32 19 64 0l13 2q-3 23-8 32l-5 31m-64 0-5-31q-5-9-8-32l13-2':'M100 100q8 24 32 25 24-1 32-25l11 4q-2 23-7 31l-4 29m-64 0-4-29q-5-8-7-31l11-4'}" fill="none" stroke="#10151b" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M100 163q32 8 64 0l1 7q-33 9-66 0z" fill="#272b3a"/>
  <path d="M100 164q32 8 64 0" fill="none" stroke="#a6acc0" stroke-opacity=".36" stroke-width="1.3"/>
  <path d="m98 103-6 4q2 15 7 29l4 27m63-60 6 4q-2 15-7 29l-4 27" fill="none" stroke="var(--portrait-shirt)" stroke-width="3.4" stroke-linecap="round"/>
  ${back?'':'<path class="kit-mma" d="m128 171 4 3 4-3m-4 3-3 5m3-5 3 5" stroke="#a6acc0" stroke-width="1.25" fill="none" stroke-linecap="round"/>'}
</g>`;

const gearMarks={
 'sport-stance':{elbow:[75,137,-30],wrap:[90,106,18]},
 'ease':{elbow:[75,136,10],wrap:[72,173,8]},
 'ready':{elbow:[73,147,12],wrap:[97,109,24]},
 'victory':{elbow:[68,105,-29],wrap:[55,53,-10]}
};
function addProtectiveGear(art,pose){
const root=art.querySelector('svg');
root.querySelector('.thai-gear')?.remove();
const a=gearMarks[pose]||gearMarks['sport-stance'];
const elbow=(x,y,deg)=>`<g class="demo-elbow" transform="translate(${x} ${y}) rotate(${deg})"><rect x="-9" y="-7" width="18" height="14" rx="4" fill="#171c26" stroke="#10151b" stroke-width="1.4"/><path d="M-6 1q6 4 12 0" fill="none" stroke="var(--portrait-shirt)" stroke-opacity=".78" stroke-width="1.7"/></g>`;
const knee=(x,y,deg)=>`<g class="demo-knee" transform="translate(${x} ${y}) rotate(${deg})"><rect x="-10" y="-10" width="20" height="22" rx="5" fill="#171c26" stroke="#10151b" stroke-width="1.6"/><path d="M-7-4q7-4 14 0v8q-7 4-14 0z" fill="#36334a"/><path d="M-6-3q6-3 12 0" fill="none" stroke="var(--portrait-shirt)" stroke-width="1.4"/></g>`;
const wrap=(x,y,deg)=>`<g class="demo-hand-wrap" transform="translate(${x} ${y}) rotate(${deg})"><path d="M-5-8q4-3 9-1l4 7-2 3-1 8h-11l-1-12z" fill="#e0d9d1" stroke="#202531" stroke-width="1.5" stroke-linejoin="round"/><path d="M-6-1h12m-12 4h11m-10 4h9" stroke="#786b84" stroke-width="1.1"/><path d="M-5 4h10" stroke="var(--portrait-shirt)" stroke-width="1.4"/></g>`;
let group=document.createElementNS('http://www.w3.org/2000/svg','g');group.setAttribute('class','thai-gear');
group.innerHTML=knee(109,235,6)+knee(155,235,-6)+elbow(...a.elbow)+elbow(264-a.elbow[0],a.elbow[1],-a.elbow[2])+wrap(...a.wrap)+wrap(264-a.wrap[0],a.wrap[1],-a.wrap[2]);root.append(group);
}

function addMmaGuards(a,pose){
 const svg=a.querySelector('svg'), rear=pose==='victory';
 const shinguard=(side)=>`<g class="mma-shin" ${side?'transform="translate(264 0) scale(-1 1)"':''}>
 ${rear?`<path d="M99 239q11 4 24 0l-1 7q-12 3-23 0zm0 17q9 4 21 0l-1 7q-10 3-20 0z" fill="#202536" stroke="#10151b" stroke-width="1.35"/>
 <path d="M102 243h8m-8 17h7" stroke="var(--portrait-shirt)" stroke-width="1.65" stroke-linecap="round"/>`:`<path d="M100 234q12-5 25 2l-4 16-3 17 4 6q-11 6-27 0l5-9z" fill="#171b28" stroke="#10141d" stroke-width="2" stroke-linejoin="round"/>
 <path d="M104 237q9-3 17 1l-5 24 1 6-9 3-6-2z" fill="#323148"/>
 <path d="M103 240q9-4 16 0m-18 30q8 4 15 0" stroke="var(--portrait-shirt)" stroke-width="2.1" stroke-linecap="round" fill="none"/>`}
 </g>`;
 const g=document.createElementNS('http://www.w3.org/2000/svg','g');
 g.setAttribute('class','mma-shin-pair');g.setAttribute('data-view',rear?'straps':'pads');
 g.innerHTML=shinguard(false)+shinguard(true);svg.append(g);
}


export function positionSportAccessories(art, pose, shirt) {
  const svg = art?.querySelector?.("svg");
  if (!svg) return;
  svg.querySelector(".thai-gear")?.remove();
  svg.querySelector(".mma-shin-pair")?.remove();
  if (shirt !== "sport") return;
  const lane = art.getAttribute("data-sport-kit");
  if (lane === "mma") addMmaGuards(art, pose);
  if (lane === "muay-thai") addProtectiveGear(art, pose);
  if (lane === "wrestling") {
    addProtectiveGear(art, pose);
    const layer = svg.querySelector(".thai-gear");
    const pads = [...layer.querySelectorAll(".demo-knee")];
    const chosen = pose === "victory" ? pads[0] : pads[1];
    for (const item of [...layer.children]) if (item !== chosen) item.remove();
  }
}
const portraitArt = `<svg viewBox="0 0 264 198" aria-hidden="true" focusable="false">
  <path class="portrait-arena-lines" d="M29 183h206M55 170h154" stroke="var(--portrait-moon-reflection,#c9a64a)" stroke-opacity=".22" fill="none"/>
  <circle class="portrait-moon" cx="132" cy="97" r="81" fill="var(--portrait-moon-fill,#151e25)" stroke="var(--portrait-moon-edge,#8e783c)" stroke-width="1.5"/>
  <path class="portrait-casual-pants" d="M101 168h62l9 30H92z" fill="#1d242e"/>
  ${sportLegs}
  <g class="portrait-front">
  <path class="portrait-pose-ease" d="M91 108 68 122 62 164 80 172 95 139Z M173 108 196 122 202 164 184 172 169 139Z" fill="var(--portrait-side,#a7765b)" stroke="#322a2e" stroke-width="3"/>
  <path class="portrait-casual-top" d="M98 100q34 18 68 0l31 19-14 28-13-7-5 43H99l-5-43-13 7-14-28z" fill="var(--portrait-shirt-body,var(--portrait-shirt))" stroke="#121821" stroke-width="3"/>
  <g class="portrait-sport-arms portrait-sport-arms-ease">${sportEaseArms}</g>
  ${sportTop()}${softenedSportTop()}${classicMatSinglet()}
  <g class="portrait-sport-arms portrait-sport-arms-ready">${sportReadyArms}</g>
  <path d="M112 89v15q20 14 40 0V89z" fill="var(--portrait-shadow,#8e604b)" stroke="#352b2b" stroke-width="3"/>
  <path d="M106 63q-10 0-9 9t10 10m51-19q10 0 9 9t-10 10" fill="var(--portrait-side,#a7765b)" stroke="#432f2c" stroke-width="2"/>
  <path class="portrait-face-original" d="M105 56q3-21 27-23 25 1 27 23l-1 21q-4 21-26 25-22-4-26-25z" fill="var(--portrait-face,#be8a6c)" stroke="#402e2d" stroke-width="3"/>
  <path class="portrait-face-female" d="M105 56q3-21 27-23 25 1 27 23l-2 20q-4 13-13 21-12 8-24 0-9-8-13-21z" fill="var(--portrait-face,#be8a6c)" stroke="#402e2d" stroke-width="2.6"/>
  <path class="portrait-hair-short" d="M103 66V51q4-24 29-24 27 0 29 24v15l-7-7-1-15q-18 12-42 8l0 12z" fill="#21242b"/>
  <path class="portrait-hair-curls" d="M102 63q-9-10 0-16-3-10 8-13 1-9 13-6 8-8 17-1 12-3 16 7 12 0 10 11 6 8-5 18l-5-12q-7 4-13-1-7 5-14 0-7 5-17 1z" fill="#21242b"/>
  <path class="portrait-hair-buzz" d="M104 61V54q3-23 28-23 25 0 28 23v7q-6-17-28-18-22 1-28 18z" fill="#323039"/>
  <g class="portrait-shirt-raglan">
    <path d="M98 100 67 119l14 28 13-7 14-33zM166 100l31 19-14 28-13-7-14-33z" fill="var(--portrait-shirt)" stroke="#121821" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="m98 105 8 3-12 32m72-35-8 3 12 32" fill="none" stroke="#eee0b9" stroke-opacity=".61" stroke-width="1.5"/>
  </g>
  <g class="portrait-shirt-training">
    <path d="m97 132 8 9 5 39h-11zM167 132l-8 9-5 39h11z" fill="#101924" fill-opacity=".48"/>
    <path d="m87 114-10 7 4 6 11-7m90-6 10 7-4 6-11-7" fill="#f9e9bf" fill-opacity=".65"/>
    <path d="m99 116-9 7m84-7 9 7" stroke="#1c242c" stroke-opacity=".55" stroke-width="2"/>
  </g>
  <g class="portrait-pose-ready" fill="var(--portrait-side,#a7765b)" stroke="#322a2e" stroke-width="2.7" stroke-linejoin="round">
    <path d="M78 132 67 145q-5 14 5 18 7 2 12-6l13-34q6-3 7-10 0-7-6-9-5-1-8 4l-3 7-8 18z"/>
    <path d="M186 132 197 145q5 14-5 18-7 2-12-6l-13-34q-6-3-7-10 0-7 6-9 5-1 8 4l3 7 8 18z"/>
    <path d="m91 115 6 3m76-3-6 3" fill="none" stroke="#65473d" stroke-width="1.5"/>
  </g>
<g class="portrait-extra-hair demo-pony" stroke="#24202a" stroke-width="1.8">
<path d="M155 48q18-4 21 15 3 15 10 24-12 3-17-8-3-11-11-11z" fill="#34303a"/>
<path d="M103 64V52q0-24 29-24t30 23v12l-7-7q-4-3-8-15-13 17-34 14l-4 12z" fill="#2c2730"/>
<path d="m160 57 5 4" stroke="var(--portrait-shirt)" stroke-width="3"/>
</g>
<g class="portrait-extra-hair demo-braid" fill="#302a33" stroke="#24202a" stroke-width="1.8">
<path d="M103 54q-10 10-8 25l-5 17 3 9 8-7 4-20zM161 54q10 10 8 25l5 17-3 9-8-7-4-20z"/>
<path d="M103 63V53q0-24 29-25 28 1 29 25v10q-8-4-10-14-9-2-19-12-10 10-19 12-3 11-10 14z"/>
<path d="m93 97 7 3m64 0 7-3" fill="none" stroke="var(--portrait-shirt)" stroke-width="2.5"/>
</g>
  <path d="M114 69h8m20 0h8m-23 16q5 2 10 0" stroke="#3f2c2b" stroke-width="2" stroke-linecap="round" fill="none"/>
  <g class="sport-hands sport-hands-ease">${glovePair(72,172)}${wrapPair(73,163)}${mmaGlovePair(72,176)}</g>
  <g class="sport-hands sport-hands-ready">${glovePair(96,108)}${wrapPair(94,117)}${mmaGlovePair(96,109)}</g>
  ${sportStances}
  <path class="portrait-casual-seam" d="M98 159h68m-71-20 2 19m72-19-2 19" stroke="#10151b" stroke-opacity=".40" fill="none"/>
  </g>
  <g class="portrait-back">
    <g class="portrait-sport-arms portrait-sport-arms-back">${sportBackArms}</g>
    <g class="portrait-casual-arms" fill="var(--portrait-side,#a7765b)" stroke="#322a2e" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M90 105 76 94 63 62l1-8-3-7q-3-6-8-5-5 1-5 6l2 10 1 8 10 36 15 18z"/>
      <path d="M174 105 188 94 201 62l-1-8 3-7q3-6 8-5 5 1 5 6l-2 10-1 8-10 36-15 18z"/>
      <path d="m51 58 5 1 5-3m152 2-5 1-5-3" fill="none" stroke="#65473d" stroke-width="1.35"/>
    </g>
    <path class="portrait-casual-top" d="m101 99 12-4h38l12 4 19-7 16 18-23 25-9-4-3 52h-62l-3-52-9 4-23-25 16-18z" fill="var(--portrait-shirt-body,var(--portrait-shirt))" stroke="#121821" stroke-width="3" stroke-linejoin="round"/>
    <g class="portrait-shirt-raglan" fill="var(--portrait-shirt)" stroke="#121821" stroke-width="2.2" stroke-linejoin="round">
      <path d="m102 99-20-7-16 18 23 25 9-4 12-28z"/>
      <path d="m162 99 20-7 16 18-23 25-9-4-12-28z"/>
    </g>
    <g class="portrait-shirt-training" fill="none" stroke="#eee0b9" stroke-opacity=".63" stroke-width="2.5">
      <path d="m87 100-11 11m101-11 11 11M99 147l5 29m61-29-5 29"/>
    </g>
    ${sportTop(true)}${softenedSportTop(true)}${classicMatSinglet(true)}
    <path d="M112 85v15q20 13 40 0V85z" fill="var(--portrait-shadow,#8e604b)" stroke="#352b2b" stroke-width="2.5"/>
    <path d="M106 65q-9 0-8 8t8 9m52-17q9 0 8 8t-8 9" fill="var(--portrait-side,#a7765b)" stroke="#432f2c" stroke-width="2"/>
    <path d="M105 55q3-23 27-23 25 0 27 23l-1 21q-4 21-26 26-22-5-26-26z" fill="var(--portrait-face,#be8a6c)" stroke="#402e2d" stroke-width="2.6"/>
    <path class="portrait-hair-short" d="M103 67V52q3-25 29-25 24 0 29 25v16q-1 20-13 25-17 5-31-1-12-6-14-25z" fill="#21242b"/>
    <path class="portrait-hair-curls" d="M103 66q-8-10-2-17-2-10 9-13 1-10 13-7 8-8 17-1 12-3 16 7 12 0 10 11 6 8-4 19 2 12-7 16 0 9-11 10-6 8-14 2-12 4-15-4-12 0-11-10-6-4-1-13z" fill="#21242b"/>
    <path class="portrait-hair-buzz" d="M104 60q1-30 28-30 26 0 28 30l-3 14q-4 15-25 18-21-3-25-18z" fill="#323039"/>
<g class="portrait-extra-hair demo-pony" stroke="#24202a" stroke-width="1.8">
<path d="M103 62v-9q1-25 29-25t29 25v9q-3 27-29 31-24-4-29-31z" fill="#2c2730"/>
<path d="M133 52q17 4 17 17l2 28q0 13-11 20 2-12-6-24-8-12-7-28z" fill="#34303a"/>
<path d="m129 59 15 4" stroke="var(--portrait-shirt)" stroke-width="3"/>
</g>
<g class="portrait-extra-hair demo-braid" fill="#302a33" stroke="#24202a" stroke-width="1.8">
<path d="M103 64v-11q0-24 29-25 29 0 29 25v11q-4 21-29 28-24-7-29-28z"/>
<path d="M111 71l9 5-1 24q-3 8-9 10l-3-8zM153 71l-9 5 1 24q3 8 9 10l3-8z"/>
<path d="m109 101 8 3m30 0 8-3" fill="none" stroke="var(--portrait-shirt)" stroke-width="2.5"/>
</g>
    <path class="portrait-rear-seam" d="M111 109q21 8 42 0M101 173h62" fill="none" stroke="#111722" stroke-opacity=".45"/>
    <g class="sport-hands sport-hands-back">${glovePair(55,52)}${wrapPair(56,59)}${mmaGlovePair(55,50)}</g>
    <g class="portrait-back-print">
      <image class="portrait-print-dark" x="103" y="117" width="58" height="33" href="/assets/images/badges/bonsai-portrait/sandman-combat-back-dark.webp"/>
      <image class="portrait-print-light" x="103" y="117" width="58" height="33" href="/assets/images/badges/bonsai-portrait/sandman-combat-back-light.webp"/>
    </g>
    <path class="portrait-rear-belt" d="M100 159q32 5 64 0l-1 14q-31 5-62 0z" fill="var(--belt-color,var(--portrait-shirt,#707987))" stroke="#10151b" stroke-width="1.8" stroke-linejoin="round"/>
  </g>
</svg>`;

// Strict presentation mappings, not aliases or progression rules. Never use
// a badge with a different visible rank name to fill a legacy data gap.
const youthBonsai = Object.freeze({
  Shadow: "youth-shadow", Prospect: "youth-prospect", Competitor: "youth-competitor",
  Contender: "youth-contender", Champion: "youth-champion",
});
const olderBonsai = Object.freeze({
  Apprentice: "older-apprentice", Warrior: "older-warrior",
  Hero: "older-hero", Veteran: "older-veteran",
});
const youthHelmet = Object.freeze({
  Shadow: "shadow-white-v3.png", Prospect: "prospect-yellow-v3.png",
  Competitor: "competitor-orange-v3.png", Contender: "contender-green-v3.png",
  Champion: "champion-black-v3.png",
});
const olderHelmet = Object.freeze({
  Apprentice: "apprentice-white-v3.png", Warrior: "warrior-blue-v3.png",
  Hero: "hero-purple-v3.png", Veteran: "veteran-brown-v3.png",
});
const own = (map, key) => Object.hasOwn(map, key) ? map[key] : "";
const grapplingDisciplines = new Set(["wrestling","submission-grappling","judo","bjj"]);
const olderOnlyDisciplines = new Set(["submission-grappling","mma"]);
const sportDisciplines = new Set(["wrestling","boxing","muay-thai","mma"]);
const strikingDisciplines = new Set(["boxing","muay-thai","kickboxing","karate","taekwondo"]);
export function portraitStarterTone(track, label, discipline) {
  const isStarter = (track === "youth" && label === "Shadow")
    || ((track === "teen" || track === "adult") && label === "Apprentice");
  if (!isStarter) return "";
  if (grapplingDisciplines.has(discipline)) return "white";
  if (strikingDisciplines.has(discipline) || discipline === "mma") return "gray";
  return "";
}

export function portraitAwardArt(track, label, badgeFile, discipline) {
  const starterTone = portraitStarterTone(track, label, discipline);
  if (track === "youth") {
    if (olderOnlyDisciplines.has(discipline)) return {badgeFile:"",bonsaiFile:""};
    const helmet = own(youthHelmet, label);
    return {
      badgeFile: label === "Shadow" && (starterTone === "gray" || (!starterTone && badgeFile === "shadow-gray-v3.png")) ? "shadow-gray-v3.png" : helmet,
      bonsaiFile: label === "Shadow" && (starterTone === "gray" || (!starterTone && badgeFile === "shadow-gray-v3.png"))
        ? "youth-shadow-gray" : own(youthBonsai, label),
    };
  }
  if (track === "teen" || track === "adult") {
    if (label === "Legend" && !olderOnlyDisciplines.has(discipline) && (grapplingDisciplines.has(discipline) || strikingDisciplines.has(discipline))) {
      return {badgeFile:"legend-black-gold-v3.png",bonsaiFile:"older-legend"};
    }
    if (label === "Master" && olderOnlyDisciplines.has(discipline)) {
      return {badgeFile:"master-black-gold-v3.png",bonsaiFile:"older-master"};
    }
    const helmet = own(olderHelmet, label);
    return {
      badgeFile: label === "Apprentice" && (starterTone === "gray" || (!starterTone && badgeFile === "apprentice-gray-v3.png")) ? "apprentice-gray-v3.png" : helmet,
      bonsaiFile: label === "Apprentice" && starterTone === "white"
        ? "older-apprentice-white" : own(olderBonsai,label),
    };
  }
  return {badgeFile:"",bonsaiFile:""};
}

export function rankPortraitModel({rank, shirtColor, beltClass, stripes, badgeFile, track, discipline} = {}) {
  const count = Number(stripes);
  const label = typeof rank === "string" ? rank.trim().slice(0, 32) : "";
  const safeBelt = typeof beltClass === "string" && beltClassPattern.test(beltClass) ? beltClass : "";
  if (!label || !safeBelt || !Number.isFinite(count)) return null;
  const starterTone = portraitStarterTone(track, label, discipline);
  const starterBelt = label === "Shadow" ? "belt-z2h-shadow" : "belt-p2l-apprentice";
  return {
    label,
    shirtColor: starterTone ? (starterTone === "white" ? "#f4f4f4" : "#9ca3af") : shirtColorPattern.test(String(shirtColor ?? "")) ? String(shirtColor) : null,
    beltClass: starterTone ? starterBelt + (starterTone === "gray" ? "-gray" : "") : safeBelt,
    ...portraitAwardArt(track, label, badgeFile, discipline),
    sportKit: sportDisciplines.has(discipline) && !(track === "youth" && olderOnlyDisciplines.has(discipline)) ? discipline : "",
    stripes: Math.max(0, Math.min(4, Math.floor(count))),
  };
}

const namedSwatches = Object.freeze({
  white:"#ffffff", gray:"#808080", grey:"#808080", black:"#000000",
  yellow:"#ffff00", orange:"#ffa500", green:"#008000", blue:"#0000ff",
  purple:"#800080", brown:"#a52a2a", gold:"#ffd700", red:"#ff0000",
});
export function portraitBackInk(color) {
  const value = String(color ?? "").toLowerCase();
  const hex = value.startsWith("#") ? value : own(namedSwatches, value);
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(hex)) return "light";
  const rgb = (hex.length === 4 ? hex.slice(1).split("").map(c=>c+c) : hex.slice(1).match(/../g))
    .map(pair => parseInt(pair,16)/255)
    .map(channel => channel <= 0.04045 ? channel/12.92 : ((channel+0.055)/1.055)**2.4);
  return rgb[0]*0.2126 + rgb[1]*0.7152 + rgb[2]*0.0722 >= 0.179 ? "dark" : "light";
}

export function renderAthleteRankPortrait(element, input) {
  if (!element) return;
  const model = rankPortraitModel(input);
  element.hidden = true;
  element.replaceChildren();
  if (!model) return;
  const dom = element.ownerDocument;
  const art = dom.createElement("div");
  art.className = `rank-portrait__art ${model.beltClass}`;
  if (model.shirtColor) art.style.setProperty("--portrait-shirt", model.shirtColor);
  art.setAttribute("aria-hidden", "true");
  art.setAttribute("data-back-ink", portraitBackInk(model.shirtColor));
  if (model.sportKit) art.setAttribute("data-sport-kit", model.sportKit);
  art.innerHTML = portraitArt;
  if (model.badgeFile) {
    const badge = dom.createElement("img");
    badge.className = "rank-portrait__badge";
    badge.src = `/assets/images/badges/ranks-v2/${model.badgeFile}`;
    badge.alt = "";
    art.append(badge);
  }
  const belt = dom.createElement("div");
  belt.className = "rank-portrait__belt";
  belt.innerHTML = renderDigitalBelt({colorClass: model.beltClass, stripes: model.stripes, size: "small"});
  art.append(belt);
  const caption = dom.createElement("div");
  caption.className = "rank-portrait__caption";
  // Callers may supply a verified gym garden, or an empty value to hide it.
  // An omitted value keeps the existing portrait art (including Quest).
  const gardenSrc = input.gardenSrc === undefined
    ? (model.bonsaiFile ? `/assets/images/badges/bonsai-portrait/${model.bonsaiFile}.webp` : "")
    : (/^\/assets\/images\/garden-ranks\/(?:youth|teen)-[a-z-]+\.png$/.test(input.gardenSrc) ? input.gardenSrc : "");
  if (gardenSrc) {
    const bonsai = dom.createElement("img");
    bonsai.className = "rank-portrait__bonsai";
    bonsai.src = gardenSrc;
    bonsai.alt = "";
    caption.append(bonsai);
  }
  const kicker = dom.createElement("span");
  kicker.textContent = "CURRENT RANK";
  const name = dom.createElement("strong");
  name.textContent = model.label;
  const earned = dom.createElement("span");
  earned.textContent = `${model.stripes} earned ${model.stripes === 1 ? "stripe" : "stripes"}`;
  caption.append(kicker, name, earned);
  element.append(art, caption);
  element.hidden = false;
  addCollectedBadges(element);
  return art;
}

/** Move only the already-rendered earned badges; never infer collection from rank. */
export function addCollectedBadges(portrait) {
  if (portrait?.id !== "rank-portrait" || !portrait.parentElement) return;
  const doc = portrait.ownerDocument;
  const old = doc.getElementById("ath-badge-history");
  if (!old) return;
  const header = old.closest(".identity-box");
  if (!header) return;
  header.dataset.avatarReplaced = "";
  // Full My Progress renders verified awards in its own collection panel.
  if (doc.getElementById("combatCollectedBadges")) return;
  const host = portrait.parentElement;
  let details = host.querySelector("[data-collected-badges]");
  if (!details) {
    details = doc.createElement("details");
    details.dataset.collectedBadges = "";
    host.append(details);
  }
  const current = new Set([...old.querySelectorAll("img.badge-current-big"), ...portrait.querySelectorAll("img.rank-portrait__badge")].map(img => img.getAttribute("src")));
  const previous = new Map();
  for (const img of old.querySelectorAll("img.badge-history-small")) {
    const src = img.getAttribute("src");
    if (src?.startsWith("/assets/images/badges/ranks-v2/") && !current.has(src) && !previous.has(src)) {
      previous.set(src, img.cloneNode(true));
    }
  }
  const summary = doc.createElement("summary");
  summary.textContent = "Collected Badges";
  const count = doc.createElement("span");
  count.className = "collected-badges__count";
  count.textContent = `${previous.size} earned`;
  summary.append(count);
  const context = doc.createElement("p");
  context.className = "collected-badges__context";
  context.textContent = previous.size ? "Previously earned" : "No previous rank badges yet.";
  details.replaceChildren(summary, context);
  if (previous.size) {
    const list = doc.createElement("ul");
    for (const badge of previous.values()) {
      const item = doc.createElement("li");
      const name = doc.createElement("span");
      name.textContent = (badge.alt || "Earned badge").replace(/ badge$/i, "");
      badge.alt = "";
      item.append(badge, name);
      list.append(item);
    }
    details.append(list);
  }
}
