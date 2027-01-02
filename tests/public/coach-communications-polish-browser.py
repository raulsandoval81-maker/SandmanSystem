"""Synthetic browser coverage; no Firebase or real message writes."""
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path("public").resolve(); base="https://comms-polish.test"
paths={'coaches/team/communication.html':'Communications','communications/coach/hub.html':'Conversation · Messaging','communications/coach/coach-thread.html':'Conversation · Messaging','communications/coach/broadcast.html':'Broadcast · Announcements','communications/coach/announcements-feed.html':'Bulletin · Post','communications/coach/bilingual-comms.html':'Bilingual Message Builder'}
def serve(route):
 u=urlparse(route.request.url)
 if u.netloc!="comms-polish.test" or route.request.method!="GET":return route.abort()
 p=root/u.path.lstrip("/")
 if p.is_dir():p/="index.html"
 if root in p.parents and p.is_file():return route.fulfill(path=p)
 return route.fulfill(status=404)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or pw.chromium.executable_path)
 for w in (390,844,1440):
  for theme in ("light","dark"):
   p=b.new_page(viewport={"width":w,"height":850},service_workers="block")
   p.route("**/*",serve);p.add_init_script(f'localStorage.setItem("coachHubTheme","{theme}")')
   for path,title in paths.items():
    p.goto(base+"/"+path,wait_until="domcontentloaded")
    assert p.locator("main h1").text_content()==title,path
    toggle=p.locator("#coachShellMenuToggle")
    assert toggle.evaluate("e=>getComputedStyle(e).backgroundColor")=="rgb(35, 35, 35)",path
    assert toggle.evaluate("e=>getComputedStyle(e).color")=="rgb(247, 247, 245)",path
    assert toggle.is_visible()==(w<901),path
    drawer=p.locator("#coachShellDrawer")
    for target,label in [('hub.html','Conversation · Messaging'),('broadcast.html','Broadcast · Announcements'),('announcements-feed.html','Bulletin · Post')]:
     assert drawer.locator('a[href="/communications/coach/'+target+'"]').text_content().strip()==label,path
    if w<901:
     toggle.click();assert toggle.get_attribute("aria-expanded")=="true";p.keyboard.press("Escape");assert toggle.get_attribute("aria-expanded")=="false"
   print("PASS",w,theme,len(paths),"pages",flush=True)
   p.close()
 b.close()
