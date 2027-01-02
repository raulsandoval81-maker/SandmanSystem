"""Coach-only local presentation verification. No live connections or real records."""
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path("public").resolve()
base="https://coach-consistency.test"
# All operational shared-shell pages, excluding curriculum leaf cards and print-only surfaces.
paths=sorted({str(p.relative_to(root)) for d in ["coaches","communications/coach"] for p in (root/d).rglob("*.html") if "/cards/" not in str(p) and "data-coach-shell-content" in p.read_text(errors="replace") and "coach-shell.js" in p.read_text(errors="replace")})
assert len(paths)>=74
def serve(route):
    u=urlparse(route.request.url)
    if u.netloc!="coach-consistency.test" or route.request.method!="GET":return route.abort()
    p=root/u.path.lstrip("/")
    if p.is_dir():p/="index.html"
    if u.path=="/coaches/today/today.js":
        return route.fulfill(content_type="application/javascript",body='document.querySelector("[data-daily-protected]").hidden=false;document.getElementById("dailyStatus").hidden=true;')
    if u.path=="/assets/js/coach-guard.js":
        return route.fulfill(content_type="application/javascript",body='export const requireCoach=async()=>({uid:"fixture",staff:{displayName:"Coach Fixture",scope:{locationIds:[]}}}); export const coachLoginUrl=()=>"/login";export const isCoachAuthenticationError=()=>false;')
    if u.path=="/assets/js/notice-attention.js":
        return route.fulfill(content_type="application/javascript",body='export const drawerRefresh=()=>()=>Promise.resolve();export const watchAttention=()=>{};export const refreshOnReturn=()=>{};export const refreshCommunications=()=>{};')
    if root in p.parents and p.is_file():return route.fulfill(path=p)
    return route.fulfill(status=404)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or pw.chromium.executable_path)
    for width in [390,1440]:
        for theme in ["light","dark"]:
            p=b.new_page(viewport=dict(width=width,height=850),service_workers="block")
            p.route("**/*",serve);p.add_init_script(f'localStorage.setItem("coachHubTheme","{theme}")')
            for path in paths:
                p.goto(base+"/"+path,wait_until="domcontentloaded")
                assert p.locator(".coach-shell__brand").text_content()=="Sandman Coach",path
                expected=p.locator("body").get_attribute("data-coach-page")
                if path=="coaches/hub/index.html":expected="Combat · Strength · Honor"
                if expected:assert p.locator(".coach-shell__page-name").text_content()==" ".join(expected.split()),path
                assert p.locator("html").get_attribute("data-theme")==theme,path
                assert p.locator('[data-portal-header="Coach"]').count()<=1,path
                if path in ("coaches/lanes/strength/index.html","coaches/lanes/honor/index.html","coaches/notes/index.html"):
                    assert p.locator("main h1").count()==1,path
                if path in ("coaches/ceremonies/index.html","coaches/ceremonies/history.html","coaches/ceremonies/awards.html","coaches/ceremonies/certificates/generator.html"):
                    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1 && document.querySelector("main").scrollWidth<=document.querySelector("main").clientWidth+1'),path
            # Verify protected Daily fixture did not lose its real count targets or other destinations.
            p.goto(base+"/coaches/today/")
            assert p.locator('[data-daily-protected]').is_visible()
            assert p.locator('main a[href="/coaches/support/"]').count()==0
            assert p.locator('#coachShellDrawer a[href="/coaches/support/"]').count()==1
            assert p.locator('main a[href="/coaches/management-notice/"]').count()==1
            assert p.locator('#management-review-ping').count()==1 and p.locator('#count-testing').count()==1
            assert p.locator('.priority-card').count()==7
            assert p.evaluate('document.querySelector("main").scrollWidth <= document.querySelector("main").clientWidth+1')
            p.goto(base+"/coaches/ceremonies/certificates/generator.html")
            p.emulate_media(media="print")
            assert p.locator('#certificate').evaluate('e=>getComputedStyle(e).width')=="1056px"
            assert p.locator('#certificate').evaluate('e=>getComputedStyle(e).height')=="816px"
            p.close()
            print("PASS",width,theme,len(paths),"Coach shells plus Daily and print checks",flush=True)
    b.close()
