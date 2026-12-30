"""One private Gen2 create. No invocation, patch, deletion or policy mutation."""
import importlib.util
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from build import FILES, HERE, NAME, PIN, need, sha

# Existing authenticated transport, signed URL checks and read-only inventory helpers.
spec = importlib.util.spec_from_file_location("transport", HERE.parent / "safety-combined-production/release.py")
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)
api.NAMES = (NAME,)  # restrict the existing upload/readback helpers in this process
pre = api.load_preflight("emergency-safety-1506", "reader")
# Only test the permissions needed here. This never grants permissions.
pre.PERMISSIONS = (pre.PERMISSIONS - {"run.services.setIamPolicy","run.services.update",
                                     "firebasehosting.sites.update"}) | {"run.services.getIamPolicy"}
TARGET, SERVICE = api.function(NAME), api.service(NAME)
WORKFLOW = ".github/workflows/guardian21-release.yml"
ARCHIVE = "1dafafdbb139a25c6f6ed583d2448d58ca1d37522cc82374aa0611c32055dc3a"
APPROVAL = {"baseline": "READ_ONLY_GUARDIAN21", "create": "CREATE_PRIVATE_GUARDIAN21"}
REPO_API = "https://api.github.com/repos/" + api.REPO


def guard(env):
    mode = env["PHASE"]
    expected = dict(GITHUB_REPOSITORY=api.REPO, GITHUB_ACTOR=api.REPO.split("/")[0],
                    GITHUB_EVENT_NAME="workflow_dispatch", GITHUB_REF="refs/heads/main",
                    GITHUB_WORKFLOW_REF=api.REPO+"/"+WORKFLOW+"@refs/heads/main",
                    GITHUB_RUN_ATTEMPT="1", PROJECT="sandmandashboard", CONFIRM_HEAD=env["GITHUB_SHA"])
    need(all(env.get(k) == v for k,v in expected.items()) and re.fullmatch("[a-f0-9]{40}", env["GITHUB_SHA"])
         and mode in APPROVAL and env["CONFIRM"] == APPROVAL[mode], "Dispatch rejected")
    if mode == "create":
        need(re.fullmatch("[0-9]+", env["BASELINE_RUN"]) and re.fullmatch("[a-f0-9]{64}", env["BASELINE"]), "Missing proof")
    return mode


def verify(raw):
    manifest = json.loads((HERE/"manifest.json").read_text())
    need(manifest["source"] == PIN and manifest["sha256"] == sha(raw) == ARCHIVE, "Archive drift")
    files = api.zip_members(raw)
    need(set(files) == set(FILES) and {k:sha(v) for k,v in files.items()} == manifest["members"], "Member drift")


def github(path):
    return api.json_request(os.environ["GH_TOKEN"], REPO_API + path)


def current():
    need(github("/git/ref/heads/main")["object"]["sha"] == os.environ["GITHUB_SHA"], "Main advanced")


def proof(env):
    path = "/actions/runs/" + env["BASELINE_RUN"]
    run = github(path)
    need(run["path"] == WORKFLOW and run["event"] == "workflow_dispatch" and run["run_attempt"] == 1
         and run["head_sha"] == env["GITHUB_SHA"] and run["head_branch"] == "main"
         and run["actor"]["login"] == api.REPO.split("/")[0] and run["conclusion"] == "success",
         "Wrong baseline run")
    need(any(a["name"] == "baseline-"+env["BASELINE"] and not a["expired"]
             for a in github(path+"/artifacts")["artifacts"]), "Unverified baseline receipt")


def absent(token, url):
    try:
        api.json_request(token, url)
    except HTTPError as err:
        need(err.code == 404 and json.load(err)["error"]["status"] == "NOT_FOUND", "Absence unproven")
        return
    raise RuntimeError("Target already exists")


def snapshot(token, created=False):
    reader = pre.Reader(token)
    pre.verify_project(reader)
    inventory = {}
    for kind,base in (("v1",pre.CF1),("v2",pre.CF2)):
        for row in reader.list(base+f"projects/{api.P}/locations/-/functions", "functions"):
            name = row["name"]
            key = kind+":"+name
            need(name and key not in inventory, "Duplicate inventory")
            if name.split("/")[-1].lower() == NAME.lower():
                need(created and kind == "v2" and name == TARGET, "Target collision")
            inventory[key] = pre.configuration_digest(row, kind)
    need("v2:"+pre.WITNESS in inventory, "Incomplete inventory")
    if created:
        need(inventory.pop("v2:"+TARGET, None), "New target missing")
    else:
        for url in (pre.CF1+TARGET, pre.CF2+TARGET, pre.RUN+SERVICE):
            absent(token, url)
    witness = reader.request(pre.CF2+pre.WITNESS)
    need(witness["state"] == "ACTIVE" and witness["environment"] == "GEN_2", "Wrong witness")
    perms = pre.permissions(reader, witness)
    need(perms["runtime"] == perms["builder"] == api.ACCOUNT and not perms["missing"]["builder"]
         and not perms["missing"]["runtime"] and not perms["missing"]["project"], "Missing permissions")
    return dict(source=PIN, archive=ARCHIVE, head=os.environ["GITHUB_SHA"], count=len(inventory),
                functions=api.digest(inventory), hosting=pre.hosting(reader)[0], rules=pre.rules(reader)[0])


def config(storage):
    return dict(name=TARGET, environment="GEN_2", labels={"sandman-source-sha": PIN},
                buildConfig=dict(runtime="nodejs22", entryPoint=NAME, source={"storageSource":storage},
                                 serviceAccount=f"projects/{api.P}/serviceAccounts/{api.ACCOUNT}"),
                serviceConfig=dict(serviceAccountEmail=api.ACCOUNT, availableMemory="256Mi", availableCpu="1",
                                   timeoutSeconds=60, maxInstanceCount=1, maxInstanceRequestConcurrency=1,
                                   ingressSettings="ALLOW_ALL"))


def validate(row, service):
    b, s = row["buildConfig"], row["serviceConfig"]
    expected = config({})
    need(row["name"] == TARGET and row["environment"] == "GEN_2" and row["state"] == "ACTIVE"
         and not row.get("eventTrigger") and row["labels"]["sandman-source-sha"] == PIN
         and b["runtime"] == "nodejs22" and b["entryPoint"] == NAME
         and b["serviceAccount"] in api.names_for(expected["buildConfig"]["serviceAccount"])
         and all(str(s.get(k)) == str(v) for k,v in expected["serviceConfig"].items())
         and s["service"] in api.names_for(SERVICE) and service["name"] in api.names_for(SERVICE)
         and not service.get("invokerIamDisabled") and not service.get("reconciling")
         and service["latestReadyRevision"].split("/")[-1] == s["revision"], "Post-create drift")


def create(token, raw, before):
    verify(raw)
    current()
    storage = api.upload_source(token, NAME, raw)
    need(snapshot(token) == before, "Drift before create")
    current()
    print("Single create requested. Reconcile before any further action.", flush=True)
    url = api.CF + api.PARENT + "/functions?functionId=" + NAME
    op = api.mutate(token, "private-create", NAME, url, "POST", config(storage))["name"]
    need(re.fullmatch(re.escape(api.PARENT)+"/operations/[A-Za-z0-9_-]+", op), "Unexpected operation")
    print(op, flush=True)
    for _ in range(150):
        status = api.json_request(token, api.CF+op)
        if status.get("done"):
            need(not status.get("error") and status["response"]["name"] == TARGET, "Create failed")
            break
        time.sleep(5)
    else:
        raise RuntimeError("Reconcile operation")
    row = api.json_request(token, api.CF+TARGET)
    validate(row, api.json_request(token, api.RUN+SERVICE))
    policy = api.json_request(token, api.RUN+SERVICE+":getIamPolicy")
    need(not any(m in ("allUsers","allAuthenticatedUsers") for b in policy.get("bindings",[])
                 for m in b["members"]), "Unexpected public policy")
    generation = api.source_readback(token, NAME, row, raw)
    need(snapshot(token, True) == before, "Unrelated baseline drift")
    return dict(revision=row["serviceConfig"]["revision"], generation=generation, operation=op)


def main():
    env = os.environ
    mode = guard(env)
    raw = Path(sys.argv[1]).read_bytes()
    verify(raw)
    current()
    if mode == "create":
        proof(env)
    token = api.auth()
    before = snapshot(token)
    digest = api.digest(before)
    receipt = dict(mode=mode, baseline=before, digest=digest)
    if mode == "baseline":
        need(snapshot(token) == before, "Unstable baseline")
        current()
    else:
        need(env["BASELINE"] == digest, "Baseline drift")
        receipt["created"] = create(token,raw,before)
    Path("guardian-receipt.json").write_text(json.dumps(receipt,sort_keys=True))
    print(json.dumps(receipt,sort_keys=True))
    with open(env["GITHUB_OUTPUT"],"a") as out:
        print("digest="+digest,file=out)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        sys.exit("STOP. Reconcile before retry. " + type(exc).__name__)
