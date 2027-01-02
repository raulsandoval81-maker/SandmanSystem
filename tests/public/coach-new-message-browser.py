"""Synthetic UI contract: no real network, accounts, or message writes."""
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path("public").resolve();base="https://coach-compose.test"
fake='''
export const functions={}, requireRealUser=async()=>({uid:"coach-fixture"});
export const httpsCallable=(_f,name)=>async ({action,...input})=>{
 if(name!=="quickMessages")throw Error("Unexpected callable");
 if(action==="list")return {data:{threads:[]}};
 if(action==="coachRoster")return {data:{athletes:[{athleteId:"TEST_001",name:"Fixture Athlete",discipline:"Wrestling"},{athleteId:"TEST_002",name:"Another Athlete",discipline:"Boxing"}]}};
 if(action==="coachRecipients"){
  if(input.athleteId!=="TEST_001")return {data:{recipients:[]}};
  return {data:{recipients:[{mode:"parent",guardianUid:"guardian-fixture",label:"Fixture Guardian"},{mode:"teen",label:"Teen athlete · Guardian visible"}]}};
 }
 if(action==="coachCreate"){
  localStorage.setItem("syntheticPayload",JSON.stringify(input));return {data:{id:"synthetic-thread"}};
 }
 if(action==="open")return {data:{id:"synthetic-thread",role:"coach",mode:"parent",athleteName:"Fixture Athlete",contactLabel:"Fixture Guardian",subject:"Practice check",status:"open",messages:[{from:"coach",body:"Synthetic message",at:0}],count:1,promptAt:10}};
 throw Error("Unexpected action "+action);
};'''
def serve(route):
 u=urlparse(route.request.url)
 if u.netloc!="coach-compose.test" or route.request.method!="GET":return route.abort()
 overrides={"/assets/js/firebase-init-para.js":fake,"/assets/js/coach-guard.js":'export const requireCoach=async()=>({uid:"coach-fixture"});',"/assets/js/parent-attention.js":'export const getParentRoster=async()=>({athletes:[]});',"/assets/js/member-attention-badges.js":'export const publishAttention=()=>{};',"/assets/js/notice-attention.js":'export const drawerRefresh=()=>()=>Promise.resolve();export const watchAttention=()=>{};export const refreshOnReturn=()=>{};export const refreshCommunications=()=>{};export const notifyRead=()=>{};'}
 if u.path in overrides:return route.fulfill(content_type="application/javascript",body=overrides[u.path])
 p=root/u.path.lstrip("/")
 if p.is_dir():p/="index.html"
 if root in p.parents and p.is_file(): return route.fulfill(path=p)
 return route.fulfill(status=404)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or pw.chromium.executable_path)
 for width in (390,1440):
  for theme in ("light","dark"):
   p=b.new_page(viewport=dict(width=width,height=850),service_workers="block")
   p.route("**/*",serve);p.add_init_script(f'localStorage.setItem("coachHubTheme","{theme}")')
   for route,label in (("/coaches/hub/","Combat · Strength · Honor"),("/coaches/today/","Daily Operations"),("/coaches/practice/","Practice Operations"),("/coaches/competition/","Competition Operations"),("/coaches/athletes/","Athlete Operations"),("/coaches/team/","Team Operations"),("/coaches/system/","System Operations"),("/coaches/safety/","Emergency Operations"),("/coaches/team/communication.html","Communications"),("/coaches/support/","Support Request"),("/communications/coach/broadcast.html","Broadcast · Announcements"),("/communications/coach/announcements-feed.html","Bulletin · Post"),("/communications/coach/hub.html","Conversation · Messaging")):
    p.goto(base+route,wait_until="domcontentloaded")
    assert p.locator(".coach-shell__page-name").text_content()==label,route
    if route!="/coaches/hub/" and p.locator("main h1").count() and p.locator("main h1").first.text_content().strip()==label:
     assert "coach-shell__promoted-heading" in p.locator("main h1").first.get_attribute("class"),route
    if route in ("/coaches/support/","/communications/coach/hub.html","/communications/coach/announcements-feed.html"):
     p.locator("footer[data-portal-stamp]").wait_for()
     assert p.locator("footer[data-portal-stamp]").evaluate("e=>e.getBoundingClientRect().bottom >= innerHeight-2"),route
   p.locator("#message-empty").wait_for(state="visible")
   assert p.get_by_text("No messages waiting",exact=True).is_visible()
   assert p.locator("#archive-summary").is_visible()
   assert p.locator("#open-id").count()==0
   if width==390 and theme=="light":p.screenshot(path=".test-output/coach-empty-inbox.png",full_page=True)
   p.get_by_role("button",name="+ New Message",exact=True).click()
   search=p.get_by_role("searchbox",name="Find athlete by name or ID")
   search.wait_for();p.get_by_text("Enter a name or athlete ID.",exact=True).wait_for()
   search.fill("invalid");p.get_by_text("No assigned athletes found.",exact=True).wait_for()
   search.fill("TEST_002");p.get_by_role("button",name="Another Athlete · TEST_002 · Boxing").click()
   p.get_by_text("No authorized recipient is available.",exact=True).wait_for()
   assert p.get_by_role("button",name="Send message",exact=True).is_disabled()
   search.fill("fixture");p.get_by_role("button",name="Fixture Athlete · TEST_001 · Wrestling").click()
   p.locator("#recipient-select option").get_by_text("Fixture Guardian",exact=True).wait_for(state="attached")
   p.locator("#recipient-select").select_option("0")
   p.get_by_label("Subject",exact=True).fill("Practice check")
   p.get_by_label("Message",exact=True).fill("Synthetic message")
   if width==390 and theme=="light":p.screenshot(path=".test-output/coach-new-message.png",full_page=True)
   p.get_by_role("button",name="Send message",exact=True).click()
   p.get_by_text("Fixture Guardian",exact=True).wait_for()
   assert p.evaluate("JSON.parse(localStorage.getItem('syntheticPayload'))")=={"athleteId":"TEST_001","mode":"parent","guardianUid":"guardian-fixture","subject":"Practice check","body":"Synthetic message"}
   p.close();print("PASS:",width,theme,"13 route headers, short-page footer, empty inbox, scoped composer",flush=True)
 b.close()
