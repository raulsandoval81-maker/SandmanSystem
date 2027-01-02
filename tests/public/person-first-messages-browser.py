"""Synthetic person-first inbox and shared conversation UI across all roles."""
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import os
root=Path("public").resolve();base="https://person-first.test"
fake='''
export const functions={}, requireRealUser=async()=>({uid:"fixture-user"});
const role=()=>document.body.dataset.view||"coach";
const mode=()=>role()==="athlete"?(location.search.includes("adult")?"adult":"teen"):"parent";
const getRows=()=>{
 const r=role(),m=mode(),now=Date.now(), data=[
 {id:"topic-a",athleteUid:"FIXTURE_A",athleteName:"Alex Rivera",subject:"Practice schedule",mode:m,role:r,status:"open",updatedAt:now-1000,unread:true,count:12,promptAt:10},
 {id:"topic-b",athleteUid:"FIXTURE_A",athleteName:"Alex Rivera",subject:"Equipment question",mode:m,role:r,status:"open",updatedAt:now-2000,unread:false,count:2,promptAt:10},
 {id:"topic-c",athleteUid:"FIXTURE_B",athleteName:"Jordan Lee",subject:"Travel arrangements",mode:m,role:r,status:"open",updatedAt:now-3000,unread:false,count:2,promptAt:10},
 {id:"archive",athleteUid:"FIXTURE_A",athleteName:"Alex Rivera",subject:"Old schedule",mode:m,role:r,status:"resolved",updatedAt:now-4000,unread:false,count:3,promptAt:10},
 {id:"foreign",athleteUid:"FOREIGN",athleteName:"Denied",subject:"Unauthorized",mode:m,role:r==="coach"?"parent":"coach",status:"open",updatedAt:now+1000,unread:true,count:2,promptAt:10}];
 if(r==="parent"||r==="coach") data.push({id:"teen",athleteUid:"FIXTURE_A",athleteName:"Alex Rivera",subject:"Guardian-visible training question",mode:"teen",role:r,status:"open",updatedAt:now-5000,unread:true,count:2,promptAt:10});
 return data;
};
export const httpsCallable=(_f,name)=>async ({action,id,unreadOnly})=>{
 if(name!=="quickMessages")throw Error("Unexpected callable");
 const rows=getRows();
 if(action==="list")return {data:{threads:unreadOnly?rows.filter(r=>r.unread):rows}};
 if(action==="eligibility")return {data:{athleteId:"FIXTURE_A",name:"Alex Rivera",mode:mode()}};
 if(action==="open"){const row=rows.find(x=>x.id===id);if(row.role!==role())throw Error("Denied");return {data:{...row,messages:[{from:"parent",at:Date.now()-30000,body:"Can we move practice to Thursday?"},{from:"coach",at:Date.now()-28000,body:"Thursday works. I’ll see you at practice."}]}};}
 throw Error("No mutation permitted in this fixture: "+action);
};
'''
def serve(route):
 u=urlparse(route.request.url)
 if u.netloc!="person-first.test" or route.request.method!="GET":return route.abort()
 overrides={
 "/assets/js/firebase-init-para.js":fake,
 "/assets/js/coach-guard.js":'export const requireCoach=async()=>({uid:"coach-fixture"});',
 "/assets/js/parent-attention.js":'export const getParentRoster=async()=>({athletes:[{id:"FIXTURE_A",age:15,fullName:"Alex Rivera"},{id:"FIXTURE_B",age:12,fullName:"Jordan Lee"}]});',
 "/assets/js/member-attention-badges.js":'export const publishAttention=()=>{};',
 "/assets/js/notice-attention.js":'export const drawerRefresh=()=>()=>Promise.resolve();export const watchAttention=()=>{};export const refreshOnReturn=()=>{};export const refreshCommunications=()=>{};export const notifyRead=()=>{};',
 "/assets/js/athlete-nav.js":'',
 "/assets/js/parent-shell.js":'',
 }
 if u.path in overrides:return route.fulfill(content_type="application/javascript",body=overrides[u.path])
 p=root/u.path.lstrip("/")
 if p.is_dir():p/="index.html"
 if root in p.parents and p.is_file():return route.fulfill(path=p)
 return route.fulfill(status=404)
cases=[("coach","/communications/coach/hub.html",True),("parent","/parent/messages/index.html",True),("teen","/communications/athlete/messages.html?fixture=teen",True),("adult","/communications/athlete/messages.html?fixture=adult",True),("management","/management/hub/messages.html",False)]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or pw.chromium.executable_path)
 count=0
 for width in tuple(map(int,os.getenv("MESSAGE_TEST_WIDTHS","390,1440").split(","))):
  for theme in ("light","dark"):
   for role,path,can_send in cases:
    p=b.new_page(viewport={"width":width,"height":900},service_workers="block")
    p.route("**/*",serve);p.add_init_script(f'localStorage.setItem("coachHubTheme","{theme}");localStorage.setItem("parentTheme","{theme}");')
    p.goto(base+path)
    p.locator(".message-person-group").first.wait_for()
    assert "Unauthorized" not in p.locator("main").inner_text(),role
    active=p.locator("#list" if role=="coach" else ".private-panel .message-inbox" if role=="parent" else "#coachConversationList > .message-inbox").first
    if role=="parent":assert p.locator(".guardian-panel .message-person-row").count()==1
    assert active.locator(".message-person-group").count()==1,(role,p.locator("main").inner_text())
    assert active.locator(".message-topic-link").count()==2
    assert p.locator(".message-unread-dot").count()>=1
    assert active.locator(".message-person-row").count()==(3 if role=="coach" else 2)
    assert p.locator("main").evaluate("e=>e.scrollWidth<=e.clientWidth+2"),(role,width)
    if role=="coach" and width==390 and theme=="dark":
     p.screenshot(path="/tmp/sandman-person-first-inbox.png",full_page=True)
    active.locator(".message-person-group summary").click()
    active.locator(".message-topic-link").get_by_text("Practice schedule",exact=True).click()
    p.locator(".message-thread-header").wait_for()
    assert p.locator(".message-stream .bubble").count()==2
    assert p.locator(".message-stream").inner_text().find("Can we move practice")<p.locator(".message-stream").inner_text().find("Thursday works")
    assert p.get_by_role("button",name="Send message").count()==int(can_send),(role,width)
    if role=="coach":
     assert p.get_by_role("button",name="Close & archive",exact=True).count()==1
     assert not p.get_by_role("button",name="CC Management",exact=True).is_visible()
     if width==390 and theme=="dark":p.screenshot(path="/tmp/sandman-person-first-thread.png",full_page=True)
    if role=="parent":
     p.goto(base+"/parent/messages/index.html?thread=teen")
     p.locator(".message-thread-header").wait_for()
     assert p.get_by_role("button",name="Send message").count()==0
    p.close();count+=1
    print("PASS",role,width,theme,flush=True)
 b.close()
 print("PASS",count,"role/view/theme combinations")
