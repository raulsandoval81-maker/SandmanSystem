"""Capture a production Command Center release contract. No cloud writes."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import urllib.error
import urllib.parse
import urllib.request

SOURCE = "23b910d9c1a2d7ddf6c829be505725a4d16862b6"
PROJECT = "sandmandashboard"
NUMBER = "889326401061"
SITE = "sandman-main"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/command-center-v1-production-preflight.yml"
FUNCTIONS = ("getCommandCenterSnapshot", "saveCommandCenterProject", "archiveCommandCenterProject")
HOSTING = (
    "/admin/command-center/command-center.css", "/admin/command-center/command-center.js",
    "/admin/command-center/command-center.service.js", "/admin/command-center/index.html",
    "/admin/hub/dashboard.html", "/assets/js/admin-nav.js", "/assets/js/admin-owner-guard.js",
)
ENTRYPOINTS = {
    "Management": "/management/hub/index.html", "Coach": "/coaches/index.html",
    "Parent": "/parent/index.html", "Athlete": "/athletes/hub/index.html",
    "Admin": "/admin/hub/dashboard.html",
}
RULES = "https://firebaserules.googleapis.com/v1/"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
FIRESTORE = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/"
START = "    /* --------------------------------------\n       Owner Command Center (server-only)\n"
ANCHOR = "    /* --------------------------------------\n       DEFAULT CLOSED\n"
OUT = Path("command-center-production-evidence")


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def fingerprint(value):
    return digest(json.dumps(value, sort_keys=True, separators=(",", ":")).encode())


def git_source(path):
    return subprocess.check_output(["git", "show", f"{SOURCE}:{path}"])


def additive_rules(live, reviewed):
    require(reviewed.count(START) == 1 and live.count(ANCHOR) == 1, "Rules anchor mismatch")
    require(not re.search(r"\bmatch\s+/adminCommandCenter(?:Projects|History)(?:/|\s)", live),
            "Command Center rules already present or overlapping")
    offset = reviewed.index(START)
    block = reviewed[offset:reviewed.index(ANCHOR, offset)]
    require(block.count("allow read, write: if false;") == 2 and "if true" not in block,
            "Reviewed block is not server-only")
    candidate = live.replace(ANCHOR, block + ANCHOR, 1)
    require(candidate.replace(block, "", 1) == live, "Non-additive rules change")
    return candidate


def validate_source():
    reviewed = git_source("firestore.rules").decode()
    clean = reviewed.replace(reviewed[reviewed.index(START):reviewed.index(ANCHOR, reviewed.index(START))], "", 1)
    require(additive_rules(clean, reviewed) == reviewed, "Pinned Rules reconstruction failed")
    entry = git_source("functions/src/index.ts").decode()
    for name in FUNCTIONS:
        require(re.search(r"\b" + name + r"\b", entry), "Missing pinned Function export")
    return reviewed, {p: digest(git_source("public" + p)) for p in HOSTING}


def get(url, token, lookup_ids=None, *, quota_project=None):
    # Identity Toolkit's accounts:lookup uses POST for a read-only query.
    data = None if lookup_ids is None else json.dumps({"localId": lookup_ids}).encode()
    headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
    if quota_project is not None:
        headers["x-goog-user-project"] = quota_project
    request = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(classify_read_error(url, exc.code)) from None



def classify_read_error(url, status):
    """Fail closed with a bounded, credential-safe API classification."""
    parsed = urllib.parse.urlsplit(url)
    staff_path = f"/v1/projects/{PROJECT}/databases/(default)/documents/staff"
    if parsed.netloc == "firestore.googleapis.com" and parsed.path == staff_path and status == 403:
        return ("FIRESTORE_STAFF_READ_FORBIDDEN: production staff documents:list returned HTTP 403; "
                "check effective datastore.entities.list and datastore.entities.get for the existing "
                "approved identity. This is not a grant request. STOP_NO_RETRY.")
    return f"Read-only API rejected {parsed.netloc} (HTTP {status})"


def pages(url, key, token, size, params=None):
    seen = set()
    cursor = ""
    while True:
        query = {"pageSize": size, **(params or {})}
        if cursor:
            query["pageToken"] = cursor
        page = get(url + "?" + urllib.parse.urlencode(query, doseq=True), token)
        yield from page.get(key, [])
        cursor = page.get("nextPageToken", "")
        if not cursor:
            return
        require(cursor not in seen, "Duplicate cloud inventory page")
        seen.add(cursor)


def founder_count(token, *, operator_quota_project=False):
    founders = []
    for row in pages(FIRESTORE + "staff", "documents", token, 100, {
        "mask.fieldPaths": ["role", "status", "commandCenterOwner"],
    }):
        fields = row.get("fields", {})
        role = re.sub(r"[\s-]+", "_", fields.get("role", {}).get("stringValue", "").strip().lower())
        status = fields.get("status", {}).get("stringValue", "").strip().lower()
        if role in {"admin", "system_admin"} and status == "active" and fields.get("commandCenterOwner", {}).get("booleanValue") is True:
            founders.append(row["name"].rsplit("/", 1)[-1])
    require(0 < len(founders) <= 100, "No bounded active production founder staff set")
    quota = {"quota_project": PROJECT} if operator_quota_project else {}
    result = get(f"https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:lookup", token, founders, **quota)
    return sum(user.get("localId") in founders and not user.get("disabled", False)
               for user in result.get("users", []))


def run():
    expected = {
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
        "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": PROJECT,
    }
    require(all(os.environ.get(k) == v for k, v in expected.items()), "Protected workflow identity mismatch")
    reviewed, overlay = validate_source()
    OUT.mkdir(exist_ok=False)
    evidence = {"status": "STOP_NO_RETRY", "project": PROJECT, "site": SITE, "sourceSha": SOURCE,
                "stagingRun": 46222133579, "hostingOverlayRawSha256": overlay, "deploymentAuthorized": False,
                "rollbackScope": {"rules": "Restore the captured production release pointer",
                                  "hosting": "Restore the captured finalized Hosting version",
                                  "functions": "Reconcile only the three V1 targets against the captured inventory under separate rollback approval"}}

    def save():
        (OUT / "receipt.json").write_text(json.dumps(evidence, indent=2, sort_keys=True) + "\n")

    save()
    try:
        token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
        project = get(f"https://firebase.googleapis.com/v1beta1/projects/{PROJECT}", token)
        require(project["projectId"] == PROJECT and str(project["projectNumber"]) == NUMBER, "Wrong production project")
        rows = list(pages(f"https://cloudfunctions.googleapis.com/v2/projects/{PROJECT}/locations/-/functions",
                         "functions", token, 100))
        inventory = {row["name"]: fingerprint(row) for row in rows}
        require(inventory and len(inventory) == len(rows), "Incomplete Function baseline")
        require(not any(name.rsplit("/", 1)[-1] in FUNCTIONS for name in inventory), "Existing Command Center Function requires reconciliation")
        evidence["functions"] = {"count": len(inventory), "fingerprints": inventory, "createOnly": list(FUNCTIONS)}
        release = get(f"{RULES}projects/{PROJECT}/releases/cloud.firestore", token)
        ruleset = release["rulesetName"]
        require(re.fullmatch(rf"projects/{PROJECT}/rulesets/[A-Za-z0-9-]+", ruleset), "Wrong production Rules project")
        files = get(RULES + ruleset, token)["source"]["files"]
        require(len(files) == 1 and files[0]["name"] == "firestore.rules", "Unexpected active Rules source shape")
        live = files[0]["content"]
        candidate = additive_rules(live, reviewed)
        (OUT / "rollback.firestore.rules").write_bytes(live.encode())
        (OUT / "candidate.firestore.rules").write_bytes(candidate.encode())
        evidence["firestore"] = {"rollbackRuleset": ruleset, "baselineSha256": digest(live.encode()),
                                 "candidateSha256": digest(candidate.encode())}
        latest = get(f"{HOST}sites/{SITE}/releases?pageSize=1", token)["releases"][0]
        version = latest["version"]["name"]
        require(re.fullmatch(rf"sites/{SITE}/versions/[A-Za-z0-9_-]+", version)
                and re.fullmatch(rf"sites/{SITE}/releases/[0-9]+", latest["name"]), "Wrong Hosting release")
        config = get(HOST + version, token)
        require(config["status"] == "FINALIZED" and isinstance(config["config"], dict), "Hosting baseline is not finalized")
        manifest = {}
        for row in pages(HOST + version + "/files", "files", token, 1000):
            path, value = row["path"], row["hash"]
            require(path.startswith("/") and path not in manifest and re.fullmatch(r"[0-9a-f]{64}", value)
                    and row["status"] == "ACTIVE", "Invalid Hosting baseline entry")
            manifest[path] = value
        required = {p for p in ENTRYPOINTS.values() if p not in HOSTING} | set(HOSTING[4:6])
        require(required <= manifest.keys(), "An OS entry point or existing Admin overlay asset is absent")
        evidence["hosting"] = {"rollbackRelease": latest["name"], "rollbackVersion": version,
                               "fileCount": len(manifest), "manifestSha256": fingerprint(manifest),
                               "configSha256": fingerprint(config["config"]),
                               "rollbackOverlayHashes": {p: manifest.get(p) for p in HOSTING},
                               "osEntrypointsPresent": ENTRYPOINTS}
        evidence["founderStaffCount"] = founder_count(token)
        require(evidence["founderStaffCount"] > 0, "No existing active production founder staff record")
        evidence["status"] = "PASS_READ_ONLY_BASELINE_PENDING_AUTH_AND_RELEASE_REVIEW"
    except Exception as exc:
        evidence["blocker"] = str(exc)
        raise
    finally:
        save()


if __name__ == "__main__":
    if os.environ.get("COMMAND_CENTER_SOURCE_ONLY") == "1":
        _, files = validate_source()
        print(json.dumps({"sourceSha": SOURCE, "hostingAssets": len(files), "functions": FUNCTIONS}))
    else:
        run()
