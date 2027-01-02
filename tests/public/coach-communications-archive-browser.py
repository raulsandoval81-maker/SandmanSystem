"""Synthetic browser coverage; no Firebase or real message writes."""
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path("public").resolve();base="https://comms-archive.test"
fake='''
export const functions={}, requireRealUser=async()=>({uid:"coach-fixture"});
const defaults=[{id:"active",athleteUid:"F8_TEST",athleteName:"Test Athlete",subject:"Active fixture",mode:"parent",role:"coach",status:"open",updatedAt:4,unread:true,count:1,promptAt:10},{id:"closed",athleteUid:"F8_TEST",athleteName:"Test Athlete",subject:"Closed fixture",mode:"parent",role:"coach",status:"resolved",updatedAt:3,unread:true,count:1,promptAt:10},{id:"email",athleteUid:"F8_TEST",athleteName:"Test Athlete",subject:"Email fixture",mode:"parent",role:"coach",status:"email",updatedAt:2,unread:false,count:1,promptAt:10},{id:"foreign",athleteUid:"F8_FOREIGN",athleteName:"Other",subject:"Denied fixture",mode:"parent",role:"parent",status:"resolved",updatedAt:1,unread:true,count:1,promptAt:10}];
export const httpsCallable=(_f,name)=>async ({action,id})=>{
 if(name!=="quickMessages")throw Error("Unexpected callable");
 const rows=defaults.map(x=>({...x,status:localStorage.getItem("status:"+x.id)||x.status}));
 if(action==="list")return {data:{threads:rows}};
 if(action==="open")return {data:{...rows.find(x=>x.id===id),messages:[{from:"parent",at:0,body:"Fixture history"}]}};
 if(!["resolve","email"].includes(action))throw Error("Unexpected action "+action);
 localStorage.setItem("status:"+id,action==="resolve"?"resolved":"email");return {data:{id}};
};'''
def serve(route):
 u=urlparse(route.request.url)
 if u.netloc!="comms-archive.test" or route.request.method!="GET":return route.abort()
 overrides={"/assets/js/firebase-init-para.js":fake,"/assets/js/coach-guard.js":'export const requireCoach=async()=>({uid:"coach-fixture"});',"/assets/js/parent-attention.js":'export const getParentRoster=async()=>({athletes:[]});',"/assets/js/member-attention-badges.js":'export const publishAttention=()=>{};',"/assets/js/notice-attention.js":'export const drawerRefresh=()=>()=>Promise.resolve();export const watchAttention=()=>{};export const refreshOnReturn=()=>{};export const refreshCommunications=()=>{};export const notifyRead=()=>{};'}
 if u.path in overrides:return route.fulfill(content_type="application/javascript",body=overrides[u.path])
 p=root/u.path.lstrip("/")
 if p.is_dir():p/="index.html"
 if root in p.parents and p.is_file():return route.fulfill(path=p)
 return route.fulfill(status=404)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or pw.chromium.executable_path)
 for width,theme in [(390,"light"),(390,"dark"),(1440,"light"),(1440,"dark")]:
  p=b.new_page(viewport=dict(width=width,height=850),service_workers="block")
  p.route("**/*",serve);p.add_init_script(f'localStorage.setItem("coachHubTheme","{theme}")')
  p.goto(base+"/communications/coach/hub.html");p.locator("#archive-list .message-person-group summary").wait_for();p.locator("#archive-list .message-person-group summary").click()
  assert p.locator("#list a").count()==1 and p.locator("#archive-list a").count()==2
  assert p.locator("#archive-summary").text_content()=="Archive · 2 · 1 unread"
  assert "Denied fixture" not in p.locator("main").inner_text()
  p.locator("#list a").click();p.get_by_role("button",name="Close & archive",exact=True).wait_for()
  assert p.get_by_role("button",name="Move to email & archive",exact=True).is_visible()
  assert not p.get_by_role("button",name="Extend by 10",exact=True).is_visible()
  p.locator(".comms-conversation-options summary").click()
  assert p.get_by_role("button",name="Extend by 10",exact=True).is_visible()
  assert p.get_by_role("button",name="CC Management",exact=True).is_visible()
  p.locator(".comms-conversation-options summary").click()
  action="Close & archive" if theme=="light" else "Move to email & archive"
  p.get_by_role("button",name=action,exact=True).click()
  p.get_by_role("heading",name="Archived · Closed" if theme=="light" else "Archived · Moved to email").wait_for()
  assert p.locator("main a[href^=mailto]").count()==0
  assert p.get_by_role("button",name="More options").count()==0
  assert p.locator(".bubble").inner_text().endswith("Fixture history")
  assert p.get_by_role("button",name="Send message").count()==0
  p.goto(base+"/communications/coach/hub.html");p.locator("#archive-list .message-person-group summary").wait_for();p.locator("#archive-list .message-person-group summary").click()
  assert p.locator("#list a").count()==0 and p.locator("#archive-list a").count()==3
  p.close();print("PASS archive and existing close action",width,theme,flush=True)
 b.close()
