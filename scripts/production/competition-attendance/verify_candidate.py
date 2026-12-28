"""Offline check with the protected source audit extracted and public baselines fetched separately."""
import sys,hashlib,subprocess,shutil,json
from pathlib import Path
import patch_attendance as p
base=Path(sys.argv[1]); hosting=Path(sys.argv[2]); dst=Path(sys.argv[3])
receipt=json.loads((base/"receipt.json").read_text())
assert receipt["status"]=="PASS_COMPETITION_SOURCE_READ_ONLY" and receipt["readOnly"] is True
for n,f in receipt["functions"].items():
    for rel,digest in f["modules"].items():assert hashlib.sha256((base/n/rel).read_bytes()).hexdigest()==digest
before={n:{str(x.relative_to(base/n)):x.read_bytes() for x in (base/n).rglob("*.js")} for n in p.NAMES}
out=p.patch_functions(before)
for n in out:
    assert set(out[n])=={"lib/competitions/"+n+".js","lib/competitions/competitionAttendance.js"}
    for path,raw in {**before[n],**out[n]}.items():
        f=dst/n/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
src={n:(hosting/n.removeprefix("public/")).read_bytes() for n in p.PINS["hosting"]}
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
subprocess.run(["node",str(p.ROOT/"test_attendance.cjs"),str(dst)],check=True)
for rel,digest in json.loads((p.ROOT/"candidate-hashes.json").read_text()).items():
    assert p.sha((dst/rel).read_bytes())==digest, "candidate inventory mismatch: "+rel
print("PASS_EXACT_COMPETITION_ATTENDANCE_OVERLAY")
