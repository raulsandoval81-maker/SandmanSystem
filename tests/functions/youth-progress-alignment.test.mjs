import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { youthProgressDisplay } from "../../public/athletes/profile/youth-progress-display.js";
const athlete={primaryDiscipline:"wrestling",tier:"T1",rankName:"Prospect",xp:640,stripeCount:1,disciplineIds:["wrestling","muay-thai"],disciplines:{kickboxing:{tier:"T0",xp:0,stripeCount:0}}};
test("Youth selected sport uses its own progress, not root Wrestling XP",()=>{
 const w=youthProgressDisplay(athlete,"wrestling"), m=youthProgressDisplay(athlete,"muay-thai");
 assert.equal(w.xp,640); assert.equal(w.rank.name,"Prospect");
 assert.equal(m.xp,0); assert.equal(m.cap,800); assert.equal(m.rank.name,"Shadow"); assert.equal(m.stripes,0);
 const absent=youthProgressDisplay({...athlete,disciplines:{}},"muay-thai");
 assert.equal(absent.xp,0); assert.equal(absent.rankVerified,false); assert.equal(absent.stripes,0);
});
test("Youth My Progress uses existing authorized feeds and one progression panel",()=>{
 const html=readFileSync("public/athletes/profile/mini-profile.html","utf8");
 const js=readFileSync("public/athletes/profile/mini-profile.js","utf8");
 assert.match(html,/id="profileJourneyRankBadge"/);
 assert.match(html,/id="latestSkill"/);
 assert.match(html,/id="latestAchievement"/);
 assert.match(html,/id="latestActivity"/);
 assert.doesNotMatch(html,/id="strengthLane"|id="honorLane"|id="statsLane"/);
 assert.match(js,/await readAuthorizedAthleteProfile\(id\)/);
 assert.match(js,/renderAthleteAchievements\(\{athleteId:id/);
 assert.match(js,/renderAthleteActivity\(\{athleteId:id/);
 assert.doesNotMatch(js,/setDoc\(|updateDoc\(/);
});
