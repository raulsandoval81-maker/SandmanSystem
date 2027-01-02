"""Run from repository root with Playwright and Chromium. No live connections."""
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

base = 'https://coach.test'
root = Path('public').resolve()
modules = {
    'coach-guard.js': '''export const requireCoach=async()=>({scope:{locationIds:["santa-ynez-valley","lompoc"]}});
      export const coachLoginUrl=()=>"/login",isCoachAuthenticationError=()=>false;''',
    'firebase-init.js': '''export const db={},functions={},auth={currentUser:{uid:"coach"},authStateReady:async()=>{},onAuthStateChanged:()=>()=>{}};
      export const httpsCallable=()=>async({discipline,location})=>{
        if(location!=="santa-ynez-valley"||discipline==="boxing")throw Error("Unassigned");
        const m=await(await fetch("/assets/data/youth-"+discipline+"-placement-manifest.json")).json();
        return {data:{version:"youth-curriculum-preview-v1",cards:m.placements.map(e=>({id:e.cardId,prerequisites:[]}))}};
      };''',
    'notice-attention.js': 'export const drawerRefresh=()=>{},watchAttention=()=>{},refreshOnReturn=()=>{};',
    'location-schedule.js': '''export const normalizeLocationId=x=>x,filterScheduleForAthlete=x=>x,
      scheduleCategoryLabel=()=>"Youth",scheduleProviderLabel=()=>"Academy",
      loadPublishedLocationSchedule=async(_,id)=>({locationName:id,status:"published",
      weekly:[{day:"Tuesday",title:"Wrestling fundamentals",time:"4:00 – 5:15 PM",instructor:"Coach",details:"Mat 1 · Bring water and wrestling shoes."}],
      events:[{title:"Team practice",details:"All groups",date:"Saturday"}]});'''
}


def serve(route):
    u = urlparse(route.request.url)
    if u.netloc != 'coach.test' or route.request.method != 'GET':
        return route.abort()
    f = root / u.path.lstrip('/')
    if f.is_dir():
        f /= 'index.html'
    if f.name in modules:
        return route.fulfill(content_type='application/javascript', body=modules[f.name])
    if root in f.parents and f.is_file():
        return route.fulfill(path=f)
    route.fulfill(status=404)


def check(browser, width, theme):
    page = browser.new_page(viewport={'width': width, 'height': 850}, service_workers='block')
    page.set_default_timeout(4000)
    page.route('**/*', serve)
    page.add_init_script(f'localStorage.setItem("coachHubTheme","{theme}")')
    page.on('pageerror', lambda e: print('page error', e))
    loc = page.locator

    def layout():
        loc('footer[data-portal-stamp]').wait_for()
        assert loc('html').get_attribute('data-theme') == theme
        assert page.evaluate('''()=>{const m=document.querySelector("main"),f=document.querySelector("footer").getBoundingClientRect();
          return m.scrollWidth<=m.clientWidth+1 && f.top>=m.getBoundingClientRect().bottom-1 && f.bottom>=innerHeight-1}'''), page.url
        assert not loc('.curriculum-secondary-links:visible').count()

    def click(selector):
        prior = page.url
        loc(selector).first.click()
        page.wait_for_function('prior=>location.href!==prior', arg=prior)
        assert page.evaluate('document.referrer') == prior

    def shot(name):
        if os.getenv('EVIDENCE'):
            page.screenshot(path=f'{os.environ["EVIDENCE"]}/{name}-{width}-{theme}.png')

    system = '/coaches/system/'
    schedule = 'a[href="/communications/coach/schedule.html"]'
    page.goto(base + system)
    layout()
    for url in ['/coaches/tools/', '/coaches/forms/', '/coaches/system/xp-corrections/']:
        click(f'main a[href="{url}"]')
        layout()
        assert loc('main a[href="/coaches/system/"]').bounding_box()['height'] >= 44
        if 'forms' in url:
            shot('forms')
        click('main a[href="/coaches/system/"]')
    for origin in [system, '/coaches/team/logistics.html']:
        page.goto(base + origin)
        click('main ' + schedule)
        loc('#daily-list .row-card').wait_for()
        layout()
        assert loc('.row-grid .field:visible').count() == 7
        assert 'santa-ynez-valley' in loc('#status').inner_text()
        if origin == system:
            shot('schedule')
    page.goto(base + system)
    click('main a[href="/coaches/cards/"]')
    loc('.coach-shell__nav-link.is-active[href="/coaches/system/"]').wait_for(state='attached')
    loc('#curriculumLocation').select_option('lompoc')
    assert not loc('[data-catalog-journey]:visible').count()
    loc('#curriculumLocation').select_option('santa-ynez-valley')
    assert loc('[data-catalog-journey]:visible').count() == 2
    layout()
    click('.curriculum-feature a')
    layout()
    assert loc('[data-catalog-program]:visible').count() == 4
    assert not loc('[data-catalog-program="adult-q2m-mma"]:visible').count()
    loc('details.reference summary').filter(has_text='Legacy session mix').click()
    assert page.get_by_role('button', name='Run', exact=True).is_visible()
    click('.curriculum-heading a')
    for age, slug in [('youth','z2h-wrestling'),('teen','p2l-boxing'),('adult','q2m-mma')]:
        hub = f'/coaches/cards/{age}/{slug}/'
        if age == 'adult':
            # No assigned Adult programs. Exercise only the existing static URL.
            page.goto(base + hub)
        else:
            page.goto(base + '/coaches/cards/')
            click(f'a[href="/coaches/cards/{age}/index.html"]')
            layout()
            assert loc('article[data-catalog-program]:visible').count() == 2
            click(f'a[href="{hub}"]')
        layout()
        if age == 'youth':
            loc('summary.placement-summary').first.wait_for()
            assert loc('details.placement-section').evaluate_all("xs=>xs.map(x=>x.querySelectorAll('a').length)") == [17,20,23,25,29,7]
            loc('summary.placement-summary').first.click()
        else:
            assert loc('.rank-entry').count() == 5
            shot(age+'-ranks')
            loc('.rank-entry summary').first.click()
            layout()
            assert loc('.rank-entry[open] .placement-card').count() == 20
            assert loc('.placement-card strong').first.evaluate('e=>getComputedStyle(e,"::before").content').startswith('counter(lesson)')
            shot(age+'-lessons')
        click('.placement-card')
        loc('.coach-card header .coach-rank-belt').wait_for()
        assert loc('.coach-card header .coach-rank-belt').evaluate('e=>getComputedStyle(e).backgroundImage').startswith('linear-gradient')
        assert loc('[data-assign]').count() == 3
        assert loc('.back-to-clipboard').get_attribute('href') == '/coaches/execution/clipboard-2.0/'
        page.evaluate('localStorage.removeItem("sandman_clipboard_v1")')
        for lane in ['technique','drill','live','live']:
            loc(f'[data-assign="{lane}"]').click()
        saved = page.evaluate('JSON.parse(localStorage.sandman_clipboard_v1)')
        assert len(saved) == 3 and all(base + c['href'] == page.url for c in saved)
    page.goto(base + '/coaches/cards/youth/z2h-boxing/')
    loc('[data-r2c-coach-index]').filter(has_text='temporarily unavailable').wait_for()
    assert not loc('.placement-card').count()
    for support, links in [('conditioning',['grappling/conditioning','striking/conditioning','mma/conditioning']),('games',['striking/striking-games','mma/mma-games'])]:
        page.goto(base + '/coaches/cards/' + support + '/')
        loc('.curriculum-heading').wait_for()
        for link in links:
            assert loc('a[href="/coaches/cards/support/'+link+'/index.html"]').count()==1
    assert loc('#grappling-games a').count()==14
    page.goto(base + '/coaches/cards/mat-talk/youth/standards/attitude.html')
    assert loc('html').get_attribute('data-theme') == ('night' if theme=='dark' else 'light')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    page.evaluate('localStorage.removeItem("sandman_clipboard_v1")')
    page.reload()
    loc('#addMatTalkBtn').click()
    assert len(page.evaluate('JSON.parse(localStorage.sandman_clipboard_v1)'))==2
    page.close()
    print('PASS', width, theme)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or pw.chromium.executable_path)
    for width in [390, 1440]:
        for theme in ['light', 'dark']:
            check(browser, width, theme)
    browser.close()
