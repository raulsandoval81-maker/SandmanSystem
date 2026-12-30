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
    if url.path == "/assets/js/firebase-init-para.js":
        return request.fulfill(body="export const auth={},functions={},httpsCallable=()=>()=>Promise.reject();",content_type="text/javascript")
    if url.hostname=="www.gstatic.com" and url.path.endswith("/firebase-auth.js"):
        return request.fulfill(headers={"Access-Control-Allow-Origin":"*"},content_type="text/javascript",
            body="export const onAuthStateChanged=(a,cb)=>cb(null),signInWithEmailAndPassword=()=>{},createUserWithEmailAndPassword=()=>{},sendPasswordResetEmail=()=>{},browserLocalPersistence={},browserSessionPersistence={},setPersistence=()=>{};")
    if url.path.endswith("/notice-attention.js"):
        return request.fulfill(body="export const drawerRefresh=()=>()=>{},refreshOnReturn=()=>{},watchAttention=()=>{};",content_type="text/javascript")
    if url.path == "/locations/locations.json":
        return request.fulfill(json={"locations":[{"id":"lompoc","name":"Synthetic Academy","serviceAreas":["Testville"],"enrollment":"open","url":"/test-only/"}]})
    path = (ROOT / url.path.lstrip("/")).resolve()
    if url.hostname != "fixture.test" or ROOT not in path.parents or not path.is_file():
        return request.abort()
    if path.suffix != ".html" or url.path in {"/coaches/settings/index.html", "/parent/auth.html"}:
        return request.fulfill(path=path)
    if url.path == "/index.html":
        # Exclude newsletter and expansion submission modules. Use the original finder script.
        return request.fulfill(body=re.sub(r'<script type="module".*?</script>', '', path.read_text(), flags=re.S),content_type="text/html")
    # Use the actual layout but omit backend initializers.
    body = re.sub(r"<script\b.*?</script>", "", path.read_text(), flags=re.I | re.S)
    if url.path in {"/coaches/today/index.html", "/coaches/practice/index.html", "/coaches/competition/index.html"}:
        body += '<script src="/coaches/_ui/coach-shell.js"></script>'
    if url.path.startswith("/admin/"):
        body = body.replace("</head>", '<script defer src="/assets/js/admin-nav.js"></script></head>')
    request.fulfill(body=body, content_type="text/html")

def assert_contrast(page, selector):
    """Check solid backgrounds on the named controls, including inherited colors."""
    colors = page.locator(selector).first.evaluate("""el => {
        const fg = getComputedStyle(el).color;
        for (let node=el; node; node=node.parentElement) {
          const bg = getComputedStyle(node).backgroundColor;
          if (bg.startsWith('rgb(')) return [fg,bg];
        }
        return [fg,'rgb(255, 255, 255)'];
    }""")
    def luminance(rgb):
        channels = [int(value)/255 for value in re.findall(r"\d+",rgb)]
        return sum(weight*(v/12.92 if v<=0.04045 else ((v+0.055)/1.055)**2.4)
                   for v,weight in zip(channels,[0.2126,0.7152,0.0722],strict=True))
    low, high = sorted(map(luminance, colors))
    assert (high+0.05)/(low+0.05)>=4.5, (selector,colors)

def run(p, width):
    p.set_default_timeout(3500)
    p.set_viewport_size({"width":width,"height":850})
    p.route("**/*", route)
    p.goto(ORIGIN+"/coaches/settings/index.html")
    p.wait_for_selector('[data-portal-header="Coach"]')
    p.locator('[data-setting-language="es"]').click()
    p.locator('[data-setting-theme="dark"]').click()
    assert p.locator('.coach-shell__nav-link').first.text_content() == "Inicio del entrenador"
    assert_contrast(p, '[data-setting-theme="dark"]')
    p.reload()
    assert p.evaluate('document.documentElement.dataset.theme') == "dark"
    assert p.evaluate('document.documentElement.lang') == "es"
    p.goto(ORIGIN+"/coaches/today/index.html")
    p.wait_for_selector('[data-portal-header="Coach"]')
    p.wait_for_function("document.querySelector('.daily-hero h1').textContent.trim()==='Operaciones diarias'")
    p.evaluate("document.querySelector('.mini-list').innerHTML='<div class=mini-list__empty>None pending</div>'")
    p.wait_for_function("document.querySelector('.mini-list__empty').textContent==='Nada pendiente'")
    for path,selector,expected in [
        ("practice",".practice-choice:last-child h3","Verificar clínica de fin de semana"),
        ("competition",".operations-card:first-child > span","01 · Planificar"),
    ]:
        p.goto(ORIGIN+"/coaches/"+path+"/index.html")
        p.wait_for_function("([s,t])=>document.querySelector(s)?.textContent.trim()===t",arg=[selector,expected])
        if path=="practice":
            assert p.locator("a.practice-choice").get_attribute("href")=="/coaches/daily-xp/?category=weekend-clinic"
            assert p.locator(".practice-choice").count()==4
    p.goto(ORIGIN+"/admin/command-center/index.html")
    p.wait_for_function("document.querySelector('#newProject').textContent.trim()==='Nuevo proyecto'")
    p.locator("#title").evaluate("e=>e.value='High · Sample'")
    p.select_option(".admin-display select[name=language]", "en", force=True)
    assert p.locator("#newProject").text_content()=="New project"
    p.locator("#resultCount").evaluate("e=>e.textContent='2 projects'")
    assert p.input_value("#title")=="High · Sample"
    p.select_option(".admin-display select[name=language]", "es", force=True)
    assert p.locator("#resultCount").text_content()=="2 proyectos"
    p.goto(ORIGIN+"/parent/auth.html")
    p.wait_for_selector("body.auth-ready")
    assert p.locator("h1").inner_text()=="Acceso familiar"
    assert p.evaluate("document.documentElement.dataset.parentAuthTheme")=="night"
    p.locator("#forgotPasswordBtn").click()
    assert p.locator("#loginStatus").inner_text()=="Introduzca primero su correo."
    assert_contrast(p, "#loginStatus")
    p.reload()
    assert p.locator("#loginBtn").inner_text()=="Iniciar sesión"
    p.goto(ORIGIN+"/admin/reception/index.html")
    p.locator("#adminShell").evaluate("e=>e.hidden=false")
    p.wait_for_selector(".admin-display",state="attached")
    assert p.locator("#statusFilter").input_value()=="ACTIVE"
    assert p.locator("#statusFilter option:checked").text_content().strip()=="Mensajes activos"
    p.evaluate("""() => {
        document.querySelector('#messageSearch').value='Messages';
        document.querySelector('#routingFormStatus').textContent='Choose an organization and location.';
        document.querySelector('#detailMessage').textContent='High';
    }""")
    p.wait_for_function("document.querySelector('#routingFormStatus').textContent==='Seleccione una organización y una sede.'")
    assert p.input_value("#messageSearch")=="Messages"
    assert p.locator("#detailMessage").text_content()=="High"
    p.goto(ORIGIN+"/admin/hub/dashboard.html")
    p.locator("#adminShell").evaluate("e=>e.hidden=false")
    p.wait_for_selector(".admin-display",state="attached")
    assert_contrast(p, ".admin-display select")
    assert p.input_value(".admin-display select[name=appearance]") == "dark"
    assert p.locator(".admin-nav-group a").first.text_content()=="Inicio de administración"
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    p.select_option(".admin-display select[name=language]", "en", force=True)
    p.select_option(".admin-display select[name=appearance]", "light", force=True)
    assert p.locator(".admin-nav-group a").first.text_content()=="Admin Home"
    assert_contrast(p, ".admin-display select")
    p.emulate_media(media="print")
    assert not p.locator(".admin-display").is_visible()
    p.emulate_media(media="screen")
    for page,age in [("mini-hub",10),("full-hub",15),("full-hub",30)]:
        p.goto(ORIGIN+"/athletes/hub/"+page+".html")
        js = (ROOT/"assets/js/athlete-nav.js").read_text()
        profile = """const age=%d, refreshAttention=()=>{}, persistVerifiedAthleteId=()=>{},
          resolveSignedInSelfAthlete=async()=>({athleteId:"fixture",athlete:{age}}),
          athleteExperience=()=>age<14?"mini":"full", isAdult=()=>age>=18,
          combatIqAgeAccess=()=>({age,allowed:true}), athleteProfilePage=()=>"/athletes/profile/",
          canonicalAthleteHref=path=>path, athleteSkillTreePage=()=>null, youthSkillTreeLink=()=>null;
        """ % age
        p.add_script_tag(type="module",content=profile+re.sub("^import .*","",js,flags=re.M))
        p.wait_for_selector('[data-portal-header="Athlete"]',state="attached")
        p.select_option("select[data-athlete-language]", "es",force=True)
        assert p.locator("#journeyProgress strong").text_content()=="Mi progreso"
        assert p.locator('[data-athlete-label="Home"]').text_content()=="Inicio"
        assert p.locator('[data-athlete-label="Message Coach"]').count()==int(age>=14)
        assert p.locator('[data-athlete-label="Home"]').get_attribute('href')=="/athletes/hub/"
        p.locator("button[data-athlete-theme]").evaluate("e=>e.click()")
        assert p.evaluate('localStorage["sandman-theme"]')=="dark"
        p.locator("button[data-athlete-theme]").evaluate("e=>e.click()")
        p.select_option("select[data-athlete-language]", "en",force=True)
        assert p.locator("#journeyProgress strong").text_content()=="My Progress"
        filename = "mini-profile" if age < 14 else "athlete-profile" if age < 18 else "adult-profile"
        p.goto(ORIGIN+"/athletes/profile/"+filename+".html")
        p.add_script_tag(type="module",content=profile+re.sub("^import .*","",js,flags=re.M))
        p.wait_for_selector('[data-portal-header="Athlete"]',state="attached")
        p.select_option("select[data-athlete-language]", "es",force=True)
        assert p.locator(".profile-accordion summary strong").filter(has_text=re.compile("^(Skills Development|Desarrollo de habilidades)$")).first.text_content()=="Desarrollo de habilidades"
        p.select_option("select[data-athlete-language]", "en",force=True)
        assert p.locator(".profile-accordion summary strong").filter(has_text=re.compile("^(Skills Development|Desarrollo de habilidades)$")).first.text_content()=="Skills Development"
    p.goto(ORIGIN+"/index.html")
    # Exercise real public validation with an offline module and no submission.
    newsletter = (ROOT/"assets/js/home-newsletter.js").read_text().split('from "/assets/js/firebase-init.js";',1)[1]
    p.add_script_tag(type="module",content=newsletter)
    p.locator("#homeNewsletterForm").evaluate("e=>e.dispatchEvent(new Event('submit',{cancelable:true}))")
    assert p.locator("#homeNewsletterStatus").text_content()=="Enter a valid email address."
    p.fill("#academyCity","Testville")
    p.locator(".finder__button").click()
    p.wait_for_selector("#academyResultLink")
    assert p.locator("#academyResultStatus").text_content()=="Enrollment Open"
    p.locator("[data-language-toggle]").first.click()
    assert p.locator("#academyResultStatus").text_content()=="Inscripciones abiertas"
    assert p.locator("#academyResultLink").get_attribute("href")=="/test-only/"
    assert p.input_value("#academyCity")=="Testville"
    assert p.locator("#homeNewsletterStatus").text_content()=="Ingresa un correo electrónico válido."
    assert p.locator("[data-theme-toggle]").first.get_attribute("aria-label")=="Cambiar al modo noche"
    assert p.locator('[data-lang-block="en"]').first.evaluate("e=>e.classList.contains('hidden-lang')")
    p.locator("[data-theme-toggle]").first.click()
    p.reload()
    assert p.evaluate("document.documentElement.dataset.theme")=="dark"
    assert p.locator(".finder__button").text_content()=="Buscar academia"
    print("PASS Coach, Admin, mini/full hubs, Public", width)

with sync_playwright() as w:
    browser=w.chromium.launch(executable_path=shutil.which("chromium"))
    for width in (375,1366):
        run(browser.new_page(),width)
    browser.close()
