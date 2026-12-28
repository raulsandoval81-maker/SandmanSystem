"""Run from repository root with Python Playwright and Chromium. Intercept all requests offline."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import re, shutil
with sync_playwright() as w:
    b = w.chromium.launch(executable_path=shutil.which('chromium'))
    p = b.new_page()

    def route(r):
        f = Path('public' + r.request.url.split('.test')[-1].split('?')[0])
        if r.request.url.startswith('https://fixture.test/') and f.is_file():
            r.fulfill(path=f)
        else:
            r.fulfill(body='<body></body>', content_type='text/html')
    p.route('**/*', route)
    p.goto('https://fixture.test/test')
    p.evaluate('localStorage.setItem("lang","sp")')
    p.add_script_tag(path='public/assets/js/language.js')
    p.evaluate('document.dispatchEvent(new Event("sandman:components-ready"))')
    assert p.evaluate('document.documentElement.lang') == 'es'
    p.goto('https://fixture.test/parent/settings/index.html')
    assert p.input_value('#languagePreference') == 'es'
    p.select_option('#languagePreference', 'en')
    assert p.evaluate('localStorage["sandman-language"]') == 'en'
    p.goto('https://fixture.test/athlete')
    p.on('pageerror', lambda e: print(e, flush=True))
    js = Path('public/assets/js/athlete-nav.js').read_text()
    p.add_script_tag(type='module', content='const refreshAttention=()=>{},resolveSignedInSelfAthlete=async()=>({});' + re.sub('^import .*', '', js, flags=re.M))
    p.select_option('select[data-athlete-language]', 'es', force=True, timeout=2000)
    assert p.evaluate('localStorage["sandman-language"]') == 'es'
    assert p.locator('[data-athlete-links]').inner_text() == 'El menú del deportista no está disponible en esta vista'
    p.goto('https://fixture.test/parent/settings/index.html')
    p.reload()
    assert p.input_value('#languagePreference') == 'es'
    print('PASS legacy sp, public, parent, athlete drawer, reload')
    b.close()
