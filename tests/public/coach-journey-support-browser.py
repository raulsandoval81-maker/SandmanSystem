"""Isolated, read-only fixture of Coach journey and support screens."""
import os, re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path("public").resolve()
base="https://coach.test"
def serve(route):
    u=urlparse(route.request.url)
    if u.netloc != "coach.test" or route.request.method!="GET": return route.abort()
    p=root/u.path.lstrip("/")
    if p.is_dir(): p/= "index.html"
    if root in p.parents and p.is_file(): return route.fulfill(path=p)
    return route.fulfill(status=404)
contrast="""el=>{const rgb=v=>v.match(/[\\d.]+/g).slice(0,3).map(Number);
const lum=c=>rgb(c).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
let bg=el;while(bg&&getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;
const a=lum(getComputedStyle(el).color),b=lum(getComputedStyle(bg).backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)}"""
paths=[p for p in (root/'coaches/cards').rglob('*.html') if b'support-presentation.css' in p.read_bytes()]
assert len(paths)==43
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or pw.chromium.executable_path)
    for width in (390,1440):
        for theme in ("light","dark"):
            p=b.new_page(viewport=dict(width=width,height=850),service_workers="block")
            p.route("**/*",serve)
            p.add_init_script(f'localStorage.setItem("coachHubTheme","{theme}")')
            for f in paths:
                p.goto(base+"/"+str(f.relative_to(root)))
                assert p.locator("html").get_attribute("data-theme")==("night" if theme=="dark" else "light"),f
                assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),f
                for selector in (".page-header h1",".section-title",".exec-item",".hub-tile h2",".card-body h3",".card-body p",".game-btn",".toplinks a"):
                    e=p.locator(selector).first
                    if e.count():
                        score=e.evaluate(contrast)
                        assert score>=4.5,(f,theme,selector,score)
                assert p.locator("main").count()==1,f
            # Real static paths, no fake data or writes outside local test storage.
            for slug in ("teen/p2l-wrestling","teen/p2l-boxing","teen/p2l-kickboxing","adult/q2m-mma"):
                p.goto(base+"/coaches/cards/"+slug+"/")
                rows=p.locator("details.rank-entry")
                assert rows.count()==5
                assert rows.first.locator(".placement-card").first.is_visible()==False
                rows.first.locator("summary").click()
                assert rows.first.locator(".placement-card").count()==20
                assert rows.first.locator(".placement-card").first.is_visible()
                assert rows.first.locator(".placement-card strong").first.evaluate('e=>getComputedStyle(e,"::before").content').startswith("counter(lesson)")
                href=rows.first.locator(".placement-card").first.get_attribute("href")
                rows.first.locator(".placement-card").first.click()
                assert p.url==base+href
                assert p.locator("[data-assign]").count()==3
            p.goto(base+"/coaches/cards/support/striking/striking-games/index.html")
            assert p.locator(".hub-tile").count()==6
            p.locator(".hub-tile").first.click()
            p.evaluate('localStorage.removeItem("sandman_clipboard_v1")')
            p.locator("#addGameBtn").click()
            assert p.evaluate('JSON.parse(localStorage.sandman_clipboard_v1).length')==1
            for d in ("grappling","striking","mma"):
                p.goto(base+"/coaches/cards/support/"+d+"/conditioning/partner/index.html")
                p.evaluate('localStorage.removeItem("sandman_clipboard_v1")')
                item=p.locator("[data-cond]").first
                item.click();item.click()
                assert p.evaluate('JSON.parse(localStorage.sandman_clipboard_v1).length')==1
            p.close()
            print("PASS",width,theme,flush=True)
    b.close()
