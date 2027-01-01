// One read-only catalog of existing discipline libraries. Program assignment is not authorization.
export const CURRICULUM_JOURNEYS = Object.freeze([
  {
    "key": "Z2H",
    "label": "Road to Champion",
    "age": "Youth",
    "path": "youth"
  },
  {
    "key": "P2L",
    "label": "Path to Legend",
    "age": "Teen",
    "path": "teen"
  },
  {
    "key": "Q2M",
    "label": "Quest to Mastery",
    "age": "Adult",
    "path": "adult"
  }
].map(Object.freeze));
export const CURRICULUM_DISCIPLINES = Object.freeze([
  {
    "journey": "Z2H",
    "discipline": "wrestling",
    "label": "Wrestling",
    "programId": "youth-z2h-wrestling",
    "href": "/coaches/cards/youth/z2h-wrestling/",
    "manifest": "/assets/data/youth-wrestling-placement-manifest.json"
  },
  {
    "journey": "Z2H",
    "discipline": "boxing",
    "label": "Boxing",
    "programId": "youth-z2h-boxing",
    "href": "/coaches/cards/youth/z2h-boxing/",
    "manifest": "/assets/data/youth-boxing-placement-manifest.json"
  },
  {
    "journey": "Z2H",
    "discipline": "muay-thai",
    "label": "Muay Thai",
    "programId": "youth-z2h-muay-thai",
    "href": "/coaches/cards/youth/z2h-kickboxing/",
    "manifest": "/assets/data/youth-muay-thai-placement-manifest.json"
  },
  {
    "journey": "P2L",
    "discipline": "wrestling",
    "label": "Wrestling",
    "programId": "teen-p2l-wrestling",
    "href": "/coaches/cards/teen/p2l-wrestling/"
  },
  {
    "journey": "P2L",
    "discipline": "boxing",
    "label": "Boxing",
    "programId": "teen-p2l-boxing",
    "href": "/coaches/cards/teen/p2l-boxing/"
  },
  {
    "journey": "P2L",
    "discipline": "muay-thai",
    "label": "Muay Thai",
    "programId": "teen-p2l-muay-thai",
    "href": "/coaches/cards/teen/p2l-kickboxing/"
  },
  {
    "journey": "Q2M",
    "discipline": "mma",
    "label": "MMA",
    "programId": "adult-q2m-mma",
    "href": "/coaches/cards/adult/q2m-mma/"
  }
].map(Object.freeze));
export const RANKS = Object.freeze({
 Z2H:Object.freeze(["Shadow","Prospect","Competitor","Contender","Champion"]),
 P2L:Object.freeze(["Apprentice","Warrior","Hero","Veteran","Legend"]),
 Q2M:Object.freeze(["Apprentice","Warrior","Hero","Veteran","Master"]),
});
export function normalizeCurriculumDiscipline(value){
 const s=String(value??"").trim().toLowerCase().replace(/[\s_]+/g,"-");
 return ["kickboxing","kick-boxing","muaythai","muay-thai"].includes(s)?"muay-thai":s;
}
export function assignedCurriculum(programs){
 const ids=new Set((Array.isArray(programs)?programs:[]).map(p=>p?.programId));
 return CURRICULUM_DISCIPLINES.filter(d=>ids.has(d.programId));
}
export function curriculumLocations(scopeLocationIds,availableLocationIds,isSystemAdmin=false){
 const clean=v=>String(v??"").trim().toLowerCase();
 const allowed=new Set((Array.isArray(scopeLocationIds)?scopeLocationIds:[]).map(clean).filter(Boolean));
 return [...new Set((Array.isArray(availableLocationIds)?availableLocationIds:[]).map(clean).filter(Boolean))]
 .filter(location=>isSystemAdmin||allowed.has(location));
}
export function chooseCurriculumLocation(allowed,remembered){
 const selected=String(remembered??"").trim().toLowerCase();
 return allowed.includes(selected)?selected:allowed.length===1?allowed[0]:"";
}
export function rankName(journey,index){return RANKS[journey]?.[index]??"";}
export function rankSource(d,index){
 if(!CURRICULUM_DISCIPLINES.includes(d)||!Number.isInteger(index)||index<0||index>4||d.manifest)throw new Error("Unknown rank source");
 return d.href+"t"+index+"/index.html";
}
export function safeCardPath(d,href){
 if(!CURRICULUM_DISCIPLINES.includes(d))return null;
 if(typeof href!=="string"||!href.startsWith(d.href)||/[?#%\\]/.test(href))return null;
 return /^t[0-7]\/skill-[a-z0-9-]+\.html$/i.test(href.slice(d.href.length))?href:null;
}
