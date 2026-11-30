"""Apply the approved six-file Management overlay to the current staging manifest."""
import gzip
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.parse import urlencode
from urllib.request import urlopen

api = importlib.import_module("command-center-862-release")
PROJECT = "sandman-combat-staging"
SHA = "0e6ca1c98006ce20390dfbe13918d8d75b2bb2df"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
SITE = HOST + "sites/" + PROJECT
ORIGIN = "https://" + PROJECT + ".web.app"
FILES = (
    "/management/pricing/index.html",
    "/connect/admissions/calculator/index.html",
    "/connect/proposals/index.html",
    "/management/manual-edge-case-proposal/index.html",
    "/management/shared/management-engine-workspace.css",
    "/management/shared/management-engine-workspace.js",
)
EDGE = {
    "/management/manual-edge-case-proposal/index.html",
    "/management/manual-edge-case-proposal/tool.js",
    "/management/manual-edge-case-proposal/tool.css",
}
EVIDENCE = Path("management-design-hosting.jsonl")
require = api.require


def record(**row):
    with EVIDENCE.open("a", encoding="utf-8") as output:
        output.write(json.dumps(row, sort_keys=True) + "\n")


def active(token):
    release = api.request(token, SITE + "/releases?pageSize=1")["releases"][0]
    version = release["version"]["name"]
    require(re.fullmatch(rf"sites/{PROJECT}/versions/[A-Za-z0-9_-]+", version), "Unexpected version")
    require(re.fullmatch(rf"sites/{PROJECT}/releases/[A-Za-z0-9_-]+", release["name"]), "Unexpected release")
    return release["name"], version


def apply_overlay(baseline, raw):
    require(set(raw) == set(FILES), "Unexpected Hosting asset scope")
    proposed, payloads = dict(baseline), {}
    for path, content in raw.items():
        compressed = gzip.compress(content, mtime=0)
        digest = api.sha(compressed)
        proposed[path] = digest
        payloads[digest] = compressed
    return proposed, payloads


def main():
    for field, expected in {
        "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem",
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": api.WORKFLOW,
        "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_RUN_ATTEMPT": "1",
        "CONFIRM_PROJECT": PROJECT,
        "MANAGEMENT_HOSTING_APPROVAL": "APPROVE_MANAGEMENT_DESIGN_SIX_HOSTING_ASSETS",
    }.items():
        require(os.environ.get(field) == expected, "Unexpected " + field)
    head = subprocess.check_output(["git", "-C", "candidate", "rev-parse", "HEAD"], text=True).strip()
    require(head == SHA, "Unapproved Management source")
    raw = {path: Path("candidate/public" + path).read_bytes() for path in FILES}
    record(stage="source", sha=SHA, assets={path: api.sha(content) for path, content in raw.items()})
    token = api.token()
    release, baseline = active(token)
    previous = api.request(token, HOST + baseline)
    require(previous["status"] == "FINALIZED", "Unusable rollback version")
    baseline_manifest = api.manifest(token, baseline)
    require(EDGE <= set(baseline_manifest), "Missing existing Edge Case Hosting dependency")
    require({"/staging-environment.json", "/assets/js/runtime-environment.js"} <= set(baseline_manifest),
            "Missing staging isolation assets")
    before = {"release": release, "version": baseline, "files": len(baseline_manifest),
              "edge": {path: baseline_manifest[path] for path in sorted(EDGE)}}
    record(stage="inventory", **before)
    action = os.environ.get("MANAGEMENT_HOSTING_ACTION")
    if action == "management-design-readonly":
        return
    require(action == "management-design-hosting-only", "Unexpected Management release action")
    subprocess.run(["git", "merge-base", "--is-ancestor", SHA, "HEAD"], check=True)
    require((release, baseline) == (os.environ.get("EXPECTED_HOSTING_RELEASE"),
                                   os.environ.get("EXPECTED_HOSTING_VERSION")),
            "Hosting changed since controlled preview")
    proposed, payloads = apply_overlay(baseline_manifest, raw)
    require(active(token) == (release, baseline), "Hosting drift before prepare")
    record(stage="baseline", release=release, version=baseline, files=len(baseline_manifest))
    version = api.request(token, SITE + "/versions", "POST", {"config": previous["config"]})["name"]
    require(re.fullmatch(rf"sites/{PROJECT}/versions/[A-Za-z0-9_-]+", version), "Unexpected prepared version")
    record(stage="prepared", version=version)
    items = list(proposed.items())
    for offset in range(0, len(items), 900):
        chunk = dict(items[offset:offset + 900])
        result = api.request(token, HOST + version + ":populateFiles", "POST", {"files": chunk})
        requested = result.get("uploadRequiredHashes", [])
        if requested:
            upload = f"https://upload-firebasehosting.googleapis.com/upload/{version}/files"
            require(result["uploadUrl"].rstrip("/") == upload, "Unexpected Hosting upload endpoint")
            require(set(requested) <= set(payloads) & set(chunk.values()), "Non-overlay hash requested")
            for digest in requested:
                api.request(token, upload + "/" + digest, "POST", payloads[digest], True)
    require(api.manifest(token, version) == proposed, "Prepared manifest differs")
    finalized = api.request(token, HOST + version + "?update_mask=status", "PATCH", {"status": "FINALIZED"})
    require(finalized["status"] == "FINALIZED" and api.request(token, HOST + version)["config"] == previous["config"]
            and api.manifest(token, version) == proposed, "Finalized version differs")
    require(active(token) == (release, baseline), "Hosting drift before publication")
    result = api.request(token, SITE + "/releases?" + urlencode({"versionName": version}), "POST", {})
    record(stage="published", release=result["name"], version=version, rollback=baseline)
    require(active(token) == (result["name"], version), "Unexpected active release")
    for path, content in raw.items():
        with urlopen(ORIGIN + path + "?release=" + SHA, timeout=25) as response:
            require(response.url == ORIGIN + path + "?release=" + SHA and response.read() == content,
                    "Served bytes differ: " + path)
    record(stage="verified", assets=list(FILES), unchangedFiles=sum(proposed.get(path) == digest for path, digest in baseline_manifest.items() if path not in FILES))


if __name__ == "__main__":
    main()
