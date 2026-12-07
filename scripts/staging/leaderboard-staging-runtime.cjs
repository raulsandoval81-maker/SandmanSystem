"use strict";
const {initializeApp}=require("firebase-admin/app");
const {onInit}=require("firebase-functions/v2/core");
const project="sandman-combat-staging";
for(const key of ["GCLOUD_PROJECT","GOOGLE_CLOUD_PROJECT","GCP_PROJECT"]){
  if(process.env[key]&&process.env[key]!==project)throw new Error("Leaderboard staging project mismatch");
}
// The callable framework verifies the Auth token before entering the onInit-wrapped handler.
initializeApp({projectId:project});
let verified;
onInit(()=>verified??=(async()=>{
  const r=await fetch("http://metadata.google.internal/computeMetadata/v1/project/project-id",{
    headers:{"Metadata-Flavor":"Google"},redirect:"error",signal:AbortSignal.timeout(5000)
  });
  if(!r.ok||r.headers.get("Metadata-Flavor")!=="Google"||(await r.text()).trim()!==project)
    throw new Error("Leaderboard staging runtime metadata mismatch");
  // The pinned callable's synthetic fixture exception uses this variable.
  process.env.GCLOUD_PROJECT=project;
})());
module.exports={getAthleteLeaderboard:require("./lib/modules/athlete/getAthleteLeaderboard").getAthleteLeaderboard};
