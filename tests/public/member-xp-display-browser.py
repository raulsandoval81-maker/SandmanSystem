"""Local synthetic display checks, no live Firebase connections or athlete records."""
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import os,re
root=Path("public").resolve()
base="https://member-xp.test"
paths=["/parent/my-athlete/index.html","/athletes/profile/mini-profile.html","/athletes/profile/athlete-profile.html","/athletes/profile/adult-profile.html"]
parent=(root/"parent/my-athlete/my-athlete.js").read_text()
parent=parent[parent.index("function renderAthlete(a = {})"):parent.index("async function getAthleteByUid")]
def serve(route):
    u=urlparse(route.request.url)
    if route.request.method!="GET" or u.netloc!="member-xp.test":return route.abort()
    p=root/u.path.lstrip("/")
    if u.path in paths:
        raw=p.read_text()
        raw=re.sub(r"<script\b[^>]*>[\s\S]*?</script>","",raw,flags=re.I)
        return route.fulfill(content_type="text/html",body=raw)
    if root in p.parents and p.is_file():return route.fulfill(path=p)
    return route.fulfill(status=404)
runner="""async ({src,xp,cap})=>{
 const {memberXpProgress}=await import('/assets/js/athlete-cleanup-copy.js');
 const setText=(id,value)=>document.getElementById(id).textContent=value, setHTML=(id,value)=>document.getElementById(id).innerHTML=value;
 const context={athleteUid:'F4_FIXTURE',disciplineIds:['wrestling'],activeDiscipline:'wrestling',combat:{xpCap:cap,stripeCount:3,rankName:'Warrior'}};
 const fn=new Function('getParentCombatContext','renderParentDisciplineSelector','getAthleteName','getVirtueTag','resolveLadder','getTier','canonicalPath2LegendRankName','findCurrentTier','resolveParentDisciplineXp','memberXpProgress','getInitial','setText','setHTML','parentGardenArt','showParentGarden','gardenTrack','youthCurrentBeltClass','getColorClass','renderSummaryStripeBoxes','renderDigitalBelt',src+';renderAthlete({});');
 fn(()=>context,()=>{},()=> 'Fixture',()=> 'HONOR',()=>[],()=> 'Warrior',()=> 'Warrior',()=>({cap,stripes:4}),()=>xp,memberXpProgress,()=> 'F',setText,setHTML,()=>'',()=>{},()=> 'teen',()=>'',()=> 'blue',()=>{},()=> '<span>Existing digital belt</span>');
 for(const e of document.querySelectorAll('[hidden]'))if(e.contains(document.getElementById('summary-xp')))e.hidden=false;
}"""
profile_runner="""async ({xp,cap,showThreshold,mini})=>{
 const {formatCombatXp,renderMemberXpMilestone}=await import('/athletes/profile/development-progress.js');
 const a=document.getElementById(mini?'percentText':'xpText'), b=document.getElementById(mini?'progressPercent':'xpPercent');
 const [amount,pct]=formatCombatXp(xp,cap,{showThreshold}).split(' · ');
 a.textContent=amount;b.textContent=pct;
 for(const e of document.querySelectorAll('[hidden]'))if(e.contains(a))e.hidden=false;
 renderMemberXpMilestone(a,xp,cap,showThreshold);
}"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or pw.chromium.executable_path)
    n=0
    for width in (390,1440):
        for theme in ("day","night"):
            p=b.new_page(viewport={"width":width,"height":900},service_workers="block")
            p.route("**/*",serve)
            p.goto(base+paths[0])
            p.evaluate("(theme)=>{document.documentElement.dataset.theme=theme;document.documentElement.dataset.parentTheme=theme;document.documentElement.lang='en'}",theme)
            p.evaluate(runner,{"src":parent,"xp":1335,"cap":1600})
            assert p.locator("#summary-xp").text_content()=="1,335 XP"
            assert p.locator("#summary-xp-percent").text_content()=="83%"
            assert "17% remaining" in p.locator("#milestone-xp").text_content()
            assert "1600" not in p.locator("#summary-xp").text_content()
            assert p.locator("#summary-xp").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
            n+=1
            for path in paths[1:]:
                p.goto(base+path)
                p.evaluate("(theme)=>document.documentElement.dataset.athleteTheme=theme",theme)
                mini="mini-profile" in path
                text_id="#percentText" if mini else "#xpText"
                src=(root/"athletes/profile"/("mini-profile.js" if mini else "profile.js")).read_text()
                assert "const showThreshold = false;" in src and "staffXpThresholdDisplay(" not in src
                p.evaluate(profile_runner,{"xp":1335,"cap":1600,"showThreshold":False,"mini":mini})
                assert p.locator(text_id).text_content()=="1,335 XP"
                assert p.locator("[data-member-xp-milestone]").count()==1
                assert "17% remaining" in p.locator("[data-member-xp-milestone]").text_content()
                p.evaluate(profile_runner,{"xp":555,"cap":1000,"showThreshold":False,"mini":mini})
                assert p.locator(text_id).text_content()=="555 XP"
                assert "45% remaining" in p.locator("[data-member-xp-milestone]").text_content()
                n+=2
            p.close()
    print(f"PASS {n} family/athlete-facing profile display combinations")
    b.close()
