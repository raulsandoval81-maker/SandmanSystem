import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
const dataUri = (text) => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const js = (name) => readFileSync("public/assets/js/" + name, "utf8");
const { portraitAwardArt, rankPortraitModel, renderAthleteRankPortrait } = await import(dataUri(
  js("athlete-rank-portrait.js").replace("./digital-belt.js", dataUri(js("digital-belt.js")))
));

const youth = { track:"youth", rank: "Prospect", beltClass: "belt-z2h-recruit", shirtColor:"#fff176", stripes:2, badgeFile:"prospect-yellow-v3.png" };
const older = { track:"teen", rank: "Warrior", beltClass: "belt-p2l-warrior", shirtColor:"#2196f3", stripes:1, badgeFile:"warrior-blue-v3.png" };

function node() {
  return {
    hidden: false, textContent: "", innerHTML: "", children: [], values: {},
    style: {setProperty(k,v){this[k]=v;}},
    ownerDocument: {createElement: node},
    setAttribute(k,v){this.values[k]=v;},
    replaceChildren(){this.children=[];},
    append(...children){this.children.push(...children);},
  };
}
test("portrait uses existing journey color, rank, and stripes", () => {
  const root = node();
  renderAthleteRankPortrait(root, youth);
  assert.equal(root.hidden,false);
  assert.equal(root.children[0].children[0].src,"/assets/images/badges/ranks-v2/prospect-yellow-v3.png");
  assert.equal(root.children[0].children[0].alt,"");
  assert.equal(root.children[1].children[2].textContent,"Prospect");
  assert.match(root.children[0].children[1].innerHTML,/belt-z2h-recruit/);
  assert.equal((root.children[0].children[1].innerHTML.match(/sm-stripe filled/g)||[]).length,2);
  assert.equal(root.children[1].children[3].textContent,"2 earned stripes");
  renderAthleteRankPortrait(root, older);
  assert.equal(root.children[0].children[0].src,"/assets/images/badges/ranks-v2/warrior-blue-v3.png");
  assert.equal(root.children[1].children[2].textContent,"Warrior");
  assert.equal(root.children[1].children[3].textContent,"1 earned stripe");
  assert.equal(root.children[0].style["--portrait-shirt"],"#2196f3");
  renderAthleteRankPortrait(root, nullAdjusted());
  assert.equal(root.hidden,true);
  assert.deepEqual(root.children,[]);
});
function nullAdjusted(){return {rank:"",stripes:1};}
test("unexpected art inputs cannot insert markup or styles", () => {
  assert.equal(rankPortraitModel({...older,beltClass:'belt-p2l-foo" data-injected="yes'}),null);
  assert.equal(rankPortraitModel({...older,shirtColor:"url(example.org/pixel)"}).shirtColor,null);
  const root=node(); renderAthleteRankPortrait(root,{...older,rank:"<img onerror=anything>"});
  assert.equal(root.children[1].children[1].textContent,"<img onerror=anything>");
  assert.equal(rankPortraitModel({...older,badgeFile:"../elsewhere.png"}).badgeFile,"warrior-blue-v3.png");
  assert.doesNotMatch(root.children[0].innerHTML,/onerror/);
});
test("each profile adds the portrait after its existing authorized read; no new fetch or write", () => {
  for(const file of ["profile.js","mini-profile.js","adult-profile.js"]){
    const src=readFileSync("public/athletes/profile/"+file,"utf8");
    const read = src.indexOf("await readAuthorizedAthleteProfile(");
    const render = src.indexOf("renderAthleteRankPortrait(portraitRoot");
    assert.ok(read >= 0 && render > read, file);
    assert.match(src.slice(render,render+240),/stripes: displayStripes, badgeFile: portraitBadgeFile/);
  }
  assert.doesNotMatch(js("athlete-rank-portrait.js"),/fetch\(|localStorage|setDoc\(|firebase/i);
});

test("maps all eleven approved shields to existing art and rank-specific shirt badges", () => {
  const families = {
    youth: ["Shadow","Prospect","Competitor","Contender","Champion"],
    adult: ["Apprentice","Warrior","Hero","Veteran","Legend","Master"],
  };
  for (const [track,ranks] of Object.entries(families)) for (const rank of ranks) {
    const { badgeFile, bonsaiFile }=portraitAwardArt(track, rank, "", rank==="Master"?"mma":"wrestling");
    const prefix=track==="adult"?"older":"youth";
    assert.equal(bonsaiFile,prefix+"-"+rank.toLowerCase()+(rank==="Apprentice"?"-white":""));
    assert.match(badgeFile,new RegExp("^"+rank.toLowerCase()+"-"));
    assert.ok(existsSync("public/assets/images/badges/ranks-v2/"+badgeFile));
    const bytes=readFileSync("public/assets/images/badges/bonsai-portrait/"+bonsaiFile+".webp");
    assert.equal(bytes.subarray(8,12).toString(),"WEBP");
    assert.ok(bytes.length<45000);
  }
  const hero=portraitAwardArt("teen","Hero","champion-black-v3.png");
  assert.deepEqual(hero,{badgeFile:"hero-purple-v3.png",bonsaiFile:"older-hero"});
  assert.equal(portraitAwardArt("teen","Apprentice","apprentice-gray-v3.png").badgeFile,"apprentice-gray-v3.png");
  assert.equal(portraitAwardArt("youth","Shadow","shadow-gray-v3.png").badgeFile,"shadow-gray-v3.png");
});
test("do not assign a different badge to legacy or cross-track ranks", () => {
  for(const [track,rank] of [["adult","Champion"],["adult","Mastery"],["adult","Legend"],["teen","Master"],["youth","Hero"],["youth","__proto__"],["unknown","Shadow"]]){
    assert.deepEqual(portraitAwardArt(track,rank,"master-black-gold-v3.png"),{badgeFile:"",bonsaiFile:""});
  }
  for (const track of ["teen","adult"]) {
    assert.deepEqual(portraitAwardArt(track,"Legend","","wrestling"),{badgeFile:"legend-black-gold-v3.png",bonsaiFile:"older-legend"});
    for (const lane of ["mma","submission-grappling"]) {
      assert.deepEqual(portraitAwardArt(track,"Master","",lane),{badgeFile:"master-black-gold-v3.png",bonsaiFile:"older-master"});
      assert.deepEqual(portraitAwardArt(track,"Legend","",lane),{badgeFile:"",bonsaiFile:""});
    }
    for (const [rank,discipline] of [["Legend","mma"],["Master","wrestling"],["Master",""],["Mastery","mma"]]){
      assert.deepEqual(portraitAwardArt(track,rank,"",discipline),{badgeFile:"",bonsaiFile:""});
    }
  }
});

test("starter rank appearance follows the verified lane without changing earned stripes",()=>{
  for (const [track,rank,beltClass] of [["youth","Shadow","belt-z2h-shadow"],["teen","Apprentice","belt-p2l-apprentice"]]){
    const base={track,rank,beltClass,shirtColor:"#111",stripes:3};
    const white=rankPortraitModel({...base,discipline:"wrestling"});
    const gray=rankPortraitModel({...base,discipline:"boxing"});
    assert.equal(white.shirtColor,"#f4f4f4");
    assert.equal(gray.shirtColor,"#9ca3af");
    assert.equal(white.beltClass,beltClass);
    assert.equal(gray.beltClass,beltClass+"-gray");
    assert.equal(white.stripes,gray.stripes);
    assert.equal(white.label,gray.label);
    assert.notEqual(white.bonsaiFile,gray.bonsaiFile);
    assert.match(white.badgeFile,/-white-v3\.png$/);
    assert.match(gray.badgeFile,/-gray-v3\.png$/);
  }
});

test("submission grappling and MMA are not youth portrait lanes; older starter colors differ",()=>{
  for (const discipline of ["submission-grappling","mma"]) {
    const child=rankPortraitModel({track:"youth",discipline,rank:"Prospect",beltClass:"belt-z2h-recruit",stripes:2});
    assert.equal(child.sportKit,"");assert.equal(child.bonsaiFile,"");
    assert.deepEqual(portraitAwardArt("youth","Master","",discipline),{badgeFile:"",bonsaiFile:""});
    const starter=rankPortraitModel({track:"adult",discipline,rank:"Apprentice",beltClass:"belt-p2l-apprentice",stripes:2});
    assert.equal(starter.shirtColor,discipline==="mma"?"#9ca3af":"#f4f4f4");
    assert.equal(starter.bonsaiFile,discipline==="mma"?"older-apprentice":"older-apprentice-white");
    assert.equal(starter.stripes,2);
  }
});
