"""Offline exact #1615 source-only callable + Hosting candidate; no deployment."""
import hashlib, importlib.util, json, os, subprocess, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
BASE="68f65bf02b557ed5c700f1d09a01bfe475199d34"
APP="726460af1711748ac98235000433ca9293ed6356"
TREE="99bcb5f755cee01bacde50cbde8378b0ec529337"
PATHS={
 "/assets/js/person-first-messages.js",
 "/coaches/_ui/coach-shell.css","/coaches/_ui/coach-shell.js",
 "/communications/athlete/messages.html","/communications/coach/coach-comms-workspace.css",
 "/communications/coach/coach-thread.html","/communications/coach/hub.html","/communications/coach/hub.js",
 "/management/hub/messages.html","/parent/messages/conversations.js","/parent/messages/index.html",
}
MODULES={
 "lib/modules/parent/quickMessages.js","lib/modules/parent/academyDay.js","lib/modules/parent/attentionSignal.js",
 "lib/services/guardianRelationship.js","lib/services/staffAuthorization.js",
}
BACKEND="functions/src/modules/parent/quickMessages.ts"
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args])
def pin(path,rev=APP):return git("show",rev+":"+path)
def main(build,output):
 for key in ("GOOGLE_APPLICATION_CREDENTIALS","FIREBASE_CONFIG","FIREBASE_TOKEN"):
  need(not os.environ.get(key),"Cloud credentials forbidden")
 need(subprocess.check_output(["node","--version"],text=True).strip()=="v22.24.0","Use pinned Node 22.24.0")
 need(git("rev-parse",APP+"^{tree}").decode().strip()==TREE,"Application tree mismatch")
 diff=set(git("diff","--name-only",BASE,APP,"--","public").decode().splitlines())
 need(diff=={"public"+p for p in PATHS},"Exact eleven Hosting files required")
 need(git("diff","--name-only",BASE,APP,"--","functions/src").decode().splitlines()==[BACKEND],"Unexpected callable source scope")
 for p in ("package.json","package-lock.json","tsconfig.json",BACKEND.removeprefix("functions/")):
  need((build/p).read_bytes()==pin("functions/"+p),"Source drift "+p)
 for path in MODULES:
  ts="src/"+path.removeprefix("lib/").removesuffix(".js")+".ts"
  need((build/ts).read_bytes()==pin("functions/"+ts),"Dependency source drift "+ts)
 need(not output.exists(),"Output must not exist")
 output.mkdir(parents=True)
 spec=importlib.util.spec_from_file_location("known_communications_packager",ROOT/"scripts/production/communications-1374/package.py")
 module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
 module.MODULES={"quickMessages":("modules/parent/quickMessages.js","unauthenticated")}
 module.ALLOWED={p.removeprefix("lib/") for p in MODULES}
 result=module.build(build,"quickMessages",output/"quickMessages.zip")
 names=set(result["files"])
 need(names==MODULES|{"package.json","package-lock.json","index.cjs"},"Unexpected archive members")
 hosting={}
 for p in sorted(PATHS):
  old,new=pin("public"+p,BASE),pin("public"+p)
  dest=output/"hosting"/p.lstrip("/");dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(new)
  hosting[p]={"oldSha256":sha(old),"candidateSha256":sha(new)}
 receipt={
  "applicationCommit":APP,"applicationTree":TREE,"baseCommit":BASE,
  "node":"22.24.0","scope":{"callables":["quickMessages"],"hostingReplacements":11,"rules":0,"recordMigrations":0},
  "function":result,"hosting":hosting,"deploymentAuthorized":False,
  "productionHostingReceipt":{"run":53251767990,"artifact":18446359327,"version":"sites/sandman-main/versions/858011d4003ef147","release":"sites/sandman-main/channels/live/releases/1798866723914000","count":3262,"inventoryDigest":"206d4c2ac398bbef5bc8f5d0b10339df8af2b764c6056ea5fa756b8ebb7e59ec","configDigest":"917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"},
  "productionQuickMessagesRollback":"Requires protected read-only capture of current function config, exact source generation and archive, IAM and revision before approval.",
  "staging":"Blocked until existing callable and required portal assets are reconciled. No creation, repair, or deployment authorized."
 }
 (output/"package-receipt.json").write_text(json.dumps(receipt,indent=2,sort_keys=True)+"\n")
 print("PASS_OFFLINE_1615_PACKAGE",len(hosting),"Hosting files",len(names),"archive members")
if __name__=="__main__":main(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve())
