"""Staging-only browser transport for the exact five verified callables."""
import json
import os
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

PROJECT = "sandman-combat-staging"
ROOT = f"projects/{PROJECT}/locations/us-central1/"
NUMERIC_ROOT = "projects/991554514268/locations/us-central1/"
RUN = "https://run.googleapis.com/v2/"
CF = "https://cloudfunctions.googleapis.com/v2/"
SITE = "https://sandman-combat-staging.web.app"
CALL = f"https://us-central1-{PROJECT}.cloudfunctions.net/"
REPO = "raulsandoval81-maker/SandmanSystem"
NAMES = ("scheduleTesting", "startTesting", "finalizeTestingSession", "retestAthlete", "promoteTier")
APPROVAL = "APPROVE_STAGING_APPLICATION_AUTH_TRANSPORT"
RECEIPT = Path("testing-promotion-transport.json")


def require(ok, error):
    if not ok:
        raise RuntimeError(error)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


HTTP = urllib.request.build_opener(NoRedirect)


def io(url, method="GET", data=None, headers=None):
    req = urllib.request.Request(url, method=method, data=None if data is None else json.dumps(data).encode(), headers=headers or {})
    try:
        response = HTTP.open(req, timeout=25)
    except urllib.error.HTTPError as e:
        response = e
    with response:
        return response.code, response.headers, response.read(2_000_000)


def api(base, target, method="GET", data=None):
    require(base in (CF, RUN) and target.startswith((ROOT, NUMERIC_ROOT)), "Nonstaging API target")
    status, _, body = io(base+target, method, data, {"Authorization":"Bearer "+os.environ["TRANSPORT_TOKEN"], "Content-Type":"application/json"})
    if status != 200:
        detail = json.loads(body).get("error", {}).get("message", "") if body.startswith(b"{") else ""
        raise RuntimeError(f"{method} {target.split('/')[-1]} HTTP {status} {detail[:380]}")
    return json.loads(body)


def save(result):
    RECEIPT.write_text(json.dumps(result, indent=2) + "\n")


def service_target(name):
    require(name in NAMES, "Unapproved service")
    return ROOT+"services/"+name.lower()


def read_service(name):
    target = service_target(name)
    obj = api(RUN, target)
    require(obj.get("name", "").endswith("/locations/us-central1/services/"+name.lower()) and obj.get("etag"), "Cloud Run identity mismatch")
    return obj


def patch(name, obj, public, dry_run=False):
    target = service_target(name)
    if dry_run:
        permissions = {"run.services.update", "run.services.setIamPolicy"}
        actual = api(RUN, target+":testIamPermissions", "POST", {"permissions":sorted(permissions)})
        require(permissions.issubset(set(actual.get("permissions",[]))), "Missing existing Cloud Run transport permissions: "+name)
        return
    require(read_service(name)["etag"]==obj["etag"], "Staging service changed before update: "+name)
    subprocess.run(["gcloud","run","services","update",name.lower(),"--project="+PROJECT,
                    "--region=us-central1","--no-invoker-iam-check" if public else "--invoker-iam-check",
                    "--quiet"], check=True, timeout=240)


def assert_app_gate(name):
    for pause in (0, 2, 4, 8):
        if pause: time.sleep(pause)
        status, headers, _ = io(CALL+name, "OPTIONS", headers={
            "Origin":SITE, "Access-Control-Request-Method":"POST",
            "Access-Control-Request-Headers":"authorization,content-type"})
        if status not in (200,204) or headers.get("Access-Control-Allow-Origin") not in (SITE,"*"):
            continue
        status, _, body = io(CALL+name, "POST", {"data":{}}, {"Content-Type":"application/json","Origin":SITE})
        if status == 401 and json.loads(body).get("error",{}).get("status")=="UNAUTHENTICATED":
            return
    raise RuntimeError("Could not verify staging browser CORS and application sign-in denial: "+name)


def main():
    expected={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
              "GITHUB_WORKFLOW_REF":REPO+"/.github/workflows/staging-exact-sha-release.yml@refs/heads/main",
              "GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":PROJECT, "TRANSPORT_APPROVAL":APPROVAL}
    require(all(os.getenv(k)==v for k,v in expected.items()), "Protected staging authorization mismatch")
    code, _, body = io(SITE+"/staging-environment.json")
    marker=json.loads(body)
    require(code==200 and marker.get("projectId")==PROJECT and marker.get("syntheticDataOnly") is True, "Staging marker mismatch")
    prior=json.loads(Path(os.environ["INSTALL_RECEIPT"]).read_text())
    require(prior.get("project")==PROJECT and prior.get("pinnedSource")=="d38a917752f38b6f52989a5527a6d091c1bc9ea2" and
            prior.get("phase")=="private-functions-installed" and set(prior.get("created",{}))==set(NAMES), "Invalid private install receipt")
    services={}
    for name in NAMES:
        f=api(CF,ROOT+"functions/"+name)
        row=prior["created"][name]
        cfg=f.get("serviceConfig",{})
        require(row.get("state")=="ACTIVE" and f.get("state")=="ACTIVE" and cfg.get("service")==service_target(name)
                and cfg.get("revision")==row.get("revision") and f.get("labels",{}).get("sandman-release")=="testing-promotion-1012"
                and f.get("buildConfig",{}).get("entryPoint")==name, "Active function differs from install: "+name)
        o=read_service(name)
        require(not o.get("invokerIamDisabled",False), "Target was already made reachable; stop rather than overwrite: "+name)
        services[name]=o
    receipt={"project":PROJECT,"before":{n:{"revision":o.get("latestReadyRevision"),"invokerIamDisabled":False} for n,o in services.items()},"verified":[]}
    save(receipt)
    for name, obj in services.items():
        patch(name,obj,True,dry_run=True)
    print("PASS: all five staging-only permissions verified without writes.",flush=True)
    changed=[]
    try:
        for name, obj in services.items():
            require(read_service(name)["etag"]==obj["etag"], "Staging service changed: "+name)
            changed.append(name)
            patch(name,obj,True)
            cur=read_service(name)
            require(cur.get("invokerIamDisabled") is True and cur.get("latestReadyRevision")==obj.get("latestReadyRevision"), "Unexpected runtime change: "+name)
            assert_app_gate(name)
            receipt["verified"].append(name)
            save(receipt)
            print("PASS: staging browser reaches "+name+" and unsigned call is denied.",flush=True)
    except Exception:
        receipt["reverted"]=[]
        receipt["rollbackUnverified"]=[]
        for name in reversed(changed):
            try:
                now=read_service(name)
                require(now.get("latestReadyRevision")==services[name].get("latestReadyRevision"), "Unrelated revision drift")
                if now.get("invokerIamDisabled") is True:
                    patch(name,now,False)
                require(not read_service(name).get("invokerIamDisabled"), "Could not verify rollback")
                receipt["reverted"].append(name)
            except Exception as exc:
                receipt["rollbackUnverified"].append(name)
                print("STOP: rollback unverified for "+name+": "+str(exc),flush=True)
        save(receipt)
        raise
    print("PASS: exact five staging functions retain Firebase application sign-in. Signed-in acceptance remains separate.",flush=True)


if __name__=="__main__":
    main()
