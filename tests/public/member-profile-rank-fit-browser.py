"""Local rank portrait fit check on the actual athlete-facing HTML screens."""
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import os,re
root=Path("public").resolve();base="https://member-profile-fit.test"
cases={
 "/athletes/profile/mini-profile.html":("youth","belt-z2h-shadow",["Shadow","Prospect","Competitor","Contender","Champion"]),
 "/athletes/profile/athlete-profile.html":("teen","belt-p2l-apprentice",["Apprentice","Warrior","Hero","Veteran","Legend"]),
 "/athletes/profile/adult-profile.html":("adult","belt-q2m-apprentice",["Apprentice","Warrior","Hero","Veteran","Master"]),
}
def serve(route):
 u=urlparse(route.request.url)
 if route.request.method!="GET" or u.netloc!="member-profile-fit.test":return route.abort()
 p=root/u.path.lstrip("/")
 if u.path in cases:
  raw=re.sub(r"<script\b[^>]*>[\s\S]*?</script>","",p.read_text(),flags=re.I)
  return route.fulfill(content_type="text/html",body=raw)
 if root in p.parents and p.is_file():return route.fulfill(path=p)
 return route.fulfill(status=404)
runner="""async ({rank,track,belt})=>{
 const {renderAthleteRankPortrait}=await import('/assets/js/athlete-rank-portrait.js');
 const portrait=document.getElementById('rank-portrait');
 renderAthleteRankPortrait(portrait,{rank,track,beltClass:belt,shirtColor:"#ffffff",stripes:2,discipline:"wrestling"});
 for(let el=portrait;el;el=el.parentElement)el.hidden=false;
 document.body.classList.remove("auth-pending");document.body.classList.add("auth-ready");
 const name=portrait.querySelector(".rank-portrait__caption strong");
 const caption=name.parentElement;
 const range=document.createRange();range.selectNodeContents(name);
 const rect=range.getBoundingClientRect(), box=caption.getBoundingClientRect();
 return {label:name.textContent, lines:range.getClientRects().length, fits:rect.left>=box.left-1&&rect.right<=box.right+1,visible:rect.width>0};
}"""
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or pw.chromium.executable_path)
 count=0
 for width in (320,375,390,710,1440):
  for theme in ("day","night"):
   p=b.new_page(viewport={"width":width,"height":900},service_workers="block")
   p.route("**/*",serve)
   for path,(track,belt,ranks) in cases.items():
    p.goto(base+path);p.evaluate("(theme)=>{document.documentElement.dataset.athleteTheme=theme;document.documentElement.dataset.theme=theme}",theme)
    for rank in ranks:
     result=p.evaluate(runner,{"rank":rank,"track":track,"belt":belt})
     assert result=={"label":rank,"lines":1,"fits":True,"visible":True},(width,theme,path,result)
     count+=1
    if os.getenv("RANK_FIT_SCREENSHOT") and width==390 and theme=="day" and track=="teen":
     p.evaluate(runner,{"rank":"Apprentice","track":track,"belt":belt})
     p.locator("#rank-portrait").screenshot(path=os.environ["RANK_FIT_SCREENSHOT"])
   p.close()
   print("PASS",width,theme,flush=True)
 b.close()
 print("PASS",count,"portrait rank fit cases")
