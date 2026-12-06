"""Resume run #586 with Hosting only. All Function and Cloud Run calls are GETs."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode

import release as r

p, h, require = r.p, r.h, r.require
ACTION = "athlete-os-cleanup-hosting-resume"
APPROVAL = "APPROVE_ATHLETE_OS_STAGING_HOSTING_ONLY_19_ASSETS"
PREVIOUS = "challengeblockcall-00001-sel"
REVISION = "challengeblockcall-00003-cek"
SERVICE = f"projects/{p.PROJECT}/locations/us-central1/services/challengeblockcall"
RUNTIME = f"sandman-billing-runtime@{p.PROJECT}.iam.gserviceaccount.com"
BUILD = f"projects/{p.PROJECT}/serviceAccounts/sandman-practice-build@{p.PROJECT}.iam.gserviceaccount.com"
SOURCE = {"bucket": "gcf-v2-sources-991554514268-us-central1",
          "object": "challengeBlockCall/function-source.zip", "generation": "1796566992739237"}
VERIFIED_PACKAGE = "0b493d4a865ef0481a70d2017f1c02caa070dd7f7e7c85be6e894702c6e4abeb"
RUN_SETTINGS = ("scaling", "vpcAccess", "timeout", "serviceAccount", "containers", "volumes",
                "executionEnvironment", "encryptionKey", "maxInstanceRequestConcurrency",
                "serviceMesh", "encryptionKeyRevocationAction", "encryptionKeyShutdownDuration",
                "sessionAffinity", "healthCheckDisabled", "nodeSelector", "gpuZonalRedundancyDisabled")

def guard(env, head):
    expected = {"GITHUB_REPOSITORY": p.REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_WORKFLOW_REF": p.WORKFLOW, "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": p.PROJECT, "AVATAR_MODE": "deploy",
                "ATHLETE_OS_ACTION": ACTION, "ATHLETE_OS_RELEASE_ID": "athlete-os-cleanup-1039",
                "ATHLETE_OS_RELEASE_APPROVAL": APPROVAL}
    require(all(env.get(k) == v for k, v in expected.items()), "Wrong protected Hosting-only context")
    require(re.fullmatch(r"[a-f0-9]{40}", head or "") and env.get("GITHUB_SHA") == head
            and env.get("ATHLETE_OS_SOURCE") == head, "Reviewed workflow SHA differs")

def normalize_revision(row, revision, *, compare_runtime_only=False):
    require(row.get("name") == f"{SERVICE}/revisions/{revision}"
            and row.get("serviceAccount") == RUNTIME, "Unexpected Cloud Run revision or runtime")
    containers = row.get("containers")
    require(isinstance(containers, list) and containers and
            all(isinstance(x, dict) and x.get("image") for x in containers), "Cloud Run containers not verified")
    settings = {key: row.get(key) for key in RUN_SETTINGS}
    settings["containers"] = [{key: val for key, val in x.items() if key != "image"} for x in containers]
    if compare_runtime_only:
        for container in settings["containers"]:
            info = container.get("buildInfo")
            if isinstance(info, dict) and isinstance(info.get("sourceLocation"), str) and info["sourceLocation"]:
                # #588 confirmed only this output-only field changed. The active
                # source generation is checked independently, against the verified ZIP.
                # Preserve the field's presence and type, and compare all its neighbors.
                container["buildInfo"] = dict(info, sourceLocation="<output-only-build-source>")
    return settings

def verify_function(token, state, old):
    require(old.get("revision") == PREVIOUS and state.get("revision") == REVISION
            and state.get("source") == SOURCE, "Run #586 revision or verified archive drifted")
    raw = json.loads(h.read(p.FUNCTIONS + p.CALLABLE, token=token))
    build, service = raw["buildConfig"], raw["serviceConfig"]
    require(raw.get("state") == "ACTIVE" and raw.get("environment") == "GEN_2" and not raw.get("eventTrigger")
            and build.get("entryPoint") == "challengeBlockCall" and build.get("serviceAccount") == BUILD
            and service.get("service") == SERVICE and service.get("revision") == REVISION
            and service.get("serviceAccountEmail") == RUNTIME and service.get("allTrafficOnLatestRevision") is True,
            "Function identity, configuration, or traffic changed")
    require(p.canonical_digest({"build": build, "service": service}) == state["observedConfigSha256"],
            "Function changed during runtime verification")
    run_base = "https://run.googleapis.com/v2/" + SERVICE + "/revisions/"
    def fetch_revision(revision):
        try:
            return normalize_revision(json.loads(h.read(run_base + revision, token=token)),
                                      revision, compare_runtime_only=True)
        except HTTPError as exc:
            raise ValueError(f"Cloud Run revision {revision} could not be read (HTTP {exc.code})") from None
    before, after = fetch_revision(PREVIOUS), fetch_revision(REVISION)
    require(before == after, "Runtime settings differ: " + ", ".join(k for k in RUN_SETTINGS if before[k] != after[k]))

def publish(token, root, plan, previous):
    current = p.inspect(token, plan, r.SHA)
    require(current["hosting"] == previous["hosting"], "Staging Hosting differs from verified rollback baseline")
    verify_function(token, current["callable"], previous["callable"])
    need = {"firebasehosting.sites.update"}
    permissions = r.cloud.permission_probe(token, f"https://cloudresourcemanager.googleapis.com/v1/projects/{p.PROJECT}:testIamPermissions", need)
    require(need <= permissions, "Staging Hosting update permission is missing")
    fn = current["callable"]
    old = previous["hosting"]
    old_release, old_version = old["release"], old["rollbackVersion"]
    def baseline_still_live():
        require(h.active(token) == (old_release, old_version) and p.function_state(token) == fn,
                "Hosting or Challenge Block changed since preflight")
    baseline = h.api(token, "GET", old_version)
    inventory = h.files(token, old_version)
    require(p.canonical_digest(inventory) == old["inventorySha256"] and
            p.canonical_digest(baseline["config"]) == old["configSha256"], "Unverified Hosting rollback files or configuration")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in plan["candidate"]}
    target, blobs = h.overlay(inventory, assets)
    baseline_still_live()
    r.save(stage="hosting-only-preflight-pass", sourceGeneration=SOURCE["generation"],
           verifiedPackageSha256=VERIFIED_PACKAGE, callableRevision=REVISION, priorHosting=old_release)
    version = h.res(h.api(token, "POST", f"sites/{p.PROJECT}/versions", {"config": baseline["config"]})["name"], "versions")
    r.save(stage="hosting-candidate-created", version=version)
    entries = sorted(target.items())
    upload_url = "https://upload-firebasehosting.googleapis.com/upload/" + version + "/files"
    uploads = set()
    for i in range(0, len(entries), 900):
        row = h.api(token, "POST", version + ":populateFiles", {"files": dict(entries[i:i+900])})
        needed = set(row.get("uploadRequiredHashes", []))
        require(needed <= blobs.keys() and (not needed or row.get("uploadUrl") == upload_url), "Unexpected Hosting upload request")
        uploads.update(needed)
    for digest in sorted(uploads):
        h.read(upload_url + "/" + digest, "POST", blobs[digest], token, "application/octet-stream")
    final = h.api(token, "PATCH", version + "?updateMask=status", {"status": "FINALIZED"})
    require(final.get("status") == "FINALIZED" and final.get("config") == baseline["config"] and h.files(token, version) == target,
            "Candidate Hosting could not be verified")
    baseline_still_live()
    r.save(stage="requesting-hosting-publish", version=version)
    release = h.res(h.api(token, "POST", f"sites/{p.PROJECT}/releases?" + urlencode({"versionName": version}), {})["name"], "releases")
    r.save(stage="hosting-released", release=release, version=version)
    require(h.active(token) == (release, version) and p.function_state(token) == fn, "Hosting release or unchanged Function could not be verified")
    require(not h.verify_public(plan["candidate"], version), "Staging asset readback mismatch")
    r.save(stage="pass", release=release, version=version, callable=REVISION, hostingFiles=len(assets))
    print("STAGING ONLY: 19 Hosting files verified; existing Challenge Block revision unchanged.")

if __name__ == "__main__":
    try:
        candidate, archive = sys.argv[1:]
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
        guard(os.environ, head)
        token = os.environ.get("ATHLETE_OS_STAGING_TOKEN", "").strip()
        require(token and not any(c.isspace() for c in token), "Missing staging token")
        root = Path(candidate).resolve()
        plan = r.checked_source(root)
        publish(token, root, plan, r.receipt(archive, plan))
    except (HTTPError, URLError, OSError, RuntimeError, ValueError, KeyError) as exc:
        print("STOP_NO_RETRY:", f"HTTP {exc.code}" if isinstance(exc, HTTPError)
              else "Network error" if isinstance(exc, URLError) else str(exc), file=sys.stderr)
        raise SystemExit(1) from None
