"""Run from repo root. Only local resources and synthetic profile shells."""
from pathlib import Path
import re
import shutil
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path("public").resolve()
ORIGIN = "https://fixture.test"

def route(request):
    url = urlparse(request.request.url)
    path = (ROOT / url.path.lstrip("/")).resolve()
    if url.hostname != "fixture.test" or ROOT not in path.parents or not path.is_file():
        return request.abort()
    if path.suffix != ".html" or url.path == "/coaches/settings/index.html":
        return request.fulfill(path=path)
    # Use the actual layout but omit backend initializers.
    body = re.sub(r"<script\b.*?</script>", "", path.read_text(), flags=re.I | re.S)
    if url.path.startswith("/admin/"):
        body = body.replace("</head>", '<script defer src="/assets/js/admin-nav.js"></script></head>')
    request.fulfill(body=body, content_type="text/html")

def run(p, width):
    p.set_default_timeout(3500)
    p.set_viewport_size({"width":width,"height":850})
    p.route("**/*", route)
    p.goto(ORIGIN+"/coaches/settings/index.html")
    p.wait_for_selector('[data-portal-header="Coach"]')
    p.locator('[data-setting-language="es"]').click()
    p.locator('[data-setting-theme="dark"]').click()
    assert p.locator('.coach-shell__nav-link').first.text_content() == "Inicio del entrenador"
    p.reload()
    assert p.evaluate('document.documentElement.dataset.theme') == "dark"
    assert p.evaluate('document.documentElement.lang') == "es"
    p.goto(ORIGIN+"/admin/hub/dashboard.html")
    p.locator("#adminShell").evaluate("e=>e.hidden=false")
    p.wait_for_selector(".admin-display",state="attached")
    assert p.input_value(".admin-display select[name=appearance]") == "dark"
    assert p.locator(".admin-nav-group a").first.text_content()=="Inicio de administración"
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    p.select_option(".admin-display select[name=language]", "en", force=True)
    p.select_option(".admin-display select[name=appearance]", "light", force=True)
    assert p.locator(".admin-nav-group a").first.text_content()=="Admin Home"
    p.emulate_media(media="print")
    assert not p.locator(".admin-display").is_visible()
    p.emulate_media(media="screen")
    for page in ["mini-hub", "full-hub"]:
        p.goto(ORIGIN+"/athletes/hub/"+page+".html")
        js = (ROOT/"assets/js/athlete-nav.js").read_text()
        p.add_script_tag(type="module",content="const refreshAttention=()=>{},resolveSignedInSelfAthlete=async()=>({});"+re.sub("^import .*","",js,flags=re.M))
        p.wait_for_selector('[data-portal-header="Athlete"]',state="attached")
        p.select_option("select[data-athlete-language]", "es",force=True)
        assert p.locator("#journeyProgress strong").text_content()=="Mi progreso"
        p.locator("button[data-athlete-theme]").evaluate("e=>e.click()")
        assert p.evaluate('localStorage["sandman-theme"]')=="dark"
        p.locator("button[data-athlete-theme]").evaluate("e=>e.click()")
        p.select_option("select[data-athlete-language]", "en",force=True)
        assert p.locator("#journeyProgress strong").text_content()=="My Progress"
    p.goto(ORIGIN+"/index.html")
    p.evaluate('document.body.innerHTML=\'<button data-theme-toggle></button><p data-lang-block="es">Prueba</p><p data-lang-block="en">Test</p>\'')
    for name in ["theme", "language"]:
        p.add_script_tag(path=ROOT/("assets/js/"+name+".js"))
    p.evaluate('document.dispatchEvent(new Event("sandman:components-ready"));SandmanLanguage.applyLanguage("es")')
    assert p.locator("[data-theme-toggle]").get_attribute("aria-label")=="Cambiar al modo noche"
    assert p.locator('[data-lang-block="en"]').evaluate("e=>e.classList.contains('hidden-lang')")
    print("PASS Coach, Admin, mini/full hubs, Public", width)

with sync_playwright() as w:
    browser=w.chromium.launch(executable_path=shutil.which("chromium"))
    for width in (375,1366):
        run(browser.new_page(),width)
    browser.close()
