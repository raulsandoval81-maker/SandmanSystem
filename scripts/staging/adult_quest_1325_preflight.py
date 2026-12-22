"""Read-only staging baseline for merged Adult Quest #1325. No cloud writes."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

PROJECT = "sandman-combat-staging"
NUMBER = "991554514268"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = "staging-exact-sha-release.yml"
TARGET = "11dd8bf0e47171060744b9db1ffdf7fd91f09578"
SITE = "sites/" + PROJECT
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
CF = "https://cloudfunctions.googleapis.com/v2/"
STORAGE = "https://storage.googleapis.com/storage/v1/"
ORIGIN = "https://" + PROJECT + ".web.app"
OUT = Path("adult-quest-1325-preflight.json")
PLAN = json.loads(Path(__file__).with_suffix(".json").read_text())
HEX = re.compile(r"[0-9a-f]{64}")
SAFE_ID = re.compile(r"[a-zA-Z0-9_-]+")

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def digest(value):
    return sha(json.dumps(value, sort_keys=True, separators=(",", ":")).encode())

def validate_plan():
    require(PLAN["project"] == PROJECT and PLAN["target"] == TARGET, "Wrong plan target")
    rows = PLAN["compare"]
    paths = [r["path"] for r in rows]
    require(len(paths) == len(set(paths)) == 49 and len(PLAN["changed"]) == 26
            and paths[:26] == PLAN["changed"], "Unexpected comparison scope")
    for row in rows:
        p = row["path"]
        require(p.startswith(("/athletes/", "/assets/", "/coaches/"))
                and all(v not in (".", "..", "") for v in p[1:].split("/"))
                and all(row[k] is None or HEX.fullmatch(row[k]) for k in ("prior", "candidate")),
                "Bad compare row")
    require([r["path"] for r in rows if r["candidate"] is None] ==
            ["/athletes/profile/adult-profile.js"], "Unexpected deletion")
    require(set(PLAN["excludedFromFutureOverlay"]) == {
        "/assets/js/runtime-environment.js", "/assets/js/f8-strength-honor-access.js"},
        "Preserve runtime and Youth policy")
    require(PLAN["functions"] == ["getAthleteSkillsSummary", "collectedAthleteAwards", "promoteTier"]
            and PLAN["dependencyFunctions"] == ["getAthleteProfileFeed", "spartanSessionCall"],
            "Wrong callable scope")

def guard(env):
    exact = {"GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
             "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
             "GITHUB_WORKFLOW_REF": REPO + "/.github/workflows/" + WORKFLOW + "@refs/heads/main",
             "CONFIRM_PROJECT": PROJECT, "CONFIRM_TARGET": TARGET,
             "STAGING_RELEASE": "adult-quest-1325", "STAGING_ACTION": "adult-quest-1325-readonly"}
    require(all(env.get(k) == v for k,v in exact.items())
            and re.fullmatch(r"[a-f0-9]{40}", env.get("GITHUB_SHA",""))
            and env.get("CONFIRM_HEAD") == env["GITHUB_SHA"],
            "Protected staging dispatch with exact SHAs required")

def candidate(root):
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    require(head == TARGET, "Candidate checkout is not the reviewed merge")
    for row in PLAN["compare"]:
        p = root / "public" / row["path"].lstrip("/")
        if row["candidate"] is None:
            require(not p.exists(), "Expected retired profile script absent")
        else:
            require(p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root.resolve())
                    and sha(p.read_bytes()) == row["candidate"], "Candidate bytes differ: " + row["path"])

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

OPENER = build_opener(NoRedirect())

def get(url, token=None, cap=12_000_000, hash_only=False):
    require(url.startswith((HOST, CF, STORAGE, ORIGIN + "/")), "Unexpected URL")
    require(not token or not url.startswith(ORIGIN), "Never attach token to public Hosting")
    headers = {"Accept-Encoding": "identity", "Cache-Control": "no-cache"}
    if token:
        headers["Authorization"] = "Bearer " + token
    try:
        with OPENER.open(Request(url, headers=headers, method="GET"), timeout=40) as response:
            require(response.status == 200, "Unexpected GET status")
            if hash_only:
                h, count = hashlib.sha256(), 0
                while True:
                    block = response.read(1024 * 1024)
                    if not block:
                        break
                    count += len(block)
                    require(count <= cap, "Response exceeds approved byte limit")
                    h.update(block)
                require(count > 0, "Empty response")
                return h.hexdigest()
            raw = response.read(cap + 1)
            require(len(raw) <= cap, "Response exceeds approved byte limit")
            return json.loads(raw)
    except HTTPError as e:
        if e.code == 404:
            return None
        raise RuntimeError("Read-only request failed HTTP " + str(e.code)) from None

def resource(value, kind):
    prefix = SITE + "/" + kind + "/"
    require(isinstance(value, str) and value.startswith(prefix)
            and SAFE_ID.fullmatch(value[len(prefix):]), "Unexpected Hosting resource")
    return value

def hosting(token):
    path = SITE + "/channels/live/releases"
    r = get(HOST + path + "?pageSize=1", token)["releases"][0]
    require(r["name"].startswith(path + "/"), "Wrong Hosting channel")
    version = resource(r["version"]["name"], "versions")
    meta = get(HOST + version, token)
    require(meta["name"] == version and meta["status"] == "FINALIZED"
            and isinstance(meta["config"], dict), "Rollback version unavailable")
    files, seen, cursor = {}, set(), ""
    while True:
        require(cursor not in seen, "Repeated Hosting file page")
        seen.add(cursor)
        page = get(HOST + version + "/files?" + urlencode({"pageSize":500,
                    **({"pageToken":cursor} if cursor else {})}), token)
        for row in page.get("files", []):
            p, h = row["path"], row["hash"]
            require(p.startswith("/") and p not in files and HEX.fullmatch(h), "Invalid Hosting inventory")
            files[p] = h
        cursor = page.get("nextPageToken", "")
        if not cursor:
            break
    require(len(files) > 500, "Incomplete Hosting inventory")
    return {"release":r["name"],"version":version,"configDigest":digest(meta["config"]),
            "inventoryDigest":digest(files),"fileCount":len(files),"files":files}

def callable_info(name, token, needs_archive):
    path = "projects/" + PROJECT + "/locations/us-central1/functions/" + name
    row = get(CF + path, token)
    if row is None:
        return {"name":name,"state":"ABSENT","requiresSeparateCreateApproval":True}
    require(row["name"] in (path, path.replace(PROJECT, NUMBER, 1))
            and row["state"] == "ACTIVE" and row["environment"] == "GEN_2",
            "Unexpected callable health or identity: " + name)
    build, service = row["buildConfig"], row["serviceConfig"]
    require(build["entryPoint"] == name, "Wrong entrypoint")
    locator = build.get("sourceProvenance",{}).get("resolvedStorageSource",{})
    receipt = {"name":name,"state":"ACTIVE","runtime":build.get("runtime"),
               "entryPoint":build.get("entryPoint"),"revision":service.get("revision"),
               "serviceAccount":service.get("serviceAccountEmail"),
               "configDigest":digest({"build":build,"service":service}),
               "sourceGeneration":str(locator.get("generation",""))}
    if not needs_archive:
        return receipt
    bucket, key, gen = locator.get("bucket",""), locator.get("object",""), str(locator.get("generation",""))
    require(bucket == "gcf-v2-sources-" + NUMBER + "-us-central1"
            and isinstance(key,str) and 0 < len(key) < 1025
            and re.fullmatch(r"[0-9]{1,20}", gen), "Unverified staging archive locator: " + name)
    receipt["sourceBucket"], receipt["sourceObject"] = bucket, key
    url = STORAGE + "b/" + quote(bucket,safe="") + "/o/" + quote(key,safe="") + "?" + urlencode({"alt":"media","generation":gen})
    receipt["sourceArchiveSha256"] = get(url, token, cap=100_000_000, hash_only=True)
    require(receipt["sourceArchiveSha256"], "Prior archived source does not exist")
    policy = get(CF + path + ":getIamPolicy", token)
    require(policy is not None, "Callable IAM unavailable")
    receipt["iamDigest"] = digest(policy)
    return receipt

def preflight():
    guard(os.environ)
    validate_plan()
    token = os.environ.get("STAGING_READ_TOKEN", "").strip()
    require(bool(token), "No protected staging credential")
    receipt = {"project":PROJECT,"target":TARGET,"workflowHead":os.environ["GITHUB_SHA"],
               "mode":"read-only","comparisons":[],"functions":[],"blockers":[]}
    try:
        base = hosting(token)
        receipt["hosting"] = base
        for r in PLAN["compare"]:
            p = r["path"]
            observed = get(ORIGIN + quote(p,safe="/") + "?q2m_preflight=" + os.environ["GITHUB_RUN_ID"],
                           cap=25_000_000, hash_only=True)
            receipt["comparisons"].append({**r,"observed":observed,
                       "inventoryPresent":p in base["files"],
                       "matchesCandidate":observed==r["candidate"],
                       "matchesEarlierObservation":observed==r["prior"]})
            if (observed is not None) != (p in base["files"]):
                receipt["blockers"].append("Public response and inventory disagree: " + p)
            if p in PLAN["excludedFromFutureOverlay"]:
                receipt["comparisons"][-1]["preserveExisting"]=True
    except Exception as e:
        receipt["blockers"].append("Hosting inventory or comparison incomplete: " + type(e).__name__)
    for n in PLAN["functions"] + PLAN["dependencyFunctions"]:
        try:
            record=callable_info(n, token, n in PLAN["functions"])
            receipt["functions"].append(record)
            if record["state"] != "ACTIVE":
                receipt["blockers"].append("Missing callable: " + n)
        except Exception as e:
            receipt["functions"].append({"name":n,"state":"UNVERIFIED","reason":type(e).__name__})
            receipt["blockers"].append("Cannot verify callable or rollback source: " + n)
    OUT.write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    print(json.dumps({"status":"BASELINE_CAPTURED" if not receipt["blockers"] else "BASELINE_BLOCKED",
        "compared":len(receipt["comparisons"]),"blockers":receipt["blockers"],
        "observedVersion":receipt.get("hosting",{}).get("version")}),flush=True)
    require(not receipt["blockers"], "Staging baseline incomplete; no deployment permitted")

def selftest(root):
    validate_plan()
    candidate(root)
    env={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main",
        "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
        "GITHUB_WORKFLOW_REF":REPO+"/.github/workflows/"+WORKFLOW+"@refs/heads/main",
        "CONFIRM_PROJECT":PROJECT,"CONFIRM_TARGET":TARGET,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40,
        "STAGING_RELEASE":"adult-quest-1325","STAGING_ACTION":"adult-quest-1325-readonly"}
    guard(env)
    for k,v in [("CONFIRM_PROJECT","sandmandashboard"),("GITHUB_REF","refs/heads/elsewhere"),
                ("STAGING_ACTION","deploy"),("CONFIRM_TARGET","b"*40),("GITHUB_RUN_ATTEMPT","2"),("CONFIRM_HEAD","b"*40)]:
        try:
            guard({**env,k:v})
        except RuntimeError:
            continue
        raise RuntimeError("Guard accepted incorrect " + k)
    print("PASS_ADULT_1325_PINNED_CANDIDATE_AND_READONLY_GUARD")

if __name__ == "__main__":
    if len(sys.argv)==3 and sys.argv[1]=="selftest":
        selftest(Path(sys.argv[2]))
    elif sys.argv[1:]==["preflight"]:
        preflight()
    else:
        raise SystemExit("Use selftest REVIEWED or preflight")
