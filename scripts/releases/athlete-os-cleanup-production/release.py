"""Publish the exact staged Athlete OS package only after production approval."""
import copy
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import quote, unquote, urlencode, urlsplit

import preflight as p

RECEIPT = "3c7a0c9b974f44ee3e253c2c900acbb50795ef3a56f54013ebebb1b7a855ff10"
RECEIPT_HEAD = "3a6dd85144456ca97fcc4decd9fbbf0f3bed6584"
BUNDLE = "0b493d4a865ef0481a70d2017f1c02caa070dd7f7e7c85be6e894702c6e4abeb"
WORKFLOW = ".github/workflows/athlete-os-cleanup-production-release.yml"
APPROVAL = "APPROVE_ATHLETE_OS_PRODUCTION_19_ASSETS_ONE_CALLABLE"
ACCOUNT = "github-action-1258739245@sandmandashboard.iam.gserviceaccount.com"
SID = f"projects/{p.PROJECT}/locations/us-central1"
RUN = f"https://run.googleapis.com/v2/{SID}/services/challengeblockcall"
F = p.FUNCTIONS + p.FUNCTION
PROJECT_NUMBER = "889326401061"
EXISTING_CHALLENGE_DEFAULT_ACCOUNT = f"{PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
SOURCE_UPLOAD_BUCKET = f"gcf-v2-uploads-{PROJECT_NUMBER}.us-central1.cloudfunctions.appspot.com"
JOURNAL = "athlete-os-cleanup-production-release.jsonl"


def save(stage, **fields):
    with Path(JOURNAL).open("a") as stream:
        stream.write(json.dumps({"stage": stage, **fields}, sort_keys=True) + "\n")
    print(stage, flush=True)


def guard(env, head):
    expected = {"GITHUB_REPOSITORY": p.REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_WORKFLOW_REF": f"{p.REPO}/{WORKFLOW}@refs/heads/main",
                "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
                "CONFIRM_PROJECT": p.PROJECT, "CONFIRM_HEAD": head, "GITHUB_SHA": head,
                "CONFIRM_APPROVAL": APPROVAL}
    p.require(re.fullmatch(r"[0-9a-f]{40}", head) and all(env.get(k) == v for k, v in expected.items()),
              "Wrong protected production release context or approval")


def evidence(path, bundle, plan):
    raw = path.read_bytes()
    p.require(p.sha(raw) == RECEIPT and p.sha(bundle) == BUNDLE,
              "Reviewed production receipt or staged function ZIP digest differs")
    row = json.loads(raw)
    p.require(row.get("project") == p.PROJECT and row.get("readOnly") is True
              and row.get("stagingCandidate") == p.STAGED and row.get("reviewedPreflightCommit") == RECEIPT_HEAD
              and row.get("candidate") == plan["candidate"] and len(row["candidate"]) == 19,
              "Reviewed release evidence scope differs")
    return row


def stable_function(row):
    build = {k: v for k, v in row["buildConfig"].items() if k not in {"build", "source", "sourceProvenance"}}
    service = {k: v for k, v in row["serviceConfig"].items() if k not in {"revision", "uri"}}
    return build, service, row.get("labels"), row.get("eventTrigger"), row.get("environment")


def account(raw, prefix=False):
    match = re.fullmatch(
        (rf"projects/(?:{p.PROJECT}|{PROJECT_NUMBER}|-)/serviceAccounts/" if prefix else "")
        # The signed rollback baseline pins the function configuration. Allow
        # the exact existing Compute account, not arbitrary developer accounts.
        + rf"([a-z][a-z0-9-]+@{p.PROJECT}\.iam\.gserviceaccount\.com|{re.escape(EXISTING_CHALLENGE_DEFAULT_ACCOUNT)})",
        raw or "")
    p.require(match, "Existing build or runtime identity is not an explicit production account")
    return match[1]


def runtime_settings(row, revision, identity):
    p.require(row.get("name") == f"{SID}/services/challengeblockcall/revisions/{revision}"
              and row.get("serviceAccount") == identity and row.get("containers"),
              "Could not verify expected Cloud Run revision and runtime identity")
    keys = ("scaling", "vpcAccess", "timeout", "serviceAccount", "containers", "volumes",
            "executionEnvironment", "encryptionKey", "maxInstanceRequestConcurrency",
            "serviceMesh", "encryptionKeyRevocationAction", "encryptionKeyShutdownDuration",
            "sessionAffinity", "healthCheckDisabled", "nodeSelector", "gpuZonalRedundancyDisabled")
    out = {k: copy.deepcopy(row.get(k)) for k in keys}
    for container in out["containers"]:
        p.require(container.pop("image", None), "Revision image was absent")
        info = container.get("buildInfo")
        if isinstance(info, dict) and isinstance(info.get("sourceLocation"), str) and info["sourceLocation"]:
            info["sourceLocation"] = "<output-only-build-source>"
    return out


def assert_live(get, rollback, fn):
    p.require(p.latest(get) == (rollback["release"], rollback["rollbackVersion"]) and p.function(get) == fn,
              "Live Hosting or Challenge Block changed; no automatic retry")


def archive_url(generation):
    return p.STORAGE + "b/" + p.SOURCE_BUCKET + "/o/" + quote(p.SOURCE_OBJECT, safe="") + "?" + urlencode(
        {"alt": "media", "generation": generation})


class ReleaseAPI(p.Reads):
    def write(self, url, label, *, method="POST", body=None, data=None, signed=False, mime=None):
        host = urlsplit(url)
        allowed = {"storage.googleapis.com"} if signed else {
            "cloudfunctions.googleapis.com", "firebasehosting.googleapis.com",
            "upload-firebasehosting.googleapis.com", "cloudresourcemanager.googleapis.com", "iam.googleapis.com"}
        p.require(host.scheme == "https" and host.netloc in allowed, "Unexpected API endpoint")
        headers = {} if signed else dict(self.headers)
        if mime:
            headers["Content-Type"] = mime
        with self.session.request(method, url, headers=headers, json=body, data=data,
                                  allow_redirects=False, timeout=(10, 110)) as response:
            p.require(response.status_code in (200, 201, 204), f"{label}: HTTP {response.status_code}")
            return response.json() if response.content and data is None else {}


def permits(w, endpoint, label, needed):
    found = w(endpoint + ":testIamPermissions", label, body={"permissions": sorted(needed)}).get("permissions", [])
    p.require(needed <= set(found), label + ": required permissions missing")


def operation(get, name):
    p.require(re.fullmatch(re.escape(SID) + r"/operations/[A-Za-z0-9_-]+", name), "Unexpected operation target")
    for _ in range(100):
        result = get(p.FUNCTIONS + name, "Challenge Block update status")
        if result.get("done"):
            p.require("error" not in result and result.get("response", {}).get("name") == p.FUNCTION,
                      "Challenge Block update did not complete successfully")
            return
        time.sleep(5)
    raise ValueError("Challenge Block update timed out")


def safe_overlay(inventory, paths, root):
    result, blobs = dict(inventory), {}
    for path, expected in paths.items():
        raw = (root / "public" / path.lstrip("/")).read_bytes()
        p.require(p.sha(raw) == expected, "Asset changed after verification: " + path)
        zipped = gzip.compress(raw, compresslevel=9, mtime=0)
        result[path] = p.sha(zipped)
        blobs[result[path]] = zipped
    p.require(all(result[k] == v for k, v in inventory.items() if k not in paths), "Unrelated Hosting drift")
    return result, blobs


def prepare_hosting(get, w, config, target, blobs):
    site = p.HOSTING + p.SITE
    version = w(site + "/versions", "Create inactive Hosting version", body={"config": config})["name"]
    p.require(re.fullmatch(re.escape(p.SITE) + r"/versions/[A-Za-z0-9_-]+", version), "Unexpected candidate version")
    save("hosting-candidate-created", version=version)
    items = sorted(target.items())
    uploads = set()
    endpoint = "https://upload-firebasehosting.googleapis.com/upload/" + version + "/files"
    for i in range(0, len(items), 900):
        row = w(p.HOSTING + version + ":populateFiles", "Populate candidate Hosting inventory",
                body={"files": dict(items[i:i + 900])})
        needed = set(row.get("uploadRequiredHashes", []))
        p.require(needed <= blobs.keys() and (not needed or row.get("uploadUrl") == endpoint),
                  "Hosting requested a file outside 19-asset overlay")
        uploads.update(needed)
    for digest in sorted(uploads):
        w(endpoint + "/" + digest, "Upload reviewed Hosting asset", data=blobs[digest], mime="application/octet-stream")
    final = w(p.HOSTING + version + "?updateMask=status", "Finalize inactive Hosting version",
              method="PATCH", body={"status": "FINALIZED"})
    p.require(final.get("status") == "FINALIZED" and final.get("config") == config
              and p.inventory(get, version) == target, "Inactive Hosting candidate did not match the verified overlay")
    save("hosting-candidate-verified", version=version)
    return version


def patch_payload(storage):
    p.require(isinstance(storage, dict) and set(storage) <= {"bucket", "object", "generation"}
              and storage.get("bucket") == SOURCE_UPLOAD_BUCKET
              and isinstance(storage.get("object"), str) and bool(storage["object"].strip()),
              "Source upload storage was not the verified production Functions slot")
    return {"name": p.FUNCTION, "buildConfig": {"source": {"storageSource": storage}}}


def validate_source_slot(upload):
    p.require(isinstance(upload, dict), "Invalid Functions source slot response")
    slot = upload.get("storageSource")
    payload = patch_payload(slot)
    upload_url = upload.get("uploadUrl")
    p.require(isinstance(upload_url, str), "No production source upload URL")
    signed = urlsplit(upload_url)
    p.require(signed.scheme == "https" and signed.netloc == "storage.googleapis.com"
              and not signed.fragment and bool(signed.query)
              and unquote(signed.path) == f'/{slot["bucket"]}/{slot["object"]}',
              "Signed URL and production upload slot differ")
    return upload_url, payload

def deploy(api, baseline, plan, bundle, make_cdn):
    get, write = api.get, api.write
    current = p.inspect(get, plan)
    expected = {k: v for k, v in baseline.items() if k != "reviewedPreflightCommit"}
    p.require(current == expected, "Production differs from the signed-off rollback baseline")
    old, prior = baseline["hosting"], p.function(get)
    raw = get(F, "Read Challenge Block config")
    cfg = raw["serviceConfig"]
    p.require(p.canonical({"build": raw["buildConfig"], "service": cfg}) == prior["configSha256"]
              and cfg.get("allTrafficOnLatestRevision") is True and not raw.get("eventTrigger"),
              "Function configuration or traffic differs from supported source-only update")
    runtime = account(cfg.get("serviceAccountEmail"))
    build = account(raw["buildConfig"].get("serviceAccount"), prefix=True)
    old_settings = runtime_settings(get(RUN + "/revisions/" + prior["revision"], "Read old runtime"),
                                    prior["revision"], runtime)
    permits(write, "https://cloudresourcemanager.googleapis.com/v1/projects/" + p.PROJECT, "Production readiness",
            {"cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet", "firebasehosting.sites.update"})
    for identity in sorted({build, runtime}):
        permits(write, "https://iam.googleapis.com/v1/projects/-/serviceAccounts/" + identity,
                "Check existing production identity actAs", {"iam.serviceAccounts.actAs"})
    row = get(p.HOSTING + old["rollbackVersion"], "Read rollback Hosting config")
    live = p.inventory(get, old["rollbackVersion"])
    p.require(p.canonical(live) == old["inventorySha256"] and p.canonical(row["config"]) == old["configSha256"],
              "Hosting rollback inventory or routing config drifted")
    target, blobs = safe_overlay(live, plan["candidate"], p.ROOT)
    assert_live(get, old, prior)
    save("permissions-and-rollback-verified", baseline=baseline["hosting"]["release"], priorRevision=prior["revision"])
    upload = write(p.FUNCTIONS + SID + "/functions:generateUploadUrl", "Request production Function source slot",
                   body={"environment": "GEN_2"})
    upload_url, payload = validate_source_slot(upload)
    save("production-source-slot-verified", bucket=SOURCE_UPLOAD_BUCKET)
    version = prepare_hosting(get, write, row["config"], target, blobs)
    assert_live(get, old, prior)
    write(upload_url, "Upload staged ZIP to production source slot", method="PUT",
          data=bundle, signed=True, mime="application/zip")
    assert_live(get, old, prior)
    save("requesting-source-only-callable-update", candidateHosting=version)
    op = write(F + "?updateMask=buildConfig.source", "Update only Challenge Block source",
               method="PATCH", body=payload)
    save("callable-operation-started", operation=op["name"], candidateHosting=version)
    operation(get, op["name"])
    nextfn = p.function(get)
    newraw = get(F, "Read back Challenge Block config")
    p.require(nextfn["revision"] != prior["revision"] and nextfn["generation"] != prior["generation"]
              and p.canonical({"build": newraw["buildConfig"], "service": newraw["serviceConfig"]}) == nextfn["configSha256"]
              and stable_function(raw) == stable_function(newraw), "Callable revision or protected function settings failed readback")
    actual = get(archive_url(nextfn["generation"]), "Hash canonical deployed source generation", media=True)
    p.require(actual == {"bytes": len(bundle), "sha256": BUNDLE}, "Deployed callable source digest differs from staging")
    after = runtime_settings(get(RUN + "/revisions/" + nextfn["revision"], "Read new runtime"), nextfn["revision"], runtime)
    p.require(after == old_settings, "Protected Cloud Run runtime settings changed")
    save("callable-source-and-runtime-verified", revision=nextfn["revision"], source=nextfn["source"])
    assert_live(get, old, nextfn)
    save("requesting-hosting-publish", version=version)
    newrel = write(p.HOSTING + p.SITE + "/releases?" + urlencode({"versionName": version}),
                   "Point production Hosting at the verified version", body={})["name"]
    save("hosting-published", release=newrel, version=version)
    p.require(p.latest(get) == (newrel, version) and p.function(get) == nextfn, "Live release readback differs")
    make_cdn(plan["candidate"], version)
    save("production-release-pass", release=newrel, version=version, revision=nextfn["revision"],
         hostingFiles=len(plan["candidate"]), rollbackVersion=old["rollbackVersion"], rollbackSource=prior["source"])


def cdn_checks(paths, version):
    import requests
    def check(item):
        path, expected = item
        path = path.removesuffix("index.html") if path.endswith("/index.html") else path
        with requests.get("https://sandmancombat.com" + quote(path, safe="/"), params={"athleteRelease": version.rsplit("/", 1)[-1]},
                          headers={"Cache-Control": "no-cache"}, allow_redirects=False, timeout=25) as r:
            return r.status_code == 200 and p.sha(r.content) == expected
    with ThreadPoolExecutor(max_workers=8) as pool:
        p.require(all(pool.map(check, paths.items())), "Public CDN hash verification failed; do not retry deployment")


def main():
    p.require(len(sys.argv) == 3, "Expected reviewed receipt and exact staged source ZIP")
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    guard(os.environ, head)
    plan = p.load_package()
    bundle = Path(sys.argv[2]).read_bytes()
    baseline = evidence(Path(sys.argv[1]), bundle, plan)
    import google.auth
    from google.auth.transport.requests import Request
    import requests
    creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    p.require(getattr(creds, "service_account_email", None) == ACCOUNT, "Unexpected production release identity")
    creds.refresh(Request())
    with requests.Session() as session:
        deploy(ReleaseAPI(session, creds.token), baseline, plan, bundle, cdn_checks)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        reason = str(exc) if isinstance(exc, ValueError) else type(exc).__name__
        raise SystemExit("STOP_NO_RETRY: " + reason) from None
