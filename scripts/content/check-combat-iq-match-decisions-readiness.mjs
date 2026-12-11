import { readFileSync } from "node:fs";
import { MATCH_POOL_MINIMUM, matchDecisionsBankReady, matchDecisionsFamily } from "../../public/assets/js/combat-iq/match-decisions.mjs";

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const foundations = read("../../docs/combat-iq/alternate-style-foundations-review-drafts.json");
const decisions = read("../../docs/combat-iq/match-decisions-review-drafts.json");
const scope = [
  ["usaw-kids-folkstyle-2027",6,13], ["cif-central-hs-folkstyle-2027",14,120],
  ["usaw-freestyle-iq1-2027",7,120], ["usaw-greco-roman-iq1-2027",14,120],
  ["usa-boxing-core-2026",14,120], ["ifma-youth-core-2026",8,17],
];
const normalize = text => String(text ?? "").toLowerCase().replace(/\p{P}/gu," ").replace(/\s+/g," ").trim();
const rows = [];
function tally(mode, pack, difficulty, cards, min, max, bounds, isReady, key = null) {
  const perAge = [];
  for(let age=min;age<=max;age++) {
    const eligible = cards.filter(q => {
      const [lo,hi]=bounds(q);
      return Number.isInteger(lo)&&Number.isInteger(hi)&&lo<=age&&age<=hi;
    });
    const distinct = list => {
      const ids = new Set(), prompts = new Set(), families = new Set();
      return list.filter(q => {
        const p = normalize(q.prompt), family = key ? key(q) : p;
        if (!q.id || !p || !family || ids.has(q.id) || prompts.has(p) || families.has(family)) return false;
        ids.add(q.id); prompts.add(p); families.add(family); return true;
      }).length;
    };
    const candidate = distinct(eligible);
    const approved = distinct(eligible.filter(isReady));
    const ready = key ? approved >= MATCH_POOL_MINIMUM && matchDecisionsBankReady(eligible,pack,difficulty)
      : approved >= MATCH_POOL_MINIMUM;
    perAge.push({age,candidate,approved,ready});
  }
  rows.push({mode, pack, difficulty, candidates:Math.min(...perAge.map(x=>x.candidate)),
    approved:Math.min(...perAge.map(x=>x.approved)), ready:perAge.every(x=>x.ready)});
}
for(const [style,min] of [["freestyle",7],["greco-roman",14]]) {
  tally("Foundations",style,"beginner",foundations.byStyle[style].filter(q=>[1,2].includes(q.difficulty)),min,120,
    q=>[q.ageEligibility?.minimum,q.ageEligibility?.maximum],q=>q.reviewStatus==="source-verified"&&q.publicationStatus==="published"
      &&q.answerOptions?.filter(o=>o.xp===5).length===1&&q.answerOptions.every(o=>[0,5].includes(o.xp)));
}
for(const [pack,min,max] of scope) for(const difficulty of ["beginner","intermediate","advanced"]) {
  const scores=difficulty==="beginner"?[0,5]:[0,3,5];
  tally("Match Decisions",pack,difficulty,decisions.scenarios.filter(q=>q.packId===pack&&q.difficulty===difficulty),min,max,
    q=>[q.minimumAge,q.maximumAge],q=>q.reviewStatus==="coach-verified"&&q.publicationStatus==="published"
      &&q.answerOptions?.length===scores.length&&scores.every(s=>q.answerOptions.filter(o=>o.points===s).length===1),
    q => q.roundUse === "assessment" ? matchDecisionsFamily(q) : null);
}
console.table(rows);
if(process.argv.includes("--require-ready")&&rows.some(x=>!x.ready)){
  console.error("Release blocked: fewer than 25 distinct approved cards for at least one eligible age and difficulty.");
  process.exitCode=1;
}
