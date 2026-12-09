"""Qualify Firebase application authentication for stage-only incrementXp."""
import base64
import json
import os
import re
import subprocess
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

P = "sandman-combat-staging"
ORIGIN = f"https://{P}.web.app"
RUN = f"https://run.googleapis.com/v2/projects/{P}/locations/us-central1/services/incrementxp"
CALL = f"https://us-central1-{P}.cloudfunctions.net/incrementXp"
PERMISSIONS = {"run.services.get", "run.services.update", "run.services.setIamPolicy"}

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None

def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)

def call(url, data=None, token=None, headers=None):
    request = Request(url, data=None if data is None else json.dumps(data).encode(),
                      headers={"Content-Type": "application/json", **(headers or {}),
                               **({"Authorization": "Bearer " + token} if token else {})})
    try:
        with build_opener(NoRedirect()).open(request, timeout=30) as r:
            return r.status, json.load(r)
    except HTTPError as error:
        # Never log request URLs, error bodies, passwords, or tokens.
        try:
            error_status = json.load(error).get("error", {}).get("status")
        except (ValueError, AttributeError):
            error_status = None
        return error.code, {"error": {"status": error_status}}

def verify_fixture_manifest(fixtures):
    ids = [fixtures.get("ownAthlete")]
    roles = [fixtures["roles"][name] for name in ("coach", "athlete")] + [
        {"uid": "staging-outsider-coach", "email": "coach.outsider@example.invalid"},
    ]
    for uid in ids + [role.get("uid") for role in roles]:
        require(isinstance(uid, str) and re.fullmatch(r"staging-[a-z0-9-]+", uid),
                "Staging fixture ID is invalid")
    require(roles[1]["uid"] == ids[0] and len({r["uid"] for r in roles}) == 3,
            "Staging fixture scope is invalid")
    for role in roles:
        require(re.fullmatch(r"[-+.\w]+@example\.(?:com|org|net|invalid)", role.get("email", "")),
                "Staging fixture email is invalid")
    return ids, roles

def sessions(cloud_token):
    password = os.environ.get("P0_STAGING_PASSWORD", "")
    require(len(password) >= 12, "Protected synthetic fixture password unavailable")
    ids, roles = verify_fixture_manifest(json.loads(os.environ.get("P0_STAGING_FIXTURES") or "{}"))
    status, marker = call(ORIGIN + "/staging-environment.json")
    require(status == 200 and marker.get("projectId") == P and marker.get("syntheticDataOnly") is True,
            "Synthetic-only staging host not verified")
    with build_opener(NoRedirect()).open(ORIGIN + "/assets/js/runtime-environment.js", timeout=30) as r:
        runtime = r.read(16384).decode()
    match = re.search(r'runtimeFirebaseConfig\s*=\s*Object\.freeze\((\{[\s\S]*?\})\)', runtime)
    require(match and re.search(r'runtimeEnvironment\s*=\s*"staging"', runtime),
            "Staging Firebase runtime configuration unavailable")
    config = json.loads(match.group(1))
    require(config.get("projectId") == P and config.get("apiKey"),
            "Staging Firebase web configuration not verified")
    firestore = f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents"
    for path in [f"athletes/{ids[0]}", f"staff/{roles[0]['uid']}", f"staff/{roles[2]['uid']}"]:
        status, record = call(f"{firestore}/{path}", token=cloud_token)
        require(status == 200 and record.get("fields", {}).get("synthetic", {}).get("booleanValue") is True,
                "Existing staging fixture is not confirmed synthetic")
    url = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?" + urlencode({"key": config["apiKey"]})
    tokens = []
    for role in roles:
        status, auth = call(url, {"email": role["email"], "password": password, "returnSecureToken": True},
                            headers={"Referer": ORIGIN + "/"})
        require(status == 200 and auth.get("localId") == role["uid"], "Synthetic Firebase sign-in failed")
        token = auth["idToken"]
        payload = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        require(claims.get("aud") == P and claims.get("iss") == f"https://securetoken.google.com/{P}"
                and claims.get("sub") == role["uid"] and claims.get("synthetic") is True
                and claims.get("environment") == "staging", "Synthetic Firebase identity not verified")
        tokens.append(token)
    return ids, tokens

def configure(cloud_token, function_config, send, check_permissions):
    service = function_config["serviceConfig"]
    require(service.get("service") in {
        f"projects/{p}/locations/us-central1/services/incrementxp" for p in (P, "991554514268")
    }, "Unexpected backing Cloud Run service")
    check_permissions(cloud_token, RUN + ":testIamPermissions", PERMISSIONS)
    before = send(cloud_token, RUN)
    # Only the revision produced by the guarded create can become reachable.
    require(before.get("latestReadyRevision", "").rsplit("/", 1)[-1] == service["revision"]
            and before.get("invokerIamDisabled", False) is False
            and before.get("ingress") == "INGRESS_TRAFFIC_ALL", "Unexpected initial Cloud Run configuration")
    env = {**os.environ, "CLOUDSDK_AUTH_ACCESS_TOKEN": cloud_token}
    subprocess.run(["gcloud", "run", "services", "update", "incrementxp", "--project=" + P,
                    "--region=us-central1", "--no-invoker-iam-check", "--quiet"],
                   env=env, check=True, stdout=subprocess.DEVNULL)
    after = send(cloud_token, RUN)
    require(after.get("invokerIamDisabled") is True and after.get("ingress") == before["ingress"]
            and after.get("latestReadyRevision") == before["latestReadyRevision"],
            "Cloud Run change did not preserve the reviewed revision")

def verify(session):
    (assigned,), (coach, athlete, outsider) = session
    checks = {
        "signedOut": (None, assigned, 401, "UNAUTHENTICATED"),
        "nonCoach": (athlete, assigned, 403, "PERMISSION_DENIED"),
        "outOfRoster": (outsider, assigned, 403, "PERMISSION_DENIED"),
        "assignedCoach": (coach, assigned, 400, "INVALID_ARGUMENT"),
    }
    for name, (token, uid, code, app_status) in checks.items():
        # No kind or amount: the pinned normalizer rejects this before an XP write.
        status, body = call(CALL, {"data": {"uid": uid}}, token, {"Origin": ORIGIN})
        require(status == code and body.get("error", {}).get("status") == app_status,
                f"Firebase callable check failed: {name} (HTTP {status})")
    return {name: test[2] for name, test in checks.items()}
