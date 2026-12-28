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
    files = [f for f in Path('public').rglob('*.html') if 'shared/management-shell.js' in f.read_text(errors='ignore')]
    js = Path('public/management/shared/management-shell-frame.js').read_text().split('export {')[0]
    assert len(files) >= 26
    for width in [390, 1366]:
        p.set_viewport_size(dict(width=width, height=800))
        for i, f in enumerate(files):
            p.goto('https://fixture.test/blank')
            html = re.sub('<script.*?</script>', '', f.read_text(), flags=re.S | re.I)
            p.set_content(html)
            p.evaluate('()=>{' + js + ';ensureManagementShellFrame()}')
            d = p.locator('.management-preferences')
            assert d.count() == 1, f
            assert d.evaluate("e=>e.nextElementSibling.id==='sidebarSignOutBtn'")
            d.evaluate('e=>e.open=true')
            if i == 0:
                p.select_option('.management-preferences [name=language]', 'es', force=True)
                p.select_option('.management-preferences [name=appearance]', 'night', force=True)
            assert d.locator('summary').inner_text() == 'Configuración', f
            if p.locator(".management-page-guide").count():
                assert p.locator(".management-page-guide__section [lang=es]").count() == 6, f
            assert p.evaluate('document.documentElement.dataset.managementTheme') == 'night'
            assert p.locator('#sidebarSignOutBtn').inner_text().lower().strip() == 'cerrar sesión'
            assert d.locator('select').first.evaluate('e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor]') == ['rgb(255, 255, 255)', 'rgb(32, 41, 56)'], f
            assert not d.evaluate('e=>e.scrollWidth>e.clientWidth+2'), f
            if i == len(files) - 1:
                p.select_option('.management-preferences [name=language]', 'en', force=True)
                p.select_option('.management-preferences [name=appearance]', 'day', force=True)
                assert d.locator('summary').inner_text() == 'Settings'
                p.emulate_media(media='print')
                assert not d.is_visible()
                p.emulate_media(media='screen')
        print(width, len(files), 'checked')
    b.close()
