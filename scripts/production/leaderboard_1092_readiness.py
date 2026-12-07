"""Read-only production gate. The only permitted POST is testIamPermissions."""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler

PROJECT = "sandmandashboard"
NUMBER = "889326401061"
SITE = "sandman-main"
REGION = "us-central1"
ENDPOINT = "getAthleteLeaderboard"
RELEASE = f"sites/{SITE}/channels/live/releases/1796658314496000"
ROLLBACK = f"sites/{SITE}/versions/0dae5cb115c5facc"
CANDIDATE = "87e4d01b680881200dc096ad3cf9035ec58531da"
CRM = "https://cloudresourcemanager.googleapis.com/v1/"
CF = "https://cloudfunctions.googleapis.com/v2/"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
IAM = "https://iam.googleapis.com/v1/"
FUNCTION = f"projects/{PROJECT}/locations/{REGION}/functions/{ENDPOINT}"
PERMISSIONS = (
    "cloudfunctions.functions.create", "cloudfunctions.functions.get", "cloudfunctions.functions.sourceCodeSet",
    "cloudfunctions.operations.get", "firebasehosting.sites.get", "firebasehosting.sites.update",
    "run.services.get", "run.services.update", "serviceusage.services.use",
)
OVERLAY = {
    "/athletes/leaderboard/leaderboard.app.js": "eb50db5d8bddd91a3f9c74f03bbed51895e69c1c79c8903f281c508ecdc82b60",
    "/athletes/leaderboard/teen/index.html": "1ccb0c7451dd3ca2c5fe8b2e650c8f87f65dc563c77dea53df808ddc483651e5",
    "/athletes/leaderboard/youth/index.html": "25a99cfc2ca0c8c9626b8eef0c391a28d9771a213f11b8a256bf1f550e28c756",
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def request(token, url, permissions=None):
    require(url.startswith((CRM, CF, HOST, IAM)), "Unknown Google API")
    method = "GET"
    payload = None
    if permissions is not None:
        require(url.startswith((CRM, IAM)) and url.endswith(":testIamPermissions"), "Non-read-only API request")
        method = "POST"
        payload = json.dumps({"permissions": list(permissions)}).encode()
    headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
    with build_opener(NoRedirect()).open(Request(url, data=payload, headers=headers, method=method), timeout=25) as response:
        return json.load(response)


def digest(value):
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def project_identity(token):
    p = request(token, CRM + "projects/" + PROJECT)
    require(p.get("projectId") == PROJECT and str(p.get("projectNumber")) == NUMBER
            and p.get("lifecycleState") == "ACTIVE", "Wrong or inactive production project")
    site = request(token, HOST + f"projects/{PROJECT}/sites/{SITE}")
    require(site.get("name") in {f"projects/{n}/sites/{SITE}" for n in (PROJECT, NUMBER)},
            "Hosting site is not under the verified production project")


def verify_endpoint_absent(token):
    try:
        request(token, CF + FUNCTION)
    except HTTPError as error:
        require(error.code == 404 and json.load(error).get("error", {}).get("status") == "NOT_FOUND",
                "Function absence not verified")
        return
    raise RuntimeError("Production Leaderboard endpoint already exists; do not overwrite")


def account_resource(email):
    require(re.fullmatch(r"[a-z][a-z0-9-]{3,29}@sandmandashboard\.iam\.gserviceaccount\.com", email)
            or email == NUMBER + "-compute@developer.gserviceaccount.com",
            "Runtime and builder must be explicitly named production service accounts")
    return IAM + f"projects/{PROJECT}/serviceAccounts/" + quote(email, safe="")


def missing_permissions(token, runtime, builder):
    granted = request(token, CRM + f"projects/{PROJECT}:testIamPermissions", PERMISSIONS)
    missing = {"project": sorted(set(PERMISSIONS) - set(granted.get("permissions", [])))}
    for role, email in (("runtime", runtime), ("builder", builder)):
        url = account_resource(email)
        p = request(token, url + ":testIamPermissions", ("iam.serviceAccounts.actAs",))
        missing[role] = ([] if "iam.serviceAccounts.actAs" in p.get("permissions", [])
                         else ["iam.serviceAccounts.actAs"])
    return missing


def read_hosting(token):
    releases = HOST + f"sites/{SITE}/channels/live/releases?pageSize=1"
    rows = request(token, releases).get("releases", [])
    require(rows and (rows[0].get("name"), rows[0].get("version", {}).get("name")) == (RELEASE, ROLLBACK),
            "Production Hosting release moved; refresh baseline, do not deploy")
    meta = request(token, HOST + ROLLBACK)
    require(meta.get("name") == ROLLBACK and meta.get("status") == "FINALIZED" and isinstance(meta.get("config"), dict),
            "Production rollback version not verified")
    files, page = {}, ""
    for _ in range(100):
        url = HOST + ROLLBACK + "/files?" + urlencode({"pageSize": 1000, **({"pageToken": page} if page else {})})
        result = request(token, url)
        for file in result.get("files", []):
            path, check = file.get("path"), file.get("hash")
            require(isinstance(path, str) and path.startswith("/") and path not in files
                    and re.fullmatch(r"[0-9a-f]{64}", check or ""), "Invalid rollback inventory")
            files[path] = check
        page = result.get("nextPageToken", "")
        if not page:
            break
    require(not page and len(files) > 500 and set(OVERLAY) <= set(files),
            "Current rollback inventory or Leaderboard file paths are incomplete")
    latest = request(token, releases).get("releases", [])
    require(latest and (latest[0].get("name"), latest[0].get("version", {}).get("name")) == (RELEASE, ROLLBACK),
            "Production Hosting changed while reading rollback")
    return {"fileCount": len(files), "inventorySha256": digest(files), "configSha256": digest(meta["config"]),
            "priorHashes": {p: files[p] for p in OVERLAY}}


def guard(env):
    repo = "raulsandoval81-maker/SandmanSystem"
    expected = {
        "GITHUB_REPOSITORY": repo, "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "CONFIRM_PROJECT": PROJECT,
        "GITHUB_WORKFLOW_REF": f"{repo}/.github/workflows/leaderboard-production-readiness.yml@refs/heads/main",
    }
    require(all(env.get(k) == v for k, v in expected.items()), "Unexpected GitHub context")
    require(re.fullmatch(r"[0-9a-f]{40}", env.get("GITHUB_SHA", ""))
            and env.get("CONFIRM_HEAD") == env["GITHUB_SHA"], "Exact main SHA required")


def main():
    guard(os.environ)
    parser = argparse.ArgumentParser()
    parser.add_argument("--runtime", required=True)
    parser.add_argument("--builder", required=True)
    args = parser.parse_args()
    for email in (args.runtime, args.builder):
        account_resource(email)
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    project_identity(token)
    verify_endpoint_absent(token)
    inventory = read_hosting(token)
    missing = missing_permissions(token, args.runtime, args.builder)
    ok = not any(missing.values())
    print(json.dumps({"result": "PASS_READ_ONLY_STATIC_CHECKS" if ok else "BLOCKED_PERMISSION",
                      "candidate": CANDIDATE, "release": RELEASE, "rollback": ROLLBACK,
                      "project": PROJECT, "function": FUNCTION, "functionAbsent": True,
                      "missing": missing, "cloudWrites": False, **inventory}, sort_keys=True))
    return 0 if ok else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except HTTPError as exc:
        sys.exit(f"STOP_NO_RETRY: read-only API returned HTTP {exc.code}")
    except (RuntimeError, ValueError, OSError, subprocess.SubprocessError) as exc:
        sys.exit("STOP_NO_RETRY: " + (str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__))
