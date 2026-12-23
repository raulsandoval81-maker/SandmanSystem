"""Read staging competition rollback references and verify synthetic sign-ins."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
import zipfile

PROJECT = "sandman-combat-staging"
NUMBER = "991554514268"
CANDIDATE = "2b2562cfcfce2d85ca972b8bef23b6376a446806"
REPO = "raulsandoval81-maker/SandmanSystem"
APPROVAL = "VERIFY_COMPETITION_SCHEDULE_STAGING_READONLY"
ORIGIN = f"https://{PROJECT}.web.app"
SITE = f"sites/{PROJECT}"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
PARENT = f"projects/{PROJECT}/locations/us-central1"
FUNCTIONS = "https://cloudfunctions.googleapis.com/v2/"
DOCUMENTS = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/"
SAVE = "upsertCompetitionEvent"
PUBLISH = "setCompetitionPublication"
PUBLISH_RESOURCE = f"{PARENT}/functions/{PUBLISH}"
PUBLISH_SERVICE = f"{PARENT}/services/{PUBLISH.lower()}"
ACADEMY = "santa-ynez-valley"
BASELINE = {
    "/management/competition/": "0143c60a67979a39980fc24551e368dc5bf5af893092a3cfa2bab66e66e7a810",
    "/coaches/competition-schedule/": "9d2b661f6153650c0610610db358c628d80f6d3cfc5708e8990dea8d9ae4f5d8",
    "/coaches/competition-schedule/competition-schedule.js": "9d4ffb1dc9a09e0f9c03aa36313d2174616d61bb70e150904fde53bab28a49a7",
    "/coaches/competition-schedule/competition-schedule.css": "d707a0046573882bc35dd203c7e6cbead2319055b4da497303adb05db7ed71e9",
    "/assets/js/competition-events.js": "64bb7a7b59d0ae95d3e2a8aed208f69c8535992f064fca32bbbf59a08fd658eb",
}


class Blocked(RuntimeError):
    """A sanitized preflight failure."""


def require(condition, message):
    if not condition:
        raise Blocked(message)


def guard(env):
    expected = {
        "GITHUB_REPOSITORY": REPO,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": f"{REPO}/.github/workflows/staging-exact-sha-release.yml@refs/heads/main",
        "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_EVENT_NAME": "workflow_dispatch",
        "CONFIRM_PROJECT": PROJECT,
        "CANDIDATE": CANDIDATE,
        "APPROVAL": APPROVAL,
    }
    for key, value in expected.items():
        require(env.get(key) == value, "Unexpected protected input: " + key)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def request(label, url, token=None, body=None):
    headers = {"Cache-Control": "no-cache"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        headers["Content-Type"] = "application/json"
    try:
        return build_opener(NoRedirect()).open(
            Request(url, headers=headers, data=None if body is None else json.dumps(body).encode()),
            timeout=45,
        )
    except HTTPError as error:
        raise Blocked(f"{label}: HTTP {error.code}") from None
    except (URLError, OSError):
        raise Blocked(f"{label}: network error") from None


def read_json(label, url, token=None, body=None):
    with request(label, url, token, body) as response:
        return json.load(response)


def sha_json(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def active_hosting(token):
    releases = read_json("Hosting release", HOST + SITE + "/channels/live/releases?pageSize=1", token)["releases"]
    release = releases[0]
    name, version = release["name"], release["version"]["name"]
    require(re.fullmatch(SITE + r"/(?:channels/live/)?releases/\d+", name)
            and re.fullmatch(SITE + r"/versions/[A-Za-z0-9_-]+", version), "Unexpected Hosting release/version")
    return name, version


def verify_assets(version):
    hashes = {}
    for path, expected in BASELINE.items():
        with request("Served asset " + path, ORIGIN + path + "?preflight=" + version.rsplit("/", 1)[-1]) as response:
            actual = hashlib.sha256(response.read(1_000_001)).hexdigest()
        require(actual == expected, "Served asset drift: " + path)
        hashes[path] = actual
    return hashes


def verify_archive(token, source, name):
    url = ("https://storage.googleapis.com/storage/v1/b/" + quote(source["bucket"], safe="")
           + "/o/" + quote(source["object"], safe="") + "?"
           + urlencode({"alt": "media", "generation": source["generation"]}))
    digest = hashlib.sha256()
    with request("Rollback source read for " + name, url, token) as response, tempfile.TemporaryFile() as archive:
        size = 0
        for chunk in iter(lambda: response.read(1024 * 1024), b""):
            size += len(chunk)
            require(size <= 250 * 1024 * 1024, "Rollback archive exceeds inspection limit: " + name)
            digest.update(chunk)
            archive.write(chunk)
        require(zipfile.is_zipfile(archive), "Rollback source is not a readable ZIP: " + name)
        with zipfile.ZipFile(archive) as bundle:
            require(bool(bundle.namelist()), "Rollback source archive is empty: " + name)
    return digest.hexdigest()


def read_function(token, name):
    resource = f"{PARENT}/functions/{name}"
    return read_json("Function metadata for " + name, FUNCTIONS + resource, token)


def function_evidence(token, name, row, archive_verifier=None):
    resource = f"{PARENT}/functions/{name}"
    build, service = row.get("buildConfig", {}), row.get("serviceConfig", {})
    revision, service_name = service.get("revision", ""), service.get("service", "")
    require(row.get("name") == resource and row.get("environment") == "GEN_2"
            and row.get("state") == "ACTIVE" and build.get("entryPoint") == name, "Unexpected Function: " + name)
    require(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/locations/us-central1/services/[a-z0-9-]+", service_name)
            and re.fullmatch(r"[a-z0-9-]+", revision), "Missing revision or service reference: " + name)
    revision_ref = service_name + "/revisions/" + revision
    run = "https://run.googleapis.com/v2/"
    live_service = read_json("Active revision for " + name, run + service_name, token)
    live_revision = read_json("Revision configuration for " + name, run + revision_ref, token)
    traffic = live_service.get("trafficStatuses", [])
    require(live_service.get("latestReadyRevision") == revision_ref and live_revision.get("name") == revision_ref
            and any(target.get("revision") in (revision, revision_ref)
                    and target.get("percent") == 100 for target in traffic),
            "Function traffic does not match its ready revision: " + name)
    build_ref = build.get("build", "")
    require(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/locations/us-central1/builds/[A-Za-z0-9-]+", build_ref),
            "Missing build configuration reference: " + name)
    build_row = read_json("Function build reference for " + name, "https://cloudbuild.googleapis.com/v1/" + build_ref, token)
    require(build_row.get("id") == build_ref.rsplit("/", 1)[-1] and build_row.get("status") == "SUCCESS",
            "Function build is not restorable: " + name)
    source = build.get("sourceProvenance", {}).get("resolvedStorageSource", {})
    bucket, obj, generation = source.get("bucket", ""), source.get("object", ""), str(source.get("generation", ""))
    require(re.fullmatch(rf"gcf-v2-(?:sources|uploads)-{NUMBER}-us-central1(?:\.cloudfunctions\.appspot\.com)?", bucket)
            and re.fullmatch(r"[A-Za-z0-9_./-]+", obj)
            and ".." not in obj.split("/") and re.fullmatch(r"[1-9]\d*", generation), "Missing rollback source reference: " + name)
    pinned = {"bucket": bucket, "object": obj, "generation": generation}
    return {"name": resource, "revision": revision_ref, "build": build_ref, "source": pinned,
            "sourceSha256": (archive_verifier or verify_archive)(token, pinned, name),
            "functionConfigurationSha256": sha_json(row),
            "revisionConfigurationSha256": sha_json(live_revision),
            "buildConfigurationSha256": sha_json(build_row)}


def fixture_inputs(env):
    fixtures = json.loads(env.get("P0_STAGING_FIXTURES") or "{}")
    password = env.get("P0_STAGING_PASSWORD", "")
    require(len(password) >= 12, "Missing protected synthetic sign-in password")
    roles = fixtures.get("roles", {})
    for role in ("management", "parent"):
        entry = roles.get(role, {})
        require(re.fullmatch(r"staging-[A-Za-z0-9_-]{1,120}", entry.get("uid", ""))
                and re.fullmatch(r"[^@\s]+@example\.(?:com|org|net|invalid)", entry.get("email", "")),
                "Missing approved synthetic " + role + " fixture")
    require(roles["management"]["uid"] != roles["parent"]["uid"], "Synthetic fixture roles must be distinct")
    athlete = fixtures.get("ownAthlete", "")
    require(re.fullmatch(r"staging-[A-Za-z0-9_-]{1,120}", athlete, re.I), "Missing linked synthetic athlete fixture")
    return roles, athlete.upper(), password


def sign_in(key, fixture, password, role):
    url = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?" + urlencode({"key": key})
    response = read_json("Staging Firebase sign-in for " + role, url, body={
        "email": fixture["email"], "password": password, "returnSecureToken": True,
    })
    token = response.get("idToken")
    require(response.get("localId") == fixture["uid"] and isinstance(token, str),
            "Unexpected signed-in fixture identity: " + role)
    # Inspect claims on the token returned directly by staging Firebase Auth.
    try:
        _, payload, _ = token.split(".")
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    except ValueError:
        raise Blocked("Unreadable Firebase ID token claims: " + role) from None
    require(isinstance(claims, dict) and claims.get("sub") == fixture["uid"]
            and claims.get("aud") == PROJECT and claims.get("iss") == "https://securetoken.google.com/" + PROJECT,
            "Unexpected Firebase ID token identity: " + role)
    require(claims.get("synthetic") is True, "Missing Firebase Auth synthetic claim: " + role)
    return token


def firestore_value(value):
    if "arrayValue" in value:
        return [firestore_value(item) for item in value["arrayValue"].get("values", [])]
    if "mapValue" in value:
        return {key: firestore_value(item) for key, item in value["mapValue"].get("fields", {}).items()}
    if len(value) == 1:
        return next(iter(value.values()))
    return None


def document_fields(row):
    return {key: firestore_value(value) for key, value in row.get("fields", {}).items()}


def document(label, path, token):
    return document_fields(read_json(label, DOCUMENTS + path, token))


def verify_guardian_link(token, guardian_uid, athlete_id):
    filters = [
        {"fieldFilter": {"field": {"fieldPath": field}, "op": "EQUAL", "value": {"stringValue": value}}}
        for field, value in (("parentUid", guardian_uid), ("athleteUid", athlete_id))
    ]
    rows = read_json("Protected identity query of canonical guardian links",
                     DOCUMENTS.rstrip("/") + ":runQuery", token, {"structuredQuery": {
                         "from": [{"collectionId": "parentAthleteLinks"}],
                         "where": {"compositeFilter": {"op": "AND", "filters": filters}},
                     }})
    require(isinstance(rows, list) and all(isinstance(row, dict) and "skippedResults" not in row for row in rows),
            "Incomplete synthetic guardian link query")
    links = [document_fields(row["document"]) for row in rows if "document" in row]
    require(all(link.get("parentUid") == guardian_uid and link.get("athleteUid") == athlete_id for link in links),
            "Unexpected synthetic guardian link scope")
    require(not any(link.get("revokedAt") is not None for link in links), "Synthetic guardian link is revoked")
    # Match guardianLinkDecision, but require an explicit link for preflight.
    explicit = [link for link in links if not (
        link.get("status") == "inactive"
        and link.get("deactivationReason") == "missing_athlete_repair_artifact"
    )]
    require(explicit and all(link.get("status") == "active" for link in explicit),
            "Missing active synthetic guardian link")


def verify_fixtures(token, config, inputs):
    roles, athlete_id, password = inputs
    manager_uid, guardian_uid = (roles[role]["uid"] for role in ("management", "parent"))
    manager = sign_in(config["apiKey"], roles["management"], password, "management")
    staff = document("Signed-in manager staff read", "staff/" + manager_uid, manager)
    locations = set()
    for key in ("locationIds", "locations", "locationId"):
        values = staff.get(key, [])
        locations.update(value.strip() for value in (values if isinstance(values, list) else [values]) if isinstance(value, str))
    require(staff.get("role") in ("management", "manager", "location_manager") and staff.get("status") == "active"
            and ACADEMY in locations, "Synthetic manager lacks active Santa Ynez Valley scope")
    guardian = sign_in(config["apiKey"], roles["parent"], password, "parent")
    verify_guardian_link(token, guardian_uid, athlete_id)
    athlete = document("Protected identity synthetic athlete read", "athletes/" + athlete_id, token)
    require(athlete.get("synthetic") is True, "Missing linked athlete synthetic marker")
    disciplines = athlete.get("disciplines") or []
    program_ids = list(disciplines) if isinstance(disciplines, (list, dict)) else []
    if isinstance(athlete.get("disciplineIds"), list):
        program_ids.extend(athlete["disciplineIds"])
    program_ids.extend(athlete.get(key) for key in ("activeDiscipline", "primaryDiscipline", "discipline"))
    require(athlete.get("locationId") == ACADEMY and athlete.get("authUid") != guardian_uid
            and any(str(program).strip().lower() == "wrestling" for program in program_ids),
            "Linked staging athlete is not eligible for Santa Ynez Valley Wrestling")
    family = read_json("Signed-in guardian competition read",
                       f"https://us-central1-{PROJECT}.cloudfunctions.net/listMyCompetitionEvents",
                       guardian, {"data": {"athleteId": athlete_id}}).get("result", {})
    require(family.get("ok") is True and family.get("athleteId") == athlete_id
            and isinstance(family.get("events"), list), "Guardian competition read was not authorized")
    return {"managerUid": manager_uid, "guardianUid": guardian_uid, "athleteId": athlete_id,
            "academy": ACADEMY, "signedIn": True}


def inventory(label, url, token, item_key):
    page_token = ""
    seen = set()
    while True:
        params = {"pageToken": page_token} if page_token else {}
        page = read_json(label, url + ("?" + urlencode(params) if params else ""), token)
        require(not page.get("unreachable") and not page.get("unreachableLocations"),
                label + ": unreachable locations")
        # An empty list is omitted by these APIs. Reject an unrelated response shape.
        require(isinstance(page, dict) and set(page) <= {item_key, "nextPageToken", "unreachable", "unreachableLocations"}
                and isinstance(page.get(item_key, []), list), label + ": unexpected inventory response")
        yield from page.get(item_key, [])
        page_token = page.get("nextPageToken", "")
        if not page_token:
            return
        require(isinstance(page_token, str) and page_token not in seen, label + ": invalid pagination")
        seen.add(page_token)


def verify_publish_absent(token):
    for generation in ("v1", "v2"):
        url = f"https://cloudfunctions.googleapis.com/{generation}/projects/{PROJECT}/locations/-/functions"
        label = f"Cloud Functions {generation} inventory"
        for row in inventory(label, url, token, "functions"):
            name = row.get("name", "")
            require(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/locations/[a-z0-9-]+/functions/[^/]+", name),
                    label + ": unexpected Function resource")
            require(name.rsplit("/", 1)[-1].lower() != PUBLISH.lower(), "Publish Function already exists: " + name)

    for row in inventory("Cloud Run service inventory",
                         f"https://run.googleapis.com/v2/{PARENT}/services", token, "services"):
        name = row.get("name", "")
        require(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/locations/us-central1/services/[a-z0-9-]+", name),
                "Unexpected Cloud Run service resource")
        require(name.rsplit("/", 1)[-1] != PUBLISH.lower(), "Conflicting Cloud Run service already exists")


def hosting_inventory(token, version):
    files = {}
    for row in inventory("Hosting version file inventory", HOST + version + "/files", token, "files"):
        path, digest = row.get("path", ""), row.get("hash", "")
        require(path.startswith("/") and path not in files and re.fullmatch(r"[0-9a-f]{64}", digest)
                and row.get("status") == "ACTIVE", "Invalid Hosting file inventory entry")
        files[path] = digest
    paths = {path + "index.html" if path.endswith("/") else path for path in BASELINE}
    require(paths <= files.keys(), "Hosting inventory is missing a reviewed asset")
    return sha_json(files)


def future_release_plan():
    return [
        {"operation": "create", "resource": PUBLISH_RESOURCE,
         "gateAfter": ["active", "candidate-source-verified", "callable-auth-verified"],
         "rollback": "delete-only-if-resource-and-revision-match-run-receipt"},
        {"operation": "update", "resource": f"{PARENT}/functions/{SAVE}",
         "gateAfter": ["active", "candidate-source-verified", "configuration-preserved"],
         "rollback": "restore-verified-source-and-configuration"},
        {"operation": "overlay", "resource": SITE,
         "paths": sorted(path + "index.html" if path.endswith("/") else path for path in BASELINE),
         "gateAfter": ["exact-five-file-delta", "inherited-files-and-config-preserved"],
         "rollback": "restore-verified-hosting-version"},
    ]


def preflight(env):
    guard(env)
    token = env.get("STAGING_TOKEN")
    require(token, "Missing authorized staging token")
    config = read_json("Firebase project identification", ORIGIN + "/__/firebase/init.json")
    marker = read_json("Synthetic staging marker", ORIGIN + "/staging-environment.json")
    require(config.get("projectId") == PROJECT and config.get("authDomain") == PROJECT + ".firebaseapp.com"
            and bool(config.get("apiKey")) and marker.get("projectId") == PROJECT
            and marker.get("syntheticDataOnly") is True, "Firebase project or staging marker mismatch")
    inputs = fixture_inputs(env)
    release, version = active_hosting(token)
    metadata = read_json("Hosting version configuration", HOST + version, token)
    require(metadata.get("name") == version and metadata.get("status") == "FINALIZED"
            and isinstance(metadata.get("config"), dict), "Missing restorable Hosting configuration reference")
    assets = verify_assets(version)
    manifest = hosting_inventory(token, version)
    verify_publish_absent(token)
    save = read_function(token, SAVE)
    rollback = function_evidence(token, SAVE, save)
    fixtures = verify_fixtures(token, config, inputs)
    require(active_hosting(token) == (release, version), "Hosting release changed during preflight")
    require(read_function(token, SAVE) == save, "Save Function changed during preflight")
    verify_publish_absent(token)
    return {"project": PROJECT, "candidate": CANDIDATE,
            "hosting": {"release": release, "version": version, "configurationSha256": sha_json(metadata["config"]),
                        "fileManifestSha256": manifest, "servedAssetSha256": assets},
            "updateRollback": rollback,
            "createAbsence": {"resource": PUBLISH_RESOURCE, "service": PUBLISH_SERVICE,
                              "checkedCloudFunctions": ["v1-all-regions", "v2-all-regions"],
                              "checkedCloudRunRegion": "us-central1"},
            "futureReleasePlan": future_release_plan(), "fixtures": fixtures, "readOnly": True,
            "deploymentAuthorized": False}


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--guard-only"]:
            guard(os.environ)
        else:
            require(not sys.argv[1:], "Unexpected command argument")
            result = preflight(os.environ)
            Path("competition-schedule-readonly.json").write_text(json.dumps(result, indent=2) + "\n")
    except Blocked as error:
        sys.exit(f"STOP: {error}")
    except Exception:
        sys.exit("STOP: Unexpected response or unreadable evidence. Raw response withheld.")
