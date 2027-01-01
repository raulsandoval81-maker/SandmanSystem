"""Run actual preview assets with isolated, synthetic Firebase/role responses; no live data."""
import json,os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[3]
ASSETS=ROOT/'public/curriculum/youth-preview'
ranks=['Shadow','Prospect','Competitor','Contender','Champion','Champion Extended Development']
counts=[14,20,23,23,27,14]
cards=[{'id':f'fixture-{n}-{i}','title':f'Lesson {n+1}.{i+1}','rank':rank,'objective':'Coach-guided synthetic test objective.',
        'prerequisites':[], 'family':'fixture','competency':'revisit','pending':False}
       for n,rank in enumerate(ranks) for i in range(counts[n])]
def serve(route):
    u=urlparse(route.request.url);path=u.path
    if path.startswith('/curriculum/youth-preview/'):
        name=path.rsplit('/',1)[-1] or 'index.html'
        mime={'index.html':'text/html','preview.css':'text/css','preview.js':'text/javascript'}[name]
        route.fulfill(status=200,content_type=mime,body=(ASSETS/name).read_text());return
    if path=='/assets/js/firebase-init.js':
        body='''const current = new URLSearchParams(location.search).has("denied") ? null : {uid:"fixture",isAnonymous:false};
        export const auth={currentUser:current,authStateReady:async()=>{},onAuthStateChanged:()=>{}};
        export const functions={};
        const allCards=CARDS;
        export const httpsCallable=()=>async payload=>({data:{version:"youth-curriculum-preview-v1",cards:payload.cardId?allCards.filter(c=>c.id===payload.cardId):allCards}});'''.replace('CARDS',json.dumps(cards))
    elif path=='/assets/js/admin-guard.js':body='export async function requireAdmin(){return {}}'
    elif path=='/assets/js/coach-guard.js':body='export async function requireCoach(){return {scope:{locationIds:["fixture"]},isSystemAdmin:false}}'
    elif path=='/assets/js/curriculum-catalog.js':body='export const curriculumLocations=()=>["fixture"];export const chooseCurriculumLocation=()=>"fixture"'
    elif path=='/coaches/execution/session-builder/session-entry-policy.js':body='export const SESSION_ROOMS=[{locationId:"fixture"}]'
    else:route.abort();return
    route.fulfill(status=200,content_type='text/javascript',body=body)
with sync_playwright() as pw:
    kwargs={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
    if os.environ.get('SYSTEM_CHROMIUM'):kwargs['executable_path']=os.environ['SYSTEM_CHROMIUM']
    browser=pw.chromium.launch(**kwargs)
    for role in ['admin','coach','athlete']:
      for scheme in ['light','dark']:
        for width in [390,1280]:
          page=browser.new_page(viewport={'width':width,'height':900},color_scheme=scheme)
          page.route('http://preview.test/**',serve)
          page.add_init_script(f"localStorage.setItem('coachHubTheme','{scheme}');localStorage.setItem('sandman-athlete-theme','{scheme}')")
          discipline='wrestling' if width==1280 else 'boxing'
          page.goto(f'http://preview.test/curriculum/youth-preview/?view={role}&discipline={discipline}&athleteId=fixture')
          page.wait_for_selector('details summary')
          assert page.locator('details').count()==6
          assert [page.locator('summary span').nth(i).text_content() for i in range(6)]==[f'{n} lessons' for n in counts]
          assert page.locator('details').nth(1).get_attribute('data-rank')=='prospect'
          body=page.locator('body').evaluate('(e)=>getComputedStyle(e).backgroundColor')
          assert body==('rgb(242, 237, 225)' if role=='admin' else 'rgb(227, 222, 211)' if scheme=='light' else 'rgb(16, 24, 32)'),(role,scheme,body)
          page.locator('summary').first.click()
          assert page.locator('details').first.locator('li a').count()==14
          assert page.locator('details[open] ul').evaluate('(e)=>getComputedStyle(e).display')=='grid'
          assert page.locator('body').evaluate('(e)=>e.scrollWidth<=innerWidth')
          if role=='admin' and width==1280 and scheme=='light' and os.environ.get('SCREENSHOT_PATH'):page.screenshot(path=os.environ['SCREENSHOT_PATH'])
          page.locator('details[open] a').first.click()
          page.wait_for_selector('#content[data-card-detail="true"]')
          assert page.locator('h1').inner_text()=='Lesson 1.1'
          assert page.locator('#content').evaluate('(e)=>getComputedStyle(e).borderRadius')=='14px'
          page.close()
    page=browser.new_page();page.route('http://preview.test/**',serve)
    page.goto('http://preview.test/curriculum/youth-preview/?view=admin&discipline=wrestling&denied=1')
    page.get_by_text('Preview unavailable.',exact=True).wait_for()
    assert page.locator('#content a').count()==0
    browser.close()
print('PASS 12 role/theme/viewport fixtures and signed-out denial')
