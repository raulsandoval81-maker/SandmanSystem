"""Update only the source of the existing, pinned production Leaderboard callable."""
import io
import json
import os
import re
import subprocess
import sys
import time
import zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode
from urllib.request import Request, build_opener

import leaderboard_1092_create as original
import leaderboard_1092_readiness as read

REPO = "raulsandoval81-maker/SandmanSystem"
APPROVAL = "APPROVE_1258_PRODUCTION_LEADERBOARD_UPDATE"
SCORER = "lib/services/athleteLeaderboard.js"
SCORER_SHA = "c2a25a89206d9840e58df721744a0ad5054c078e57dbdbdbb17b99548998270d"
PIN = {
    "bucket": "gcf-v2-sources-889326401061-us-central1",
    "object": "getAthleteLeaderboard/function-source.zip",
    "generation": "1796682828260348",
}
PIN_REVISION = "getathleteleaderboard-00001-wik"
PIN_UPDATE = "2026-12-07T22:34:50.652994881Z"
URL = original.CF + original.FN
EVIDENCE = Path("leaderboard-1258-evidence")
require = read.require
sha = original.sha

def guard(env):
    expected = {
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": REPO + "/.github/workflows/leaderboard-production-update-1258.yml@refs/heads/main",
        "CONFIRM_PROJECT": original.P, "LB_APPROVAL": APPROVAL,
    }
    head = env.get("GITHUB_SHA", "")
    require(all(env.get(k) == v for k, v in expected.items())
            and re.fullmatch(r"[a-f0-9]{40}", head)
            and env.get("CONFIRM_HEAD") == head, "Exact protected update approval required")

def check_scorer(data):
    require(sha(data) == SCORER_SHA, "Compiled scorer does not match reviewed #1258 bytes")

def unpack(data, expected):
    require(len(data) <= 10_000_000, "Unexpected archive size")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = z.namelist()
        require(len(names) == len(expected) and set(names) == set(expected)
                and sum(x.file_size for x in z.infolist()) <= 10_000_000, "Unexpected archive members")
        files = {name: z.read(name) for name in names}
    require({k: sha(v) for k, v in files.items()} == expected, "Source archive file hashes differ")
    return files

def candidate(backup, scorer):
    check_scorer(scorer)
    files = unpack(backup, original.HASHES)
    files[SCORER] = scorer
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for name, value in sorted(files.items()):
            z.writestr(name, value)
    payload = out.getvalue()
    unpack(payload, original.HASHES | {SCORER: SCORER_SHA})
    return payload

def source_of(row):
    return row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]

def source_zip(token, row, expected):
    src = source_of(row)
    url = original.request(token, original.SOURCE, {})["downloadUrl"]
    q = original.source_url(url, src, {PIN["bucket"], original.BUCKET})
    generation = str(src.get("generation", ""))
    signed = parse_qs(q.query).get("generation", [])
    require(re.fullmatch(r"[0-9]+", generation) and (not signed or signed == [generation]),
            "Source generation not pinned")
    with build_opener(read.NoRedirect()).open(url, timeout=45) as r:
        header = r.headers.get("x-goog-generation")
        require((not header or header == generation) and (header or signed), "Source generation unproven")
        raw = r.read(10_000_001)
    unpack(raw, expected)
    return raw

def fingerprint(row):
    build = {k: v for k, v in row["buildConfig"].items()
             if k not in {"source", "sourceProvenance", "build", "automaticUpdatePolicy"}}
    service = {k: v for k, v in row["serviceConfig"].items() if k != "revision"}
    return (build, service, row.get("labels"), row.get("eventTrigger"), row.get("environment"),
            row.get("url"), row.get("kmsKeyName"))

def transport(token, revision):
    s = original.request(token, original.RUN + original.SERVICE)
    require(s.get("name") in original.SERVICE_NAMES and s.get("ingress") == "INGRESS_TRAFFIC_ALL"
            and s.get("invokerIamDisabled") is True, "Existing client transport differs")
    require(s.get("latestReadyRevision", "").rsplit("/", 1)[-1] == revision
            and s.get("reconciling") is not True, "Live Cloud Run revision is not settled")
    traffic = s.get("trafficStatuses", [])
    require(len(traffic) == 1 and traffic[0].get("percent") == 100
            and traffic[0].get("revision", "").rsplit("/", 1)[-1] == revision,
            "Cloud Run traffic is not entirely on the expected revision")
    return s.get("uri")

def signed_out_denied():
    req = Request(original.PUBLIC, data=b'{"data":{}}', method="POST",
                  headers={"Origin": "https://sandmancombat.com", "Content-Type": "application/json"})
    try:
        with build_opener(read.NoRedirect()).open(req, timeout=25):
            raise RuntimeError("Signed-out call unexpectedly succeeded")
    except HTTPError as e:
        require(e.code == 401 and json.load(e).get("error", {}).get("status") == "UNAUTHENTICATED",
                "Firebase signed-out denial was not verified")

def journal(stage, **data):
    EVIDENCE.mkdir(mode=0o700, exist_ok=True)
    row = json.dumps({"stage": stage, **data}, sort_keys=True)
    with (EVIDENCE / "journal.jsonl").open("a") as f:
        f.write(row + "\n")
    print(row, flush=True)

def patch_source(token, storage):
    req = Request(URL + "?" + urlencode({"updateMask": "buildConfig.source"}),
                  method="PATCH",
                  headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
                  data=json.dumps({"name": original.FN, "buildConfig": {"source": {"storageSource": storage}}}).encode())
    with build_opener(read.NoRedirect()).open(req, timeout=45) as r:
        return json.load(r)["name"]

def update(token, scorer):
    read.project_identity(token)
    before = original.verified_function(token)
    require(source_of(before) == PIN and before.get("updateTime") == PIN_UPDATE
            and before["serviceConfig"]["revision"] == PIN_REVISION, "Live function differs from reviewed baseline")
    uri = transport(token, PIN_REVISION)
    signed_out_denied()
    needed = {"cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet",
              "cloudfunctions.functions.sourceCodeGet", "cloudfunctions.operations.get"}
    grant = read.request(token, read.CRM + f"projects/{original.P}:testIamPermissions", sorted(needed))
    require(needed.issubset(grant.get("permissions", [])), "Existing production identity lacks a required permission")
    backup = source_zip(token, before, original.HASHES)
    payload = candidate(backup, scorer)
    journal("rollback-captured", source=PIN, revision=PIN_REVISION,
            backupSha256=sha(backup), candidateSha256=sha(payload))
    (EVIDENCE / "rollback-source.zip").write_bytes(backup)
    (EVIDENCE / "candidate-source.zip").write_bytes(payload)
    storage = original.upload(token, payload)
    require(original.verified_function(token) == before and transport(token, PIN_REVISION) == uri,
            "Live function changed before the update")
    journal("update-attempt", function=original.FN, mask="buildConfig.source")
    op = patch_source(token, storage)
    require(re.fullmatch(re.escape(original.PARENT) + r"/operations/[A-Za-z0-9_-]+", op), "Unexpected update operation")
    journal("update-submitted", operation=op)
    for _ in range(120):
        result = original.request(token, original.CF + op)
        if result.get("done"):
            require(not result.get("error") and result.get("response", {}).get("name") == original.FN,
                    "Function update did not succeed")
            break
        time.sleep(5)
    else:
        raise RuntimeError("Update did not settle; inspect the operation before retrying")
    after = original.verified_function(token)
    revision = after["serviceConfig"]["revision"]
    require(revision != PIN_REVISION and fingerprint(after) == fingerprint(before)
            and transport(token, revision) == uri, "Unexpected runtime, traffic or function configuration after update")
    source_zip(token, after, original.HASHES | {SCORER: SCORER_SHA})
    signed_out_denied()
    journal("PASS_FUNCTION_ONLY_SIGNED_OUT", function=original.FN, revision=revision,
            source=source_of(after), hostingChanged=False, signedInAcceptance=False)

def main():
    mode, path = sys.argv[1:]
    require(mode in {"verify", "update"}, "Only verify and update modes are supported")
    data = Path(path).read_bytes()
    check_scorer(data)
    if mode == "verify":
        print("PASS_OFFLINE_SCORER", sha(data))
        return
    guard(os.environ)
    token = subprocess.check_output(["gcloud", "auth", "print-access-token", "--quiet"], text=True).strip()
    require(bool(token), "Protected production identity is unavailable")
    update(token, data)

if __name__ == "__main__":
    try:
        main()
    except HTTPError as error:
        sys.exit(f"STOP_NO_RETRY: API returned HTTP {error.code}")
    except (RuntimeError, ValueError, OSError, KeyError, zipfile.BadZipFile, subprocess.SubprocessError) as error:
        sys.exit("STOP_NO_RETRY: " + (str(error) if isinstance(error, RuntimeError) else type(error).__name__))
