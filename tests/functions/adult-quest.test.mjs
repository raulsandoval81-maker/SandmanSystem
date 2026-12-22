import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { adultQuest, adultStudy, mmaTree } from "../../public/assets/js/adult-quest.js";
import { athleteSkillTreePage, resolveAthleteShadowRoute } from "../../public/assets/js/athlete-shadow-route.js";
import { athleteProfilePage } from "../../public/assets/js/athlete-journey-routes.js";
import { XP_CONFIG } from "../../public/assets/js/xp.config.js";
import { XP_VISUAL } from "../../public/assets/js/xp-visual.config.js";
import { RANK_META } from "../../functions/lib/modules/promotion/rankMeta.js";
import { canReadMmaSummary } from "../../functions/lib/modules/athlete/getAthleteSkillsSummary.js";
import { normalizeCollectedAward } from "../../functions/lib/modules/athlete/collectedAthleteAwards.js";

const read = path => readFileSync("public/" + path, "utf8");
const id = "Adult_Case";
const a = Object.freeze({profileType:"adult", journey:"quest2mastery", primaryDiscipline:"mma",
  disciplineIds:["mma"], tier:"T1", rankName:"Warrior", stripeCount:2, xp:800});
const names = ["Apprentice","Warrior","Hero","Veteran","Master"];
const caps = [1000,1600,2200,2800,3200];
const colors = ["gray","blue","purple","brown","black"];
for (const [index,rankName] of names.entries()) {
  test("Adult ladder, cap, badges and study • " + rankName, () => {
    const tier = "T" + index;
    const athlete = {...a,tier,rankName,stripeCount:index,rankColor:colors[index]};
    const lane = adultStudy(athlete,id);
    assert.equal(lane.rank,rankName);
    assert.equal(lane.stripes,index);
    assert.equal(lane.cap,caps[index]);
    assert.ok(existsSync("public" + lane.garden));
    assert.deepEqual(RANK_META.mma.F4[tier], {rankName,rankColor:colors[index]});
    assert.equal(XP_CONFIG.adult.ranks[tier],rankName);
    assert.equal(XP_CONFIG.adult.tierCaps[tier],caps[index]);
    assert.equal(XP_VISUAL.quest2mastery.tiers[index].name,rankName);
    assert.equal(normalizeCollectedAward({kind:"badge",sport:"mma",track:"adult",tier}).rank,rankName);
    assert.equal(athleteSkillTreePage({athlete,athleteId:id},"mma","full"),mmaTree);
    assert.equal(resolveAthleteShadowRoute({athlete,athleteId:id},"mma"),null);
    assert.equal(canReadMmaSummary(athlete,id),true);
  });
}

test("Adult selection never borrows rank, stripes, or XP from another sport",()=>{
  const multi = {...a,disciplineIds:["mma","submission-grappling"]};
  const empty = adultQuest(multi,"bjj");
  assert.equal(empty.xp,null);
  assert.equal(empty.stripes,null);
  assert.equal(empty.rank,"");
  const secondary = {tier:"T0",xp:0,stripeCount:0};
  const lane = adultQuest({...multi,disciplines:{bjj:secondary}},"submission-grappling");
  assert.equal(lane.combat,secondary);
  assert.equal(lane.xp,0);
  assert.equal(lane.stripes,0);
  assert.match(lane.garden,/apprentice-white/);
  assert.equal(adultQuest(multi,"boxing").discipline,"mma");
  const sg = {...multi,primaryDiscipline:"submission-grappling"};
  assert.equal(adultStudy(sg,id),null);
  assert.equal(canReadMmaSummary(sg,id),false);
  assert.equal(adultStudy({...sg,disciplines:{mma:secondary}},id).index,0);
});

test("Missing, conflicting and suspended Adult MMA enrollment cannot use the tree or summary",()=>{
  for (const change of [{profileType:"teen"},{journey:"z2h"},{active:false},{status:"paused"},
    {disciplineIds:[]},{disciplineIds:["boxing"],disciplines:{mma:{}}},
    {disciplines:{mma:{state:"suspended"}}},{disciplines:{mma:{},MMA:{}}},
    {disciplines:{mma:{journey:"Path2Legend"}}}]) {
    const athlete={...a,...change};
    assert.equal(adultStudy(athlete,id),null);
    assert.equal(canReadMmaSummary(athlete,id),false);
  }
  assert.equal(adultStudy(a,"F8_1"),null);
  assert.equal(canReadMmaSummary(a,"F8_1"),false);
  assert.equal(athleteSkillTreePage({athlete:a,athleteId:id},"mma","mini"),"");
});

test("Conflicting legacy records stay untouched and require review",()=>{
  for(const change of [{rankName:"Champion"},{tier:"T2",rankName:"Veteran"},
    {tier:"T3",rankName:"Master"},{tier:"T4",rankName:"Mastery"},{tierCode:"T2"},
    {rankColor:"purple"},{xpCap:2200}]) {
    const athlete=Object.freeze({...a,...change});
    const view=adultQuest(athlete);
    assert.match(view.message,/Coach review/);
    assert.equal(view.garden,undefined);
    assert.equal(adultStudy(athlete,id),null);
    assert.equal(view.combat,athlete);
  }
});

test("All 135 placements retain Coach Card paths, original IDs (including collisions) and curriculum titles",()=>{
  const rows=JSON.parse(read("assets/data/quest2mastery-mma-skill-tree.json"));
  assert.deepEqual(rows.map(r=>r.length),[20,25,30,30,30]);
  assert.equal(new Set(rows.flat().map(r=>r.originalCardPath)).size,135);
  assert.equal(new Set(rows.flat().map(r=>r.cardId)).size,129);
  for (const [i,rank] of rows.entries()) {
    const source=read("athletes/arsenal/combat/q2m/mma/study/skilltree-"+i+".html");
    const titles=[...source.matchAll(/<h3>Skill \d+ — ([^<]+)/g)].map(m=>m[1].replaceAll("&amp;","&"));
    assert.deepEqual(rank.map(r=>r.skillTitle),titles);
    for(const card of rank){
      assert.ok(card.originalCardPath.startsWith("/coaches/cards/adult/q2m-mma/t"+i+"/"));
      assert.equal(read(card.originalCardPath.slice(1)).match(/data-id="([^"]+)"/)[1],card.cardId);
    }
  }
});

test("Both full profiles use the same layout, renderer and authorized feeds",()=>{
  const adult=read("athletes/profile/adult-profile.html");
  assert.equal(adult.replace("Quest to Mastery · My Progress","Athlete · Profile").replace("Quest to Mastery","Wrestling · Path2Legend"),
    read("athletes/profile/athlete-profile.html"));
  assert.match(adult,/src="\/athletes\/profile\/profile.js/);
  for (const journey of ["Quest to Mastery","Q2M","quest2mastery-mma"]) {
    assert.equal(athleteProfilePage({journey},id),"/athletes/profile/adult-profile.html");
  }
});
