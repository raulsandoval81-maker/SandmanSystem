"""Offline check with the protected source audit extracted and public baselines fetched separately."""
import sys,hashlib,subprocess,shutil,json
from pathlib import Path
import patch_attendance as p
base=Path(sys.argv[1]); hosting=Path(sys.argv[2]); dst=Path(sys.argv[3]); xp=Path(sys.argv[4])
receipt=json.loads((base/"receipt.json").read_text())
assert receipt["status"]=="PASS_COMPETITION_SOURCE_READ_ONLY" and receipt["readOnly"] is True
for n,f in receipt["functions"].items():
    for rel,digest in f["modules"].items():assert hashlib.sha256((base/n/rel).read_bytes()).hexdigest()==digest
before={n:{str(x.relative_to(base/n)):x.read_bytes() for x in (base/n).rglob("*.js")} for n in p.NAMES}
out=p.patch_functions(before)
for n in out:
    assert set(out[n])=={"lib/competitions/"+n+".js","lib/competitions/competitionAttendance.js","lib/competitions/competitionParticipationPolicy.js"}
    for path,raw in {**before[n],**out[n]}.items():
        f=dst/n/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
src={n:(hosting/n.removeprefix("public/")).read_bytes() for n in p.PINS["hosting"]}
xpBefore={n:{str(x.relative_to(xp/n)):x.read_bytes() for x in (xp/n).rglob("*.js")} for n in p.PINS["xp"]}
for n in p.PINS["xp"]:
    altered={k:dict(v) for k,v in xpBefore.items()}
    key=next(iter(p.PINS["xp"][n]));altered[n][key]+=b"\n"
    try:p.patch_xp(altered)
    except ValueError:pass
    else:raise AssertionError("Unpinned XP source accepted")
for n,delta in p.patch_xp(xpBefore).items():
    for path,raw in delta.items():
        f=dst/n/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
        subprocess.run(["node","--check",str(f)],check=True)
for path,raw in p.patch_hosting(src).items():
    f=dst/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
# fail closed on drift
for n in p.NAMES:
    altered={k:dict(v) for k,v in before.items()}
    key=next(iter(p.PINS["functions"][n]))
    altered[n][key]+=b"\n"
    try:p.patch_functions(altered)
    except ValueError:pass
    else:raise AssertionError("Unpinned Function accepted")
for key in src:
    try:p.patch_hosting({**src,key:src[key]+b"\n"})
    except ValueError:pass
    else:raise AssertionError("Unpinned Hosting accepted")
# Module syntax, including the browser script
for n in p.NAMES:
    subprocess.run(["node","--check",str(dst/n/"lib/competitions"/(n+".js"))],check=True)
shutil.copyfile(dst/"public/coaches/competition-schedule/competition-schedule.js",dst/"schedule.mjs")
subprocess.run(["node","--check",str(dst/"schedule.mjs")],check=True)
for rel in ["public/coaches/competition/linkedCompetition.js","public/coaches/execution/arena-flow/arena-flow.logic.js"]:
    shutil.copyfile(dst/rel,dst/"module-check.mjs")
    subprocess.run(["node","--check",str(dst/"module-check.mjs")],check=True)
from html.parser import HTMLParser
class ScriptParser(HTMLParser):
    def __init__(self):super().__init__();self.in_script=False;self.js=[];self.buffer=[]
    def handle_starttag(self,tag,attrs):
        if tag=="script" and "src" not in dict(attrs):self.in_script=True;self.buffer=[]
    def handle_data(self,data):
        if self.in_script:self.buffer.append(data)
    def handle_endtag(self,tag):
        if tag=="script" and self.in_script:self.js.append("".join(self.buffer));self.in_script=False
for rel in p.PINS["hosting"]:
    if rel.endswith(".html"):
        parser=ScriptParser();parser.feed((dst/rel).read_text())
        for js in parser.js:
            (dst/"module-check.mjs").write_text(js)
            subprocess.run(["node","--check",str(dst/"module-check.mjs")],check=True)
subprocess.run(["node",str(p.ROOT/"test_attendance.cjs"),str(dst)],check=True)
for rel,digest in json.loads((p.ROOT/"candidate-hashes.json").read_text()).items() if "--skip-inventory" not in sys.argv else []:
    assert p.sha((dst/rel).read_bytes())==digest, "candidate inventory mismatch: "+rel
print("PASS_EXACT_COMPETITION_ATTENDANCE_OVERLAY")
