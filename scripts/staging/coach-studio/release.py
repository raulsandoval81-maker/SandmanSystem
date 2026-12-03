"""Prepare the pinned private source or handle the single create-only staging Function."""
import hashlib
import importlib
import json
import os
import subprocess
import sys
from pathlib import Path
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent))
api = importlib.import_module("command-center-862-release")
CONTRACT = json.loads((ROOT / "contract.json").read_text())
NAME = "coachCurriculumStudio"
PROJECT = "sandman-combat-staging"
REGION = "us-central1"
PARENT = f"projects/{PROJECT}/locations/{REGION}"
TARGET = PARENT + "/functions/" + NAME
CF = "https://cloudfunctions.googleapis.com/v2/"
RUN = PARENT + "/services/" + NAME.lower()
RUNTIME = "sandman-wrestling-runtime@" + PROJECT + ".iam.gserviceaccount.com"
APP = "e3cb540ca32ffd281afca3a4bec005f23331aa5f"
APPROVAL = "APPROVE_STUDIO_ONLY_E3CB540C_STAGING"
require = api.require


def package(candidate, output):
    require(subprocess.check_output(["git", "-C", candidate, "rev-parse", "HEAD"], text=True).strip() == APP, "Unexpected source")
    fn = candidate / "functions"
    pkg = json.loads((fn / "package.json").read_text())
    pkg["main"] = "index.js"
    del pkg["scripts"]
    for path, digest in CONTRACT["files"].items():
        if path.startswith("hosting-overlay/"):
            data = (candidate / "public" / path.removeprefix("hosting-overlay/")).read_bytes()
        elif path == "functions/index.js":
            data = b'require("firebase-admin/app").initializeApp();\nexports.coachCurriculumStudio = require("./lib/modules/coachCurriculumStudio").coachCurriculumStudio;\n'
        elif path == "functions/package.json":
            data = (json.dumps(pkg, indent=2) + "\n").encode()
        else:
            data = (candidate / path).read_bytes()
        require(hashlib.sha256(data).hexdigest() == digest, "Unreviewed bytes: " + path)
        if path.startswith("functions/"):
            dest = output / path.removeprefix("functions/")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
    require({str(p.relative_to(output)) for p in output.rglob("*") if p.is_file()} ==
            {p[10:] for p in CONTRACT["files"] if p.startswith("functions/")}, "Unexpected Function package file")


def guard(create):
    expected = {"GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_REPOSITORY": api.REPO, "GITHUB_WORKFLOW_REF": api.WORKFLOW,
                "CONFIRM_PROJECT": PROJECT, "GITHUB_RUN_ATTEMPT": "1"}
    require(all(os.getenv(k) == v for k, v in expected.items()), "Staging guard failed")
    require(os.getenv("STUDIO_ACTION") in ("studio-preflight", "studio-deploy"), "Invalid action")
    if create:
        require(os.getenv("STUDIO_ACTION") == "studio-deploy" and os.getenv("APPROVAL") == APPROVAL, "Approval missing")


def capture(token):
    before = {}
    for url in (CF + TARGET, "https://run.googleapis.com/v2/" + RUN):
        try:
            api.request(token, url)
        except HTTPError as error:
            if error.code != 404:
                raise
        else:
            raise RuntimeError("Create-only target already exists: " + url)
        before[url] = "absent"
    return before


def main():
    mode = sys.argv[1]
    if mode == "package":
        package(Path(sys.argv[2]), Path(sys.argv[3]))
        return
    require(mode in ("capture", "create"), "Unknown operation")
    guard(mode == "create")
    token = api.token()
    state = capture(token)
    prior = Path("studio-before/function.json")
    if mode == "capture":
        prior.parent.mkdir(exist_ok=True)
        prior.write_text(json.dumps(state, sort_keys=True))
        return
    require(state == json.loads(prior.read_text()), "Function state changed")
    src = Path(sys.argv[2])
    expected = {k[10:]: v for k,v in CONTRACT["files"].items() if k.startswith("functions/")}
    require({str(p.relative_to(src)): api.sha(p.read_bytes()) for p in src.rglob("*") if p.is_file()} == expected, "Package drift")
    archive = api.zip_source(src)
    upload = api.request(token, CF + PARENT + "/functions:generateUploadUrl", "POST", {"environment":"GEN_2"})
    storage = api.upload_gen2_source(upload, archive)
    op = api.request(token, CF + PARENT + "/functions?functionId=" + NAME, "POST", {
        "name":TARGET, "environment":"GEN_2",
        "buildConfig":{"runtime":"nodejs22", "entryPoint":NAME, "source":{"storageSource":storage},
                       "serviceAccount":f"projects/{PROJECT}/serviceAccounts/{api.BUILDER}"},
        "serviceConfig":{"serviceAccountEmail":RUNTIME, "availableMemory":"256Mi", "maxInstanceCount":2}})
    api.wait_operation(token, op["name"], TARGET)
    result = api.request(token, CF + TARGET)
    require(result["state"] == "ACTIVE" and result["serviceConfig"]["service"] == RUN, "Unexpected backing service")
    Path("studio-function-receipt.json").write_text(json.dumps({"operation":op["name"], "revision":result["serviceConfig"]["revision"]}))


if __name__ == "__main__":
    main()
