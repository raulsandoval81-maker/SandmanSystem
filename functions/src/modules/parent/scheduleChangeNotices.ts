import { createHash } from "node:crypto";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { schedulePublicationDelta } from "./scheduleNoticePolicy";

export const scheduleChangeNotices = onDocumentWritten({document:"paraSchedule/{locationId}",retry:true},async event=>{
  if(!event.data?.after.exists)return;
  const id=event.params.locationId;
  const delta=schedulePublicationDelta(id,event.data.before.data(),event.data.after.data(),Date.parse(event.time));
  if(!delta)return;
  // Exactly one record per actual publisher event. No athlete or guardian fan-out.
  const db=getFirestore();
  const ref=db.collection("scheduleNotices").doc("sched_"+createHash("sha256").update(event.id+"|"+id).digest("hex"));
  await db.runTransaction(async tx=>{
    if((await tx.get(ref)).exists)return;
    tx.create(ref,{...delta,createdAt:Timestamp.fromDate(new Date(event.time)),source:"published-location-schedule"});
  });
});
