#!/usr/bin/env python3
"""Protected, rollback-pinned twenty-file Athlete Profile and Arsenal Hosting overlay. Production only after staging byte verification."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import gzip, hashlib, io, json, os, re, time, zipfile, urllib.error, urllib.parse, urllib.request, uuid

PROJECT, SITE = "sandmandashboard", "sandman-main"
HOST = "https://sandmancombat.com"
STAGED_HOST = "https://sandman-combat-staging.web.app"
WORKFLOW = ".github/workflows/athlete-profile-arsenal-production.yml"
BASE = "https://firebasehosting.googleapis.com/v1beta1/"
ROOT = Path(__file__).resolve().parent
ID = re.compile(r"[a-zA-Z0-9_-]+")
HEX = re.compile(r"[0-9a-f]{64}")
CODE_FILES = {
    "/assets/css/athlete-rank-portrait.css",
    "/assets/js/athlete-honor-card-context.js",
    "/assets/js/athlete-journey-routes.js",
    "/assets/js/athlete-pillar-card-labels.js",
    "/assets/js/athlete-portrait-editor.js",
    "/athletes/arsenal/arsenal.app.js",
    "/athletes/arsenal/arsenal.html",
    "/athletes/arsenal/arsenal.linker.js",
    "/athletes/arsenal/mini-arsenal.app.js",
    "/athletes/hub/full-hub.html",
    "/athletes/hub/index.html",
    "/athletes/hub/mini-hub.html",
    "/athletes/profile/adult-profile.html",
    "/athletes/profile/adult-profile.js",
    "/athletes/profile/athlete-profile.html",
    "/athletes/profile/development-progress.js",
    "/athletes/profile/index.html",
    "/athletes/profile/mini-profile.html",
    "/athletes/profile/mini-profile.js",
    "/athletes/profile/profile.js",
}
ADDITIONS = {'/assets/js/athlete-pillar-card-labels.js', '/assets/js/athlete-honor-card-context.js'}
INHERITED = {
    "/assets/js/athlete-nav.js": "67d976625145a600b0436c5f3e586842af506e3ef0ffc0e05aa2928d5073112c",
    "/assets/js/athlete-profile-read.js": "52886346e6be2003ecf947c4e500d08315c703027347ddac487cec90d99f6360",
    "/assets/js/athlete-self-context.js": "db9622c4b18d15a94f19ac628514b50e599740b35a1ecf37ba4e8501e83d6c7a",
    "/assets/js/athlete-portrait-style.js": "2b3244198eab9ea5769b28740595f2100a1884b7db1a5f785340e8bcb1408b64",
    "/assets/js/athlete-dashboard-data.js": "7475f55caccd43316e22f4ec51cbe76e2ac5edfadd04aa67ea5332391e967554",
    "/assets/js/athlete-rank-portrait.js": "903b196a774b4d059cab8f666b2c41f4057dcc9914e8bbb5dda12a9e8257d41d",
    "/assets/js/ladder.service.js": "b3b625edeba87024e630c88c8752b79420c4ccfc0f72d211e9c8f1fd57e1c9fa",
    "/assets/js/digital-belt.js": "5fd7dd9a4eca7bf6c52a902b0315f0e2409d4cedd43de31c57eece5a0c5f528e",
    "/athletes/arsenal/index.html": "dd1d9e825ed5f946411c94884cd55476757c67e3c6e19f153581e0dac7794346",
    "/athletes/auth/auth.js": "9e92e8ae29843f7a47fb4a49d3dab4786d7e7cf639c8494051584e4ca0006760",
    "/athletes/profile/profile.css": "5881effc414ce779ef5e0d3c0ffbce0849a8f853e8220acf043f7adf17e6b0c0",
    "/assets/js/spartan-session-client.js": "74a088c92702c42a3b3a831cdaae160a11ff7953a45edb6c06d607fac7c77b48",
    "/assets/js/lane-dashboard-state.js": "3c41383a3acb796da46c8a63baf3ae97d124f327f3c6298cfa78fa78e869d3f6",
    "/assets/js/f8-strength-honor-access.js": "38f7dd1f0ca11eebeab7bcb95f5146c47426448d866d86c3f9ff20d1ca5b455c",
    "/assets/js/firebase-init.js": "3b723e8db7f8b5dede2e3580bd3681e40cccd2544491ad75d82becc03713a831"
}
FUNCTION_RESOURCE = "projects/sandmandashboard/locations/us-central1/functions/getAthleteProfileFeed"
FUNCTION_URL = "https://cloudfunctions.googleapis.com/v2/" + FUNCTION_RESOURCE
PROFILE_REVISION = "getathleteprofilefeed-00058-mak"
SOURCE_URL_REQUEST = FUNCTION_URL + ":generateDownloadUrl"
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
    signing_read = (url == SOURCE_URL_REQUEST and method == "POST" and body == b"{}"
                    and bool(token) and os.environ.get("AVATAR_MODE") in {"preflight","deploy"})
    require(method=="GET" or signing_read or os.environ.get("AVATAR_MODE")=="deploy", "Writes are disabled outside deploy mode")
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
            "Athlete profile Hosting scope differs")
    require({name for name,digest in plan["prior"].items() if digest is None} == ADDITIONS,
            "Unexpected new progress and profile helper scope")
    require(all(isinstance(digest, str) and HEX.fullmatch(digest)
                for digest in [*plan["candidate"].values(), *(v for v in plan["prior"].values() if v is not None)]),
            "Invalid release digest")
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
def verify_staged(checks):
    def staged(path):
        suffix="?athlete_profile_review="+uuid.uuid4().hex
        return read(STAGED_HOST+urllib.parse.quote(path,safe="/")+suffix)
    marker=json.loads(staged("/staging-environment.json"))
    require(marker.get("projectId")=="sandman-combat-staging" and marker.get("environment")=="staging" and marker.get("syntheticDataOnly") is True,
            "Not isolated staging")
    def mismatch(entry):
        path, digest = entry
        return None if sha(staged(path)) == digest else path
    with ThreadPoolExecutor(max_workers=8) as pool:
        differences=[path for path in pool.map(mismatch, checks.items()) if path]
    require(not differences, "Staging files differ from the production candidate: "+", ".join(differences))
    print(f"ATHLETE PROFILE AND ARSENAL STAGING MATCH: {len(checks)} Hosting files.",flush=True)

def check_shared_dashboard_dependency(version):
    path="/assets/js/athlete-dashboard-data.js"
    staged=read(STAGED_HOST+path+"?release_check="+uuid.uuid4().hex)
    live=public(path, version)
    require(sha(staged)=="00da9df0d0e10eddefdb89576d7b4ab45219600ec162f71902549674aa0fe7ea"
            and sha(live)==INHERITED[path], "Shared dashboard dependency drifted")
    require(staged.replace(b'import { renderEarlyBirdAssignments } from "./early-bird-assignment-client.js";\n', b'', 1)
                  .replace(b'  void renderEarlyBirdAssignments(container, athleteId);\n', b'', 1)==live,
            "Shared dashboard delta is not isolated to its out-of-scope Early Bird rendering")

def production_token():
    import google.auth
    from google.auth.transport.requests import Request
    creds, project = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    require(project==PROJECT,"Wrong authenticated Firebase project")
    creds.refresh(Request())
    return creds.token

def function_source_pointer(row):
    require(row.get("name") == FUNCTION_RESOURCE and row.get("state") == "ACTIVE",
            "Expected live profile callable is unavailable")
    require(row.get("serviceConfig", {}).get("revision") == PROFILE_REVISION,
            "Live profile callable revision drifted")
    build = row.get("buildConfig", {})
    require(build.get("entryPoint") == "getAthleteProfileFeed" and build.get("runtime") == "nodejs22",
            "Unexpected live profile callable entry point or runtime")
    source = build.get("sourceProvenance", {}).get("resolvedStorageSource", {})
    bucket, name, generation = source.get("bucket"), source.get("object"), str(source.get("generation", ""))
    require(isinstance(bucket,str) and re.fullmatch(r"[A-Za-z0-9._-]{3,222}",bucket)
            and isinstance(name,str) and 0 < len(name) < 1024 and generation.isdigit(), "Live source generation is unproven")
    return bucket,name,generation

def download_source(url, pointer):
    bucket,name,want_generation = pointer
    u=urllib.parse.urlsplit(url)
    gen=urllib.parse.parse_qs(u.query).get("generation",[])
    require(u.scheme == "https" and u.netloc == "storage.googleapis.com"
            and urllib.parse.unquote(u.path) == f"/{bucket}/{name}" and not u.fragment and
            (not gen or gen == [want_generation]), "Signed source URL does not match the live resolved object")
    try:
        with opener.open(urllib.request.Request(url,method="GET"), timeout=45) as response:
            seen = response.headers.get("x-goog-generation")
            require((not seen or seen == want_generation) and bool(seen or gen), "Downloaded source generation is unproven")
            raw = response.read(10_000_001)
    except (urllib.error.HTTPError, urllib.error.URLError) as error:
        raise ValueError("Resolved source download failed (HTTP " + str(getattr(error, "code", "unavailable")) + ")") from None
    require(len(raw) <= 10_000_000, "Resolved source archive exceeds size bound")
    return raw

def source_inventory(raw):
    expected=json.loads((ROOT/"approved-function-source.json").read_text())
    require(len(expected)==26 and all(isinstance(v,str) and HEX.fullmatch(v) for v in expected.values()),
            "Invalid signed-off Sprint 4 source inventory")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        entries = archive.infolist()
        names=[file.filename for file in entries]
        require(len(names)==len(set(names)) and set(names)==expected.keys(), "Live Function package inventory differs")
        require(sum(file.file_size for file in entries) <= 1_000_000, "Unexpected uncompressed Function archive size")
        require(all(sha(archive.read(path)) == digest for path,digest in expected.items()),
                "Live Function source differs from the approved Sprint 4 package")
    return True

def verify_profile_backend(token):
    pointer=function_source_pointer(json.loads(read(FUNCTION_URL,token=token)))
    signed=json.loads(read(SOURCE_URL_REQUEST, "POST", b"{}", token))["downloadUrl"]
    source_inventory(download_source(signed,pointer))
    print("ATHLETE ROUTE PRODUCTION CALLABLE PROVENANCE PASS: exact approved source archive (not signed-in acceptance).",flush=True)
    return pointer

def main():
    mode=os.environ["AVATAR_MODE"]
    require(mode in {"verify", "preflight", "deploy"}, "Unknown mode")
    plan,candidate=local_inputs()
    if mode=="verify":
        print(f"ATHLETE ROUTE OFFLINE PAYLOAD PASS: {len(candidate)} Hosting files.",flush=True)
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
        require(os.environ.get("AVATAR_APPROVAL")=="APPROVE_ATHLETE_PROFILE_ARSENAL_PRODUCTION_20_ASSETS",
                "Missing exact twenty-file production approval")
        expected=(res(os.environ.get("AVATAR_EXPECTED_RELEASE"),"releases"),res(os.environ.get("AVATAR_EXPECTED_VERSION"),"versions"))
    verify_staged({**plan["candidate"],
                   **{p: INHERITED[p] for p in ("/assets/js/spartan-session-client.js",
                                                "/assets/js/lane-dashboard-state.js",
                                                "/assets/js/f8-strength-honor-access.js")}})
    token=production_token()
    profile_pointer=verify_profile_backend(token)
    old_release,old_version=active(token)
    if mode=="deploy":
        require((old_release,old_version)==expected,"Live Hosting differs from reviewed preflight; no writes")
    check_shared_dashboard_dependency(old_version)
    baseline=api(token,"GET",old_version)
    require(baseline.get("status")=="FINALIZED" and isinstance(baseline.get("config"),dict),"Current version is not finalized or lacks Hosting config")
    old_map=files(token,old_version)
    require(len(old_map)==int(baseline.get("fileCount",0)) and len(old_map)>100,"Incomplete production file inventory")
    require((CODE_FILES - ADDITIONS) | INHERITED.keys() <= old_map.keys(), "Expected live profile files missing")
    require(not ADDITIONS.intersection(old_map), "Unexpected new path overlaps production")
    diffs=verify_public({**INHERITED, **{path: digest for path,digest in plan["prior"].items() if digest is not None}},old_version)
    require(not diffs, "Live profile baseline changed; do not overwrite: "+", ".join(diffs))
    require(active(token)==(old_release,old_version),"Active production changed during preflight")
    print(f"ATHLETE ROUTE PRODUCTION PREFLIGHT PASS: {len(candidate)} Hosting files only; release {old_release}; rollback {old_version}",flush=True)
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
    require(function_source_pointer(json.loads(read(FUNCTION_URL,token=token)))==profile_pointer, "Live Function source pointer changed; stopped before release")
    require(active(token)==(old_release,old_version),"Active production changed; stopped before release")
    published=api(token,"POST",f"sites/{SITE}/releases?"+urllib.parse.urlencode({"versionName":new_version}),{})
    new_release=res(published["name"],"releases")
    print(f"ATHLETE ROUTE PRODUCTION RELEASE CREATED: {new_release}\nPrior version: {old_version}",flush=True)
    require(active(token)==(new_release,new_version),"Could not confirm active release. Do not rerun.")
    for delay in (0,3,7):
        if delay: time.sleep(delay)
        diffs=verify_public({**INHERITED, **plan["candidate"]},new_version)
        if not diffs: break
    require(not diffs,"Release exists; public asset verification still pending. Do not rerun: "+", ".join(diffs))
    print(f"ATHLETE ROUTE PRODUCTION HOSTING PASS. Authenticated visual acceptance remains separate.",flush=True)
if __name__=="__main__":
    try: main()
    except urllib.error.HTTPError as failure:
        raise SystemExit(f"STOP: HTTP {failure.code}. Do not retry if a release may have been created.")
    except urllib.error.URLError as failure:
        raise SystemExit("STOP: Hosting network request failed. Check whether a release was created before retrying: "+str(failure.reason))
    except (ValueError,KeyError,zipfile.BadZipFile) as failure:
        raise SystemExit("STOP: "+str(failure))
