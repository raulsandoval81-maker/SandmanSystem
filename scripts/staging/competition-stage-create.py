"""Protected staging create-only phase. Never updates Save, Hosting, IAM roles or events."""
import hashlib
from http.client import HTTPException
import importlib
import io
import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlparse
from urllib.request import Request, build_opener
import zipfile

p = importlib.import_module("competition-schedule-readonly")
PROJECT, NUMBER, PARENT = p.PROJECT, p.NUMBER, p.PARENT
READER = "listMyCompetitionEvents"
TARGETS = (READER, p.PUBLISH)
ACTION = "competition-schedule-stage-create"
RELEASE = "competition-schedule-2b2562cf"
APPROVAL = "APPROVE_COMPETITION_SCHEDULE_CREATE_TWO_STAGING_ONLY"
RESUME_APPROVAL = "APPROVE_COMPETITION_SCHEDULE_RESUME_730_STAGING_ONLY"
READER_RUN = "50423994726"
READER_REVISION = "listmycompetitionevents-00001-yoj"
READER_SHA256 = "0dc5f9ecd588306f081790423567ddf3365b45f0e770380c7dce521732a05613"
TRANSPORT = "APPROVE_EXISTING_COMPETITION_CALLABLE_TRANSPORT_STAGING_ONLY"
RUN = "https://run.googleapis.com/v2/"
FUNCTIONS = p.FUNCTIONS
RECEIPT = Path("competition-stage-create-receipt.json")

def guard(env):
    expected = {
        "GITHUB_REPOSITORY": p.REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": p.REPO + "/.github/workflows/staging-exact-sha-release.yml@refs/heads/main",
        "CONFIRM_PROJECT": PROJECT, "RELEASE_ID": RELEASE, "ACTION": ACTION,
        "CANDIDATE": p.CANDIDATE, "TRANSPORT_APPROVAL": TRANSPORT,
    }
    p.require(env.get("CREATE_APPROVAL") in (APPROVAL, RESUME_APPROVAL), "Create-only guard mismatch: CREATE_APPROVAL")
    for key, value in expected.items():
        p.require(env.get(key) == value, "Create-only guard mismatch: " + key)
    p.require(re.fullmatch("[1-9][0-9]*", env.get("GITHUB_RUN_ID", "")), "Missing protected run ID")

def run_service(name):
    p.require(name in TARGETS, "Unapproved target")
    return f"{PARENT}/services/{name.lower()}"

def resource(name):
    p.require(name in TARGETS, "Unapproved target")
    return f"{PARENT}/functions/{name}"

def fingerprint(value):
    return p.sha_json(value)

def verify_absent(token, targets):
    names = {name.lower() for name in targets}
    p.require(set(targets) <= set(TARGETS) and names, "Unexpected absence scope")
    for api in ("v1", "v2"):
        url = f"https://cloudfunctions.googleapis.com/{api}/projects/{PROJECT}/locations/-/functions"
        for row in p.inventory("Functions " + api, url, token, "functions"):
            name = row.get("name", "")
            p.require(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/locations/[a-z0-9-]+/functions/[^/]+", name),
                      "Incomplete Functions inventory")
            p.require(name.rsplit("/", 1)[-1].lower() not in names, "Create target already exists")
    for row in p.inventory("Cloud Run services", RUN + PARENT + "/services", token, "services"):
        name = row.get("name", "")
        p.require(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/locations/us-central1/services/[a-z0-9-]+", name),
                  "Incomplete Run service inventory")
        p.require(name.rsplit("/", 1)[-1] not in names, "Conflicting Run service exists")

def staging_accounts(save):
    config = save.get("buildConfig", {})
    runtime = save.get("serviceConfig", {}).get("serviceAccountEmail", "")
    builder = config.get("serviceAccount", "")
    email = rf"(?:[a-z0-9-]+@{PROJECT}\.iam\.gserviceaccount\.com|{NUMBER}-compute@developer\.gserviceaccount\.com|{PROJECT}@appspot\.gserviceaccount\.com)"
    p.require(config.get("runtime") == "nodejs22" and re.fullmatch(email, runtime), "Active Save runtime not a supported staging account")
    p.require(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/serviceAccounts/{email}", builder),
              "Active Save build identity is not explicitly recorded; stop for review")
    return runtime, builder

def require_permissions(token, runtime, builder):
    names = ["cloudfunctions.functions.create", "cloudfunctions.functions.delete",
             "cloudfunctions.functions.sourceCodeSet", "run.services.update", "run.services.setIamPolicy"]
    url = f"https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}:testIamPermissions"
    result = p.read_json("Staging create and rollback permissions", url, token, {"permissions": names})
    p.require(set(names) <= set(result.get("permissions", [])), "Missing staging create, rollback or transport permissions")
    for account in {runtime, builder.rsplit("/", 1)[-1]}:
        url = f"https://iam.googleapis.com/v1/projects/{PROJECT}/serviceAccounts/{quote(account, safe='')}:testIamPermissions"
        result = p.read_json("Existing account use permission", url, token, {"permissions": ["iam.serviceAccounts.actAs"]})
        p.require("iam.serviceAccounts.actAs" in result.get("permissions", []), "Missing existing staging account use permission")

def package(source, entry):
    p.require(entry in TARGETS, "Unapproved package target")
    source = Path(source)
    compiled = source / "lib"
    manifest = json.loads((source / "package.json").read_text())
    manifest["main"] = "index.cjs"
    manifest["scripts"] = {"gcp-build": ""}
    p.require(str(manifest.get("engines", {}).get("node")) == "22", "Unexpected Node runtime")
    seen, paths = set(), [compiled / "competitions" / (entry + ".js")]
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        while paths:
            file = paths.pop().resolve()
            p.require(file.is_relative_to(compiled.resolve()) and file.is_file() and file.suffix == ".js",
                      "Unresolved reviewed callable dependency")
            if file in seen:
                continue
            seen.add(file)
            raw = file.read_text()
            archive.writestr("lib/" + file.relative_to(compiled.resolve()).as_posix(), raw)
            for match in re.finditer(r"""\brequire\(\s*(['"])(\.[^'"]+)\1\s*\)""", raw):
                path = file.parent / match.group(2)
                if path.suffix != ".js":
                    path = Path(str(path) + ".js")
                paths.append(path)
        archive.writestr("package.json", json.dumps(manifest))
        archive.write(source / "package-lock.json", "package-lock.json")
        archive.writestr("index.cjs",
            "const { getApps, initializeApp } = require('firebase-admin/app');\n"
            "if (!getApps().length) initializeApp();\n"
            f"exports.{entry} = require('./lib/competitions/{entry}.js').{entry};\n")
    data = buffer.getvalue()
    p.require(0 < len(data) <= 10_000_000, "Unexpected source archive size")
    return data

def upload(token, data):
    result = p.read_json("Generate staging-only source upload",
                         FUNCTIONS + PARENT + "/functions:generateUploadUrl", token, {"environment": "GEN_2"})
    url, source = result.get("uploadUrl", ""), result.get("storageSource", {})
    parsed = urlparse(url)
    p.require(parsed.scheme == "https" and parsed.netloc == "storage.googleapis.com"
              and source.get("bucket") == f"gcf-v2-uploads-{NUMBER}.us-central1.cloudfunctions.appspot.com"
              and re.fullmatch(r"[A-Za-z0-9_./-]+", source.get("object", "")) and ".." not in source["object"].split("/"),
              "Unexpected signed staging source destination")
    try:
        with build_opener(p.NoRedirect()).open(Request(url, data=data, method="PUT",
                        headers={"Content-Type": "application/zip"}), timeout=90) as response:
            p.require(response.status in (200, 201, 204), "Staging source upload rejected")
    except (HTTPError, URLError, OSError):
        raise p.Blocked("Staging source upload failed; do not retry") from None
    return {k: source[k] for k in ("bucket", "object", "generation") if k in source}

def wait_create(token, operation, target):
    p.require(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/locations/us-central1/operations/[^/?#]+", operation),
              "Unexpected create operation name")
    for _ in range(90):
        row = p.read_json("Read create operation", FUNCTIONS + operation, token)
        if row.get("done"):
            p.require("error" not in row and row.get("response", {}).get("name") == target,
                      "Create failed or returned another target")
            return
        time.sleep(5)
    raise p.Blocked("Create pending at timeout; inspect operation receipt, do not retry")

def snapshot(token, entry, run_id):
    row = p.read_function(token, entry)
    config = row.get("serviceConfig", {})
    config_service = config.get("service", "")
    expected_service = run_service(entry)
    p.require(row.get("name") == resource(entry) and row.get("state") == "ACTIVE"
        and row.get("environment") == "GEN_2" and row.get("labels", {}).get("sandman-create-run") == run_id
        and row.get("labels", {}).get("sandman-source-sha") == p.CANDIDATE
        and row.get("buildConfig", {}).get("entryPoint") == entry
        and config_service in (expected_service, expected_service.replace(f"projects/{PROJECT}/", f"projects/{NUMBER}/"))
        and re.fullmatch(rf"{entry.lower()}-[a-z0-9-]+", config.get("revision", "")),
        "Created resource ownership or readiness cannot be verified")
    service = p.read_json("Read created service", RUN + config_service, token)
    p.require(service.get("latestReadyRevision") == config_service + "/revisions/" + config["revision"],
              "Created revision is not ready")
    return row, service

def enable_transport(token, entry, run_id, previous_revision):
    row, service = snapshot(token, entry, run_id)
    name = row["serviceConfig"]["service"]
    p.require(service.get("name") == name and row["serviceConfig"]["revision"] == previous_revision
              and isinstance(service.get("etag"), str) and service["etag"],
              "Created service changed before transport")
    url = RUN + name + "?updateMask=invokerIamDisabled"
    payload = {"name": name, "etag": service["etag"], "invokerIamDisabled": True}
    try:
        req = Request(url, method="PATCH", data=json.dumps(payload).encode(),
                      headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        with build_opener(p.NoRedirect()).open(req, timeout=45) as response:
            operation = json.load(response)["name"]
    except (HTTPError, URLError, OSError):
        raise p.Blocked("New callable transport patch failed; do not retry") from None
    p.require(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/locations/us-central1/operations/[^/?#]+", operation),
              "Unexpected transport operation name")
    for _ in range(60):
        result = p.read_json("Read transport operation", RUN + operation, token)
        if result.get("done"):
            p.require("error" not in result, "Callable transport operation failed")
            after, service = snapshot(token, entry, run_id)
            p.require(service.get("invokerIamDisabled") is True, "Callable transport not verified")
            return after
        time.sleep(5)
    raise p.Blocked("Callable transport operation timed out")

def callable_url(entry):
    resource(entry)
    return f"https://us-central1-{PROJECT}.cloudfunctions.net/{entry}"

def reject(entry, credential, payload, expected):
    try:
        p.read_json("Check callable denial", callable_url(entry), credential, {"data": payload})
    except p.Blocked as exc:
        p.require(str(exc).endswith(f"HTTP {expected}"), "Unexpected callable denial response")
        return
    raise p.Blocked("Callable accepted an invalid or unauthorized request")

def record(state):
    temp = RECEIPT.with_suffix(".tmp")
    temp.write_text(json.dumps(state, indent=2) + "\n")
    temp.replace(RECEIPT)

def verify_source_archive(token, row, expected_sha):
    source = row.get("buildConfig", {}).get("sourceProvenance", {}).get("resolvedStorageSource") or {}
    bucket, obj = source.get("bucket", ""), source.get("object", "")
    generation = str(source.get("generation", ""))
    p.require(bucket in (f"gcf-v2-sources-{NUMBER}-us-central1",
                         f"gcf-v2-uploads-{NUMBER}.us-central1.cloudfunctions.appspot.com")
              and re.fullmatch(r"[A-Za-z0-9_./-]+", obj)
              and not {"", ".", ".."}.intersection(obj.split("/"))
              and re.fullmatch(r"[1-9][0-9]*", generation),
              "Missing or unexpected generation-pinned staging source")
    url = (f"https://storage.googleapis.com/storage/v1/b/{bucket}/o/{quote(obj, safe='')}?"
           + urlencode({"alt": "media", "generation": generation}))
    try:
        actual_sha = archive_digest(url, {"Authorization": "Bearer " + token})
    except HTTPError as error:
        if error.code != 403:
            raise p.Blocked(f"Generation-pinned staging source read: HTTP {error.code}") from None
        actual_sha = signed_source_digest(token, row)
    except (URLError, OSError, HTTPException):
        raise p.Blocked("Generation-pinned staging source read: network or I/O error") from None
    p.require(actual_sha == expected_sha, "Staging source archive hash mismatch")
    return {"bucket": bucket, "object": obj, "generation": generation}


def archive_digest(url, headers):
    digest = hashlib.sha256()
    size = 0
    with build_opener(p.NoRedirect()).open(Request(url, headers=headers), timeout=30) as response:
        p.require(response.status == 200, "Staging source archive response was not a complete download")
        for chunk in iter(lambda: response.read(65536), b""):
            size += len(chunk)
            p.require(size <= 10_000_000, "Staging source exceeds bundle size limit")
            digest.update(chunk)
    p.require(size > 0, "Staging source archive is empty")
    return digest.hexdigest()


def signed_source_digest(token, row, archive_reader=None, read_targets=TARGETS):
    entry = row.get("buildConfig", {}).get("entryPoint")
    # Additional reviewed existing sources can be read, never created or
    # modified through this helper. Keep legacy create TARGETS unchanged.
    p.require(set(read_targets) <= set(TARGETS) | {"listCompetitionEvents", p.SAVE}
              and entry in read_targets, "Unapproved signed source read target")
    name = f"{PARENT}/functions/{entry}"
    p.require(row.get("name") == name and row.get("environment") == "GEN_2" and row.get("state") == "ACTIVE",
              "Unexpected Function for signed staging source read")
    endpoint = f"https://cloudfunctions.googleapis.com/v2alpha/{name}:generateDownloadUrl"
    result = p.read_json("Generate signed staging source URL after direct HTTP 403", endpoint, token, {})
    url = result.get("downloadUrl")
    p.require(isinstance(url, str), "Missing signed staging source URL")
    try:
        parsed = urlparse(url)
    except ValueError:
        raise p.Blocked("Malformed signed staging source URL") from None
    buckets = (f"gcf-v2-sources-{NUMBER}-us-central1",
               f"gcf-v2-uploads-{NUMBER}.us-central1.cloudfunctions.appspot.com")
    storage = "storage.googleapis.com"
    path_bucket = parsed.path.split("/", 2)[1] if parsed.path.startswith("/") else ""
    p.require(parsed.scheme == "https" and bool(parsed.query) and not parsed.fragment
              and ((parsed.netloc == storage and path_bucket in buckets)
                   or parsed.netloc in {f"{bucket}.{storage}" for bucket in buckets}),
              "Unexpected signed staging source destination")
    try:
        actual_sha = (archive_reader or archive_digest)(url, {})
    except HTTPError as error:
        raise p.Blocked(f"Signed staging source read after direct HTTP 403: HTTP {error.code}") from None
    except (URLError, OSError, HTTPException, ValueError):
        raise p.Blocked("Signed staging source read after direct HTTP 403: invalid URL or network error") from None
    # Gen 2 signs the currently deployed archive. Reject a racing update as well as
    # a byte mismatch, even when the signed download succeeds.
    p.require(fingerprint(p.read_function(token, entry)) == fingerprint(row),
              "Staging Function changed during signed source verification")
    return actual_sha


def resume_reader(token, config, fixture, state):
    row, service = snapshot(token, READER, READER_RUN)
    p.require(row["serviceConfig"]["revision"] == READER_REVISION, "Run #730 reader revision changed")
    source = verify_source_archive(token, row, READER_SHA256)
    state["resumedReader"] = {"ownerRun": READER_RUN, "revision": READER_REVISION,
                              "source": source, "sourceArchiveSha256": READER_SHA256}
    record(state)
    if service.get("invokerIamDisabled") is not True:
        enable_transport(token, READER, READER_RUN, READER_REVISION)
    row, service = snapshot(token, READER, READER_RUN)
    p.require(row["serviceConfig"]["revision"] == READER_REVISION and
              service.get("invokerIamDisabled") is True and
              verify_source_archive(token, row, READER_SHA256) == source,
              "Run #730 reader changed before guardian verification")
    reject(READER, None, {}, 401)
    state["familyFixture"] = p.verify_fixtures(token, config, fixture)
    state["resumedReader"]["phase"] = "verified"
    record(state)

def release(env, source):
    guard(env)
    token = env.get("STAGING_TOKEN", "")
    p.require(bool(token), "Missing protected staging token")
    run_id = env["GITHUB_RUN_ID"]
    state = {"project": PROJECT, "candidate": p.CANDIDATE, "runId": run_id,
             "status": "STOP_NO_RETRY", "created": []}
    record(state)
    fixture = p.fixture_inputs(env)
    config = p.read_json("Staging Firebase configuration", p.ORIGIN + "/__/firebase/init.json")
    marker = p.read_json("Synthetic staging marker", p.ORIGIN + "/staging-environment.json")
    p.require(config.get("projectId") == PROJECT and config.get("authDomain") == PROJECT + ".firebaseapp.com"
              and bool(config.get("apiKey")) and marker.get("projectId") == PROJECT
              and marker.get("syntheticDataOnly") is True, "Unexpected staging Firebase configuration")
    resume = env["CREATE_APPROVAL"] == RESUME_APPROVAL
    targets = (p.PUBLISH,) if resume else TARGETS
    archives = {target: package(source, target) for target in targets}
    verify_absent(token, targets)
    save = p.read_function(token, p.SAVE)
    p.require(save.get("state") == "ACTIVE", "Staging Save baseline is not active")
    runtime, builder = staging_accounts(save)
    require_permissions(token, runtime, builder)
    state["saveBaseline"] = fingerprint(save)
    if resume:
        resume_reader(token, config, fixture, state)
    for entry in targets:
        verify_absent(token, (entry,))
        p.require(fingerprint(p.read_function(token, p.SAVE)) == state["saveBaseline"], "Save baseline changed")
        data = archives[entry]
        item = {"entry": entry, "resource": resource(entry), "sourceArchiveSha256": hashlib.sha256(data).hexdigest(),
                "phase": "source-upload"}
        state["created"].append(item)
        record(state)
        storage = upload(token, data)
        item.update(phase="create-request", uploadedSource=storage)
        record(state)
        response = p.read_json("Create exact absent scheduler callable",
                               FUNCTIONS + PARENT + "/functions?" + urlencode({"functionId": entry}), token, {
            "name": resource(entry), "environment": "GEN_2",
            "buildConfig": {"runtime": "nodejs22", "entryPoint": entry, "serviceAccount": builder,
                            "source": {"storageSource": storage}},
            "serviceConfig": {"serviceAccountEmail": runtime, "availableMemory": "256Mi", "availableCpu": "1",
                              "timeoutSeconds": 60, "maxInstanceCount": 2, "ingressSettings": "ALLOW_ALL"},
            "labels": {"sandman-create-run": run_id, "sandman-source-sha": p.CANDIDATE},
        })
        item.update(phase="create-operation", operation=response["name"])
        record(state)
        wait_create(token, response["name"], resource(entry))
        row, _ = snapshot(token, entry, run_id)
        item["verifiedSource"] = verify_source_archive(token, row, item["sourceArchiveSha256"])
        item.update(phase="transport", revision=row["serviceConfig"]["revision"])
        record(state)
        row = enable_transport(token, entry, run_id, item["revision"])
        item.update(phase="auth-check", revision=row["serviceConfig"]["revision"])
        record(state)
        reject(entry, None, {}, 401)
        if entry == READER:
            state["familyFixture"] = p.verify_fixtures(token, config, fixture)
        else:
            roles, _, password = fixture
            guardian = p.sign_in(config["apiKey"], roles["parent"], password, "parent")
            manager = p.sign_in(config["apiKey"], roles["management"], password, "management")
            invalid = {"seasonYear": 1999, "programScope": "wrestling", "locationId": p.ACADEMY,
                       "publicationStatus": "published"}
            reject(entry, guardian, invalid, 403)
            reject(entry, manager, invalid, 400)
        item["phase"] = "verified"
        record(state)
    p.require(fingerprint(p.read_function(token, p.SAVE)) == state["saveBaseline"], "Existing Save baseline changed")
    state["status"] = ("PASS_RESUME_730_PUBLISH_CREATED_STAGING_ONLY" if resume
                       else "PASS_TWO_STAGING_CREATES_ONLY")
    record(state)

if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--guard-only"]:
            guard(os.environ)
        else:
            p.require(len(sys.argv) == 2, "Pass the pinned compiled functions directory")
            release(os.environ, sys.argv[1])
    except (p.Blocked, KeyError, ValueError, OSError) as exc:
        print("STOP_NO_RETRY:", str(exc) if isinstance(exc, p.Blocked) else type(exc).__name__, file=sys.stderr)
        sys.exit(1)
