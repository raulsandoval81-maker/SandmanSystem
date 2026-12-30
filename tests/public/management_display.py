"""Offline display checks. No Firebase sessions or production data."""
from pathlib import Path
from urllib.parse import urlparse
import re
import shutil
from playwright.sync_api import sync_playwright

ROOT = Path("public").resolve()
ORIGIN = "https://fixture.test/"
FRAME = "/management/shared/management-shell-frame.js"
CC = "management/hub/messages.html"
INBOX = "management/inbox/index.html"

def route(request):
    u = urlparse(request.request.url)
    file = (ROOT / u.path.lstrip("/")).resolve()
    if u.netloc != "fixture.test" or ROOT not in file.parents or not file.is_file():
        return request.abort()
    if file.suffix != ".html":
        return request.fulfill(path=file)
    body = re.sub(r"<script\b.*?</script>", "", file.read_text(), flags=re.S | re.I)
    if u.path == "/" + CC or u.path.endswith(("/messages/index.html","/athlete/messages.html","/coach-thread.html")):
        script = (ROOT / "parent/messages/conversations.js").read_text()
        script = script[script.index("const params ="):]
        fixture = """const functions={}, requireRealUser=async()=>true, publishAttention=()=>{};
        const getParentRoster=async()=>({athletes:[{id:"fixture",fullName:"Guide",age:15}]});
        const httpsCallable=()=>async()=>({data:{athleteId:"fixture",mode:"teen",name:"Guide",threads:location.search || view!=="management" ? [
          {role:view, athleteName:'Guide',subject:'Messages',status:'open',id:'fixture'}
        ]:[]}});"""
        body += '<script type="module">'+fixture+script+'</script>'
    else:
        body += f'<script type="module" src="{FRAME}"></script>'
    request.fulfill(body=body,content_type="text/html")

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

def check(page,width):
    page.set_default_timeout(4000)
    page.set_viewport_size({"width":width,"height":800})
    page.route("**/*",route)
    page.goto(ORIGIN+INBOX)
    page.evaluate("""async () => {
      const {mountFrame} = await import('/assets/js/portal-frame.js');
      mountFrame({role:"Management", header:document.querySelector(".management-header"),
        toggle:document.querySelector("#menuToggleBtn"), drawer:document.querySelector("#managementSidebar"),
        host:document.querySelector(".management-main")});
    }""")
    page.wait_for_function("Array.from(document.styleSheets).some(s => s.href?.endsWith('/portal-frame.css'))")
    page.select_option('.management-preferences [name=language]', 'es', force=True)
    page.select_option('.management-preferences [name=appearance]', 'night', force=True)
    assert_contrast(page,"#messageSearch")
    assert_contrast(page,".inbox-view.is-active")
    page.fill('#messageSearch','Guide · FEAR')
    page.evaluate("""() => {
      document.querySelector('#formStatus').textContent='Select a message first.';
      document.querySelector('#detailMessage').textContent='Messages';
    }""")
    page.wait_for_function("document.querySelector('#formStatus').textContent==='Seleccione primero un mensaje.'")
    assert page.locator('#emptyState').text_content().strip()=='No hay mensajes en esta vista.'
    assert page.locator('#detailMessage').text_content()=='Messages'
    assert page.locator('#messageSearch').input_value()=='Guide · FEAR'
    header=page.locator('.inbox-header').bounding_box()
    queue=page.locator('.inbox-layout').bounding_box()
    assert abs(header['x']-queue['x'])<2,(header,queue)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),width
    page.goto(ORIGIN+CC)
    page.wait_for_selector('.management-preferences')
    page.wait_for_function("document.querySelector('#coachConversationList').textContent.includes('Aún no hay conversaciones.')")
    assert page.evaluate("getComputedStyle(document.body).backgroundColor")=="rgb(12, 16, 23)"
    assert_contrast(page,".cc-heading h1")
    assert_contrast(page,".standalone-management select")
    page.goto(ORIGIN+CC+"?sample=1")
    page.wait_for_selector('.management-preferences')
    assert page.locator('.history strong').text_content()=='Messages'
    assert 'Guide' in page.locator('.history small').text_content()
    page.select_option('.management-preferences [name=appearance]', 'day', force=True)
    assert page.evaluate("getComputedStyle(document.body).backgroundColor")=="rgb(244, 241, 232)"
    assert_contrast(page,".history small")
    assert_contrast(page,".cc-heading h1")
    for path in [CC,'communications/safety-review.html','intake-management/parent-link-tool.html']:
        page.goto(ORIGIN+path)
        page.wait_for_selector('.management-preferences')
        assert page.locator('.management-page-guide__section [lang=es]').count()==6,path
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),path
        page.emulate_media(media="print")
        assert not page.locator(".management-preferences").is_visible()
        page.emulate_media(media="screen")
    for path in ["parent/messages/index.html","communications/athlete/messages.html","communications/coach/coach-thread.html"]:
        page.goto(ORIGIN+path)
        page.wait_for_selector(".history",state="attached")
        assert page.locator(".history strong").text_content()=="Messages"
        assert "Guide" in page.locator(".history small").text_content()
        assert page.locator("main.quick").get_attribute("lang")=="es"
        if page.locator("textarea").count():
            page.locator("textarea").evaluate("e=>e.value='FEAR · Messages'")
            assert page.locator("textarea").get_attribute("placeholder")=="Escriba un mensaje breve…"
            page.evaluate("""() => {
              localStorage.setItem('sandman-language','en');
              localStorage.setItem('sandman-theme','dark');
              window.dispatchEvent(new Event('parent:language-change'));
            }""")
            assert page.locator("textarea").input_value()=="FEAR · Messages"
            assert page.locator("textarea").get_attribute("placeholder")=="Write a quick message…"
            assert page.locator("main.quick").get_attribute("data-quick-theme")=="night"
            page.evaluate("localStorage.setItem('sandman-language','es'); localStorage.setItem('sandman-theme','light')")
        assert_contrast(page,'.history small')
    print("PASS shared messages",width)
    print("PASS Inbox, CC, standalone guides",width)

def check_operations(page):
    page.set_default_timeout(2500)
    page.route("**/*",route)
    for area,selector,source,target in [
        ("pipeline-history","#historyStatus","2 of 4 cases shown.","Expedientes mostrados: 2 de 4."),
        ("enrollment-flow","#flowVisibleCount","1 record","1 registro"),
        ("logistics","#logisticsStatus","Current location operations loaded.","Se cargaron las operaciones de la sede actual."),
        ("pipeline-history","#historyStatus","Unable to load pipeline history.","No se pudo cargar el historial de admisiones."),
        ("enrollment-flow","#flowStatus","Loading enrollment flow…","Cargando el proceso de inscripción…"),
        ("xp-adjustments","#inactivityResolutionStatus","Select an athlete first.","Seleccione primero a un deportista."),
        ("members","#searchStatus","Searching existing athletes…","Buscando deportistas registrados…"),
        ("inventory","#movementGuidance","Subtracts unusable shirts and requires a reason.","Descuenta camisetas inutilizables y requiere un motivo."),
        ("schedule","#scheduleViewLabel","Daily Schedule","Horario diario"),
        ("attendance","#attendanceStatus","Attendance could not be loaded.","No se pudo cargar la asistencia."),
        ("reports","#reportsStatus","Loading reports…","Cargando informes…"),
        ("reports","#reportsStatus","1 finalized session included.","Se incluyó 1 sesión finalizada."),
        ("reports","#reportsStatus","0 finalized sessions included.","Se incluyeron 0 sesiones finalizadas."),
        ("attendance","#attendanceStatus","2 location-scoped attendance sessions loaded.","Se cargaron 2 sesiones de asistencia de la sede."),
        ("members","#searchStatus","3 athletes found. Select one.","Se encontraron 3 deportistas. Seleccione uno."),
        ("inventory","#inventoryStatus","Movement recorded. Remaining: 19","Movimiento registrado. Existencias restantes: 19"),
    ]:
        page.goto(ORIGIN+"management/"+area+"/index.html")
        chooser = page.locator('.management-preferences [name=language]')
        chooser.select_option("es",force=True)
        page.locator(selector).evaluate("(e,text)=>e.textContent=text",source)
        page.wait_for_function("([s,t])=>document.querySelector(s).textContent.trim()===t",arg=[selector,target])
        if area=="inventory":
            assert page.locator("#movementAction option[value=issued]").text_content().strip()=="Entrega"
            page.fill("#movementNote","FEAR · Guide")
        if area=="members":
            assert "nombre" in page.locator("#memberSearch").get_attribute("placeholder")
        chooser.select_option("en",force=True)
        assert page.locator(selector).text_content().strip()==source
        if area=="inventory":
            assert page.input_value("#movementNote")=="FEAR · Guide"
    print("PASS Management operational forms and status round trips")

with sync_playwright() as w:
    browser=w.chromium.launch(executable_path=shutil.which("chromium"))
    for width in [360,1366]:
        check(browser.new_page(),width)
    check_operations(browser.new_page())
    browser.close()
