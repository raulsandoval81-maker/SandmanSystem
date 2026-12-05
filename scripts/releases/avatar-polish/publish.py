#!/usr/bin/env python3
"""Protected, rollback-pinned avatar Hosting overlay for Sandman production."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import argparse, gzip, hashlib, json, os, re, time, urllib.error, urllib.parse, urllib.request, uuid

TARGETS = {
    "production": ("sandmandashboard","sandman-main","https://sandmancombat.com",
                   ".github/workflows/avatar-polish-production-hosting.yml"),
    "staging": ("sandman-combat-staging","sandman-combat-staging","https://sandman-combat-staging.web.app",
                ".github/workflows/staging-exact-sha-release.yml"),
}
ENV = os.environ.get("AVATAR_ENV", "staging")
PROJECT,SITE,HOST,WORKFLOW = TARGETS[ENV]
BASE = "https://firebasehosting.googleapis.com/v1beta1/"
ROOT = Path(__file__).resolve().parent
ID = re.compile(r"[a-zA-Z0-9_-]+")
HEX = re.compile(r"[0-9a-f]{64}")
CODE_FILES = {
    "/assets/css/athlete-rank-portrait.css",
    "/assets/js/athlete-rank-portrait.js",
    "/assets/js/athlete-portrait-editor.js",
    "/assets/js/athlete-portrait-style.js",
}
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_): return None
opener = urllib.request.build_opener(NoRedirect)
def require(condition, message):
    if not condition: raise ValueError(message)
def sha(data): return hashlib.sha256(data).hexdigest()
def res(name, kind):
    prefix = f"sites/{SITE}/{kind}/"
    require(isinstance(name,str) and name.startswith(prefix) and ID.fullmatch(name[len(prefix):]), f"Wrong {kind} target")
    return name
def read(url, method="GET", body=None, token=None, mime="application/json"):
    require(method=="GET" or os.environ.get("AVATAR_MODE")=="deploy", "Writes are disabled outside deploy mode")
    headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"}
    if token: headers["Authorization"]="Bearer "+token
    if body is not None: headers["Content-Type"]=mime
    request=urllib.request.Request(url, data=body, method=method, headers=headers)
    with opener.open(request,timeout=40) as response:
        require(response.status in (200,201,204),f"Unexpected response: {response.status}")
        return response.read()
def api(token,method,path,body=None):
    data = read(BASE+path,method,None if body is None else json.dumps(body).encode(),token)
    return json.loads(data) if data else {}
def active(token):
    x=api(token,"GET",f"sites/{SITE}/releases?pageSize=1")["releases"][0]
    return res(x["name"],"releases"),res(x["version"]["name"],"versions")
def files(token,version):
    cursor=""; out={}; seen=set()
    while True:
        require(cursor not in seen,"Hosting pagination repeated")
        seen.add(cursor)
        query=urllib.parse.urlencode({"pageSize":1000,**({"pageToken":cursor} if cursor else {})})
        data=api(token,"GET",version+"/files?"+query)
        for entry in data.get("files",[]):
            path,digest=entry["path"],entry["hash"]
            require(path.startswith("/") and path not in out and HEX.fullmatch(digest),"Invalid Hosting manifest entry")
            out[path]=digest
        cursor=data.get("nextPageToken","")
        if not cursor: return out
def public(path, version):
    return read(HOST + urllib.parse.quote(path,safe="/") + "?avatar_check=" + urllib.parse.quote(version.rsplit("/",1)[-1] + "-" + uuid.uuid4().hex))
def local_inputs():
    plan=json.loads((ROOT/"manifest.json").read_text())
    require(set(plan)=={"prior","candidate"} and set(plan["candidate"])==set(plan["prior"])==CODE_FILES,
            "Avatar polish scope differs")
    candidate={}
    for path,digest in plan["candidate"].items():
        data=(ROOT.parents[2]/"public"/path.lstrip("/")).read_bytes()
        require(sha(data)==digest,f"Package checksum mismatch: {path}")
        candidate[path]=data
    return plan,candidate
def overlay(live,candidate):
    updated=dict(live); compressed={}
    for path,data in candidate.items():
        blob=gzip.compress(data,compresslevel=9,mtime=0)
        digest=sha(blob)
        updated[path]=digest
        compressed[digest]=blob
    require(set(live).issubset(updated),"Refusing to delete production files")
    require(all(updated[p]==h for p,h in live.items() if p not in candidate),"Unrelated production differences")
    return updated,compressed
def verify_public(checks,version):
    def check(pair):
        path,val=pair
        got=sha(public(path,version))
        return path if got!=val else ""
    with ThreadPoolExecutor(max_workers=8) as pool:
        return [x for x in pool.map(check,checks.items()) if x]
def main():
    mode=os.environ["AVATAR_MODE"]
    require(mode in {"verify", "preflight", "deploy"}, "Unknown mode")
    plan,candidate=local_inputs()
    if mode=="verify":
        print(f"AVATAR OFFLINE PAYLOAD PASS: {len(candidate)} avatar files.",flush=True)
        return
    require(os.environ.get("AVATAR_CONFIRM_PROJECT")==PROJECT,"Wrong project acknowledgement")
    source=os.environ.get("GITHUB_SHA","")
    require(re.fullmatch(r"[a-f0-9]{40}",source) and os.environ.get("AVATAR_CONFIRM_SOURCE")==source,
            "Wrong exact reviewed source")
    require(os.environ.get("GITHUB_REPOSITORY")=="raulsandoval81-maker/SandmanSystem" and
            os.environ.get("GITHUB_REF")=="refs/heads/main" and
            os.environ.get("GITHUB_WORKFLOW_REF")==f"raulsandoval81-maker/SandmanSystem/{WORKFLOW}@refs/heads/main" and
            os.environ.get("GITHUB_RUN_ATTEMPT")=="1","Wrong protected release context")
    if mode=="deploy":
        require(os.environ.get("AVATAR_APPROVAL")==f"APPROVE_AVATAR_POLISH_{ENV.upper()}_4_ASSETS",
                "Missing exact four-file avatar approval")
        expected=(res(os.environ.get("AVATAR_EXPECTED_RELEASE"),"releases"),res(os.environ.get("AVATAR_EXPECTED_VERSION"),"versions"))
    if ENV=="staging":
        token=os.environ.get("AVATAR_STAGING_ACCESS_TOKEN","").strip()
        require(token and not any(x.isspace() for x in token),"Missing staging token")
    else:
        import google.auth
        from google.auth.transport.requests import Request
        creds, project = google.auth.default(scopes=["https://www.googleapis.com/auth/firebase"])
        require(project==PROJECT,"Wrong authenticated Firebase project")
        creds.refresh(Request())
        token=creds.token
        good=all(sha(read("https://sandman-combat-staging.web.app"+path+"?avatar_polish="+uuid.uuid4().hex))==digest
                 for path,digest in plan["candidate"].items())
        require(good,"The four approved files must match the staging publish before production")
    old_release,old_version=active(token)
    if mode=="deploy":
        require((old_release,old_version)==expected,"Live Hosting differs from reviewed preflight; no writes")
    baseline=api(token,"GET",old_version)
    require(baseline.get("status")=="FINALIZED" and isinstance(baseline.get("config"),dict),"Current version is not finalized or lacks Hosting config")
    old_map=files(token,old_version)
    require(len(old_map)==int(baseline.get("fileCount",0)) and len(old_map)>100,"Incomplete staging file inventory")
    require(CODE_FILES <= old_map.keys(),"Expected live avatar files missing")
    if ENV=="staging":
        marker=json.loads(public("/staging-environment.json",old_version))
        require(marker.get("projectId")==SITE and marker.get("environment")=="staging" and marker.get("syntheticDataOnly") is True,
                "Not isolated staging")
    diffs=verify_public(plan["prior"],old_version)
    require(not diffs, "Live avatar baseline changed; do not overwrite: "+", ".join(diffs))
    require(active(token)==(old_release,old_version),"Active production changed during preflight")
    print(f"AVATAR POLISH {ENV.upper()} PREFLIGHT PASS: {len(candidate)} avatar files only; release {old_release}; rollback {old_version}",flush=True)
    if mode=="preflight": return
    expected,blobs=overlay(old_map,candidate)
    created=api(token,"POST",f"sites/{SITE}/versions",{"config":baseline["config"]})
    new_version=res(created["name"],"versions")
    ordered=sorted(expected.items()); requests=set()
    for i in range(0,len(ordered),900):
        result=api(token,"POST",new_version+":populateFiles",{"files":dict(ordered[i:i+900])})
        required=set(result.get("uploadRequiredHashes",[]))
        require(required<=blobs.keys(),"Hosting requested an unrelated asset; stopped before release")
        if required:
            endpoint="https://upload-firebasehosting.googleapis.com/upload/"+new_version+"/files"
            require(result.get("uploadUrl")==endpoint,"Unexpected Hosting upload destination")
            requests.update(required)
    for digest in sorted(requests):
        read(endpoint+"/"+digest,"POST",blobs[digest],token,"application/octet-stream")
    finalized=api(token,"PATCH",new_version+"?updateMask=status",{"status":"FINALIZED"})
    require(finalized.get("status")=="FINALIZED" and finalized.get("config")==baseline["config"],"Candidate status or config differs")
    require(files(token,new_version)==expected,"Candidate Hosting file inventory differs")
    require(active(token)==(old_release,old_version),"Active production changed; stopped before release")
    published=api(token,"POST",f"sites/{SITE}/releases?"+urllib.parse.urlencode({"versionName":new_version}),{})
    new_release=res(published["name"],"releases")
    print(f"AVATAR POLISH {ENV.upper()} RELEASE CREATED: {new_release}\nPrior version: {old_version}",flush=True)
    require(active(token)==(new_release,new_version),"Could not confirm active release. Do not rerun.")
    for delay in (0,3,7):
        if delay: time.sleep(delay)
        diffs=verify_public(plan["candidate"],new_version)
        if not diffs: break
    require(not diffs,"Release exists; public asset verification still pending. Do not rerun: "+", ".join(diffs))
    print(f"AVATAR POLISH {ENV.upper()} HOSTING PASS. Authenticated visual acceptance remains separate.",flush=True)
if __name__=="__main__":
    try: main()
    except urllib.error.HTTPError as failure:
        raise SystemExit(f"STOP: HTTP {failure.code}. Do not retry if a release may have been created.")
    except urllib.error.URLError as failure:
        raise SystemExit("STOP: Hosting network request failed. Check whether a release was created before retrying: "+str(failure.reason))
    except (ValueError,KeyError) as failure:
        raise SystemExit("STOP: "+str(failure))
