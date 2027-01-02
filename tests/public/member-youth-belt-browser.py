"""Isolated current Youth digital belt and existing virtue tag display."""
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import os,re
root=Path("public").resolve()
base="https://member-belt.test"
paths=["/parent/my-athlete/index.html","/athletes/profile/mini-profile.html"]
js=(root/"parent/my-athlete/my-athlete.js").read_text()
tag=js[js.index("function getVirtueTag("):js.index("function getTier(")]
def serve(route):
    u=urlparse(route.request.url)
    if route.request.method!="GET" or u.netloc!="member-belt.test":return route.abort()
    p=root/u.path.lstrip("/")
    if u.path in paths:
        raw=re.sub(r"<script\b[^>]*>[\s\S]*?</script>","",p.read_text(),flags=re.I)
        return route.fulfill(content_type="text/html",body=raw)
    if root in p.parents and p.is_file():return route.fulfill(path=p)
    return route.fulfill(status=404)
runner="""async ({rank,sport,stripes,tag,fixture})=>{
 const {renderDigitalBelt}=await import('/assets/js/digital-belt.js');
 const {youthCurrentBeltClass}=await import('/assets/js/youth-current-belt.js');
 const className=youthCurrentBeltClass(rank,sport);
 document.getElementById('rankBar').innerHTML=renderDigitalBelt({colorClass:className,stripes,size:'small',stackedCombatBrand:true});
 if(document.getElementById('athlete-tag')){
  const getTag=new Function(tag+';return getVirtueTag;')();
  document.getElementById('athlete-tag').textContent=getTag(fixture);
 }
 document.body.classList.remove('auth-pending');
 document.body.classList.add('auth-ready');
 const belt=document.querySelector('#rankBar .sm-belt-body');
 return [getComputedStyle(belt,'::after').backgroundColor,document.querySelectorAll('#rankBar .sm-stripe.filled').length];
}"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or pw.chromium.executable_path)
    n=0
    for width in (390,1440):
        for theme in ("day","night"):
            p=b.new_page(viewport={"width":width,"height":900},service_workers="block")
            p.route("**/*",serve)
            for path in paths:
                p.goto(base+path)
                p.evaluate("(theme)=>{document.documentElement.dataset.theme=theme;document.documentElement.dataset.parentTheme=theme;document.documentElement.dataset.athleteTheme=theme}",theme)
                cases=[("Shadow","wrestling","rgb(156, 163, 175)"),("Shadow","boxing","rgb(244, 244, 244)"),("Shadow","muay-thai","rgb(244, 244, 244)"),("Prospect","wrestling","rgba(0, 0, 0, 0)"),("Competitor","boxing","rgba(0, 0, 0, 0)"),("Contender","muay-thai","rgba(0, 0, 0, 0)"),("Champion","wrestling","rgba(0, 0, 0, 0)")]
                for i,(rank,sport,center) in enumerate(cases):
                    result=p.evaluate(runner,{"rank":rank,"sport":sport,"stripes":i%5,"tag":tag,"fixture":{"mintVirtueTagDisplay":" ","mintTag":"EXISTING-TAG"}})
                    assert result==[center,i%5],(path,width,theme,rank,sport,result)
                    if path==paths[0]:assert p.locator("#athlete-tag").text_content()=="EXISTING-TAG"
                    n+=1
            p.close()
    print(f"PASS {n} rank/discipline display checks")
    b.close()
