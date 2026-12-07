"use strict";
const {initializeApp}=require("firebase-admin/app");
const {onInit}=require("firebase-functions/v2/core");
const project="sandmandashboard";
for(const key of ["GCLOUD_PROJECT","GOOGLE_CLOUD_PROJECT","GCP_PROJECT"]){
  if(process.env[key]&&process.env[key]!==project)throw new Error("Leaderboard production project mismatch");
}
// The callable framework verifies the Auth token before entering the onInit-wrapped handler.
initializeApp({projectId:project});
let verified;
onInit(()=>verified??=(async()=>{
  const r=await fetch("http://metadata.google.internal/computeMetadata/v1/project/project-id",{
    headers:{"Metadata-Flavor":"Google"},redirect:"error",signal:AbortSignal.timeout(5000)
  });
  if(!r.ok||r.headers.get("Metadata-Flavor")!=="Google"||(await r.text()).trim()!==project)
    throw new Error("Leaderboard production runtime metadata mismatch");
  // Pin production explicitly; the staging fixture path must never be available.
  process.env.GCLOUD_PROJECT=project;
})());
module.exports={getAthleteLeaderboard:require("./lib/modules/athlete/getAthleteLeaderboard").getAthleteLeaderboard};
