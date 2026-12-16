#!/usr/bin/env python3
"""Operator-only installation of the pinned Honor #1221 candidate in staging."""
import importlib
import json
import os
import re
from pathlib import Path
import subprocess
import sys
from urllib.error import HTTPError
from urllib.request import Request, build_opener

import preflight as plan

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
P, SITE_NAME, HOST = plan.TARGETS["staging"]
SITE = "sites/" + SITE_NAME
PHASE = "HONOR_1221_STAGE_ONLY_INSTALL_AND_TEST"
RESUME = "HONOR_1221_STAGE_ONLY_RESUME_TEST"
PRIOR_REVISION = "xphttp-00006-luv"
PRIOR_JOURNAL = Path("/tmp/honor1221-install.qP47Xw/honor-install.jsonl")
OWNER = "raulsandoval81@gmail.com"
PIN = json.loads((HERE / "staging-baseline.json").read_text())


def package_at(root):
    plan.require(root.resolve().is_relative_to(Path("/tmp")), "Use the private Cloud Shell preflight output")
    plan.require(json.loads((root / "receipt.json").read_text()) == PIN, "Receipt is not the reviewed staging preflight")
    before, after = [ (root / f"xpHttp.{kind}.zip").read_bytes() for kind in ("rollback", "candidate") ]
    proof = PIN["function"]
    plan.require(plan.sha(before) == proof["rollbackSha256"] and plan.sha(after) == proof["packageSha256"],
                 "Candidate or rollback archive hash differs")
    a, b = plan.read_zip(before), plan.read_zip(after)
    changes = sorted(k for k in a.keys() | b.keys() if a.get(k) != b.get(k))
    plan.require(changes == proof["changedFiles"], "Function scope differs")
    for path, digest in PIN["hostingPackageSha256"].items():
        plan.require(plan.sha((root / path.lstrip("/")).read_bytes()) == digest, "Honor page asset differs")
    return before, after


def owner_token():
    account = plan.cmd("gcloud", "auth", "list", "--filter=status:ACTIVE", "--format=value(account)").decode().strip()
    plan.require(account == OWNER, "Use the existing staging-owner sign-in")
    token = plan.cmd("gcloud", "auth", "print-access-token", "--account=" + OWNER).decode().strip()
    request = Request("https://www.googleapis.com/oauth2/v2/userinfo", headers={"Authorization":"Bearer "+token})
    with build_opener(plan.NoRedirect()).open(request, timeout=18) as response:
        plan.require(json.load(response)["email"] == OWNER, "Staging owner token differs")
    return token


def stage_modules():
    sys.path.insert(0, str(HERE.parent / "honor-1129"))
    install = importlib.import_module("release-staging-install")
    timer = importlib.import_module("session-xp-1208-install")
    plan.require(install.P == P and install.SITE == SITE and timer.P == P and
                 install.pre.function_url("xpHttp") == "https://cloudfunctions.googleapis.com/v2/" + PIN["function"]["target"],
                 "Unexpected staging transport")
    return install, timer


def verify_installed(plan_install, row, candidate):
    src, revision = plan.function_pointer(row, P)
    plan.require(row["serviceConfig"].get("allTrafficOnLatestRevision") is True, "Updated staging revision not receiving all traffic")
    got = plan.cmd("gcloud", "storage", "cat", src, "--project", P)
    plan.require(plan_install.archive_files(got) == plan_install.archive_files(candidate),
                 "Deployed source archive differs from reviewed package")
    return revision


def ordered_install(install_backend, check_server, publish_page, check_page):
    staged_revision = install_backend()
    check_server(staged_revision)
    release = publish_page()
    check_page()
    return staged_revision, release


def read_previous_attempt(prior, destination):
    plan.require(prior == PRIOR_JOURNAL and prior.resolve() == prior and prior.is_file(),
                 "Exact prior staging install journal required")
    plan.require(destination == prior.with_name("honor-resume.jsonl") and
                 not prior.with_name(prior.name + ".acceptance.json").exists(),
                 "Unexpected resume journal or previous test receipt exists")
    rows = [json.loads(line) for line in prior.read_text().splitlines()]
    stages = ["STOP_RECONCILE_IF_INTERRUPTED", "submitting-function-source", "function-operation",
              "HONOR_STAGING_BACKEND_BYTES_VERIFIED", "START_HONOR_SYNTHETIC_ACCEPTANCE",
              "STOP_HONOR_SYNTHETIC_ACCEPTANCE"]
    plan.require([x.get("stage") for x in rows] == stages and
                 all(x.get("project") == P and x.get("candidate") == PIN["reviewedCandidate"] for x in rows),
                 "Prior attempt is not the expected pre-fixture stop")
    first, verified, stop = rows[0], rows[3], rows[-1]
    plan.require((first.get("rollbackSource"), first.get("rollbackRevision"), first.get("rollbackHosting"), first.get("packageSha256")) ==
                 (PIN["function"]["rollbackSource"], PIN["function"]["revision"], PIN["hostingRollback"]["version"], PIN["function"]["packageSha256"]),
                 "Prior rollback evidence does not match")
    plan.require(verified.get("revision") == PRIOR_REVISION and
                 re.fullmatch(r"gs://gcf-v2-sources-991554514268-us-central1/xpHttp/function-source\.zip#[1-9][0-9]*",
                              verified.get("source", "")) and
                 (stop.get("phase"), stop.get("failurePhase")) == ("fixture-preflight", "fixture-preflight"),
                 "Unexpected prior deployed source or test phase")
    return verified


def staged_backend(before, prior, installer, install_action, candidate, log):
    if prior:
        plan.require(plan.function_pointer(before, P) == (prior["source"], prior["revision"]),
                     "Previously verified staging revision changed")
        current = before
    else:
        current = install_action()
    revision = verify_installed(installer, current, candidate)
    log("HONOR_STAGING_BACKEND_BYTES_VERIFIED", revision=revision, source=plan.function_pointer(current, P)[0])
    return revision


def run(args):
    plan.require(len(args) in (5, 6), "Unexpected installer arguments")
    project, phase, review_sha, path, journal_path = args[:5]
    resuming = phase == RESUME
    plan.require(project == P and ((phase == PHASE and len(args) == 5) or (resuming and len(args) == 6)),
                 "Exact staging install approval required")
    plan.require(not any(os.environ.get(k) for k in ("CI","GITHUB_ACTIONS","GOOGLE_APPLICATION_CREDENTIALS",
                 "CLOUDSDK_AUTH_ACCESS_TOKEN","CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT","CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE")),
                 "Use the staging-owner Cloud Shell without credential overrides")
    plan.require(plan.cmd("git","rev-parse","HEAD").decode().strip() == review_sha and
                 plan.cmd("gh","api","repos/raulsandoval81-maker/SandmanSystem/commits/main","--jq",".sha").decode().strip() == review_sha and
                 not plan.cmd("git","status","--porcelain","--untracked-files=all").strip(), "Not the clean reviewed main checkout")
    plan.require(re.fullmatch(r"[0-9a-f]{40}", review_sha), "Reviewed merge SHA required")
    root, journal = Path(path), Path(journal_path)
    plan.require(journal.parent.resolve().is_relative_to(Path("/tmp")) and not journal.exists(),
                 "Use a fresh journal under /tmp; do not retry an existing install")
    prior = read_previous_attempt(Path(args[5]), journal) if resuming else None
    active = plan.cmd("gh","run","list","-R","raulsandoval81-maker/SandmanSystem","-w","staging-xp-http-bootstrap.yml",
                      "-b","main","-L","30","--json","status","--jq",'.[] | select(.status != "completed") | .status')
    plan.require(not active.strip(), "Another staging bootstrap run is active")
    _, candidate = package_at(root)
    install, timer = stage_modules()
    api, ready = install.api, install.ready
    token = owner_token()
    permissions = {"cloudfunctions.functions.get", "firebasehosting.sites.get", "firebasehosting.sites.update",
                   "datastore.entities.get", "datastore.entities.list", "datastore.entities.create", "datastore.entities.delete",
                   "firebaseauth.users.get", "firebaseauth.users.create", "firebaseauth.users.delete", "cloudscheduler.jobs.get"}
    if not resuming:
        permissions.update({"cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet", "cloudfunctions.operations.get"})
    ready.require_permissions(token, ready.PROJECT_IAM, permissions)
    def idle():
        timer.verify_idle(token)
        job = timer.optional(token, timer.JOBROOT + "/" + timer.JOB)
        plan.require(job and job.get("state") == "PAUSED", "Private auto-XP scheduler is not paused")
    idle()
    url = install.pre.function_url("xpHttp")
    live = api.request(token, url)
    source, rev = plan.function_pointer(live, P)
    fp = PIN["function"]
    cli_live = json.loads(plan.cmd("gcloud", "functions", "describe", "xpHttp", "--gen2",
                                   "--project", P, "--region", plan.REGION, "--format=json"))
    plan.require(plan.function_pointer(cli_live, P) == (source, rev), "Staging describe results disagree")
    if resuming:
        plan.require((source, rev) == (prior["source"], prior["revision"]), "Installed staging revision drift")
        verify_installed(install, live, candidate)
    else:
        plan.require((source, rev, plan.sha(plan.canonical(cli_live))) ==
                     (fp["rollbackSource"], fp["revision"], fp["metadataSha256"]), "Function baseline drift")
    plan.require(plan.sha(plan.cmd("gcloud", "storage", "cat", fp["rollbackSource"], "--project", P)) == fp["rollbackSha256"],
                 "Live rollback generation bytes differ")
    host = PIN["hostingRollback"]
    old = install.pre.current_hosting(token)
    plan.require(old["release"] == host["release"] and old["version"] == host["version"], "Hosting baseline drift")
    hosting_meta = api.request(token, install.HOSTING + host["version"])
    files = api.manifest(token, host["version"])
    plan.require(len(files) == host["count"] and plan.sha(plan.canonical(files)) == host["inventorySha256"] and
                 plan.sha(plan.canonical(hosting_meta["config"])) == host["configSha256"],
                 "Hosting config or inventory drift")
    for path, route in plan.HOSTING.items():
        plan.require(plan.sha(plan.http_get("https://" + HOST + route)) == host["priorRawSha256"][path],
                     "Live Honor page drift")
    key_config = (ROOT / ".github/workflows/staging-xp-http-bootstrap.yml").read_text()
    keys = re.findall(r"(?m)^\s*XP1208_STAGING_WEB_KEY:\s+(AIza[A-Za-z0-9_-]{30,50})\s*$", key_config)
    plan.require(len(keys) == 1, "Staging web config missing")
    fixture_script = ROOT / "functions/scripts/honor-1221-staging-acceptance.mjs"
    plan.require(fixture_script.is_file() and (ROOT / "functions/node_modules/firebase-admin/package.json").is_file(),
                 "Missing reviewed acceptance test dependencies")
    os.umask(0o077)
    with journal.open("x") as j:
        def note(stage, **extra):
            j.write(json.dumps({"stage":stage,"project":P,"candidate":PIN["reviewedCandidate"],**extra}, sort_keys=True)+"\n")
            j.flush()
            os.fsync(j.fileno())
            print(stage, flush=True)
        note("STOP_RECONCILE_IF_INTERRUPTED", rollbackSource=fp["rollbackSource"], rollbackRevision=fp["revision"],
             rollbackHosting=host["version"], packageSha256=fp["packageSha256"], resumeWithoutReinstall=resuming)

        def backend():
            idle()
            current = api.request(token, url)
            plan.require(current == live, "Staging function changed at backend check")
            return staged_backend(current, prior, install, lambda: install.patch(token, "xpHttp", live, candidate, note),
                                  candidate, note)

        def acceptance(revision):
            idle()
            env = {**os.environ, "HONOR_STAGE_INSTALL_PHASE": phase,
                   "HONOR_STAGE_EXPECTED_REVISION": revision, "HONOR_STAGE_WEB_KEY": keys[0]}
            report = journal.with_name(journal.name + ".acceptance.json")
            note("START_HONOR_SYNTHETIC_ACCEPTANCE")
            proc = subprocess.run(["node", str(fixture_script), str(journal), str(report)], cwd=ROOT, env=env,
                                  timeout=160, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if proc.returncode:
                row = json.loads(report.read_text()) if report.is_file() else {}
                stage = row.get("phase", "fixture-preflight")
                reason = row.get("failurePhase", stage)
                note("STOP_HONOR_SYNTHETIC_ACCEPTANCE", phase=stage, failurePhase=reason)
                raise ValueError("Signed-in staging acceptance stopped; inspect its named phase and preserve both receipts")
            row = json.loads(report.read_text())
            plan.require(row["status"] == "PASS_EXISTING_FIVE_XP_NO_NEW_AWARD_AND_CLEAN" and row["revision"] == revision,
                         "Signed-in staging acceptance did not pass")
            note(row["status"])

        def publish():
            idle()
            manifest = {"hosting": {path.lstrip("/"): digest for path,digest in PIN["hostingPackageSha256"].items()}}
            # Existing helper takes paths relative to its package root.
            version = install.make_version(token, old, manifest, root, note)
            return install.publish_hosting(token, host["release"], version)

        def hosted():
            for path, route in plan.HOSTING.items():
                plan.require(plan.sha(plan.http_get("https://" + HOST + route + "?v=honor-1221")) ==
                             PIN["hostingPackageSha256"][path], "Honor Hosting readback differs")
            idle()

        revision, release = ordered_install(backend, acceptance, publish, hosted)
        note("PASS_HONOR_1221_STAGING_ONLY", revision=revision, hostingRelease=release)


if __name__ == "__main__":
    if len(sys.argv) not in (6, 7):
        sys.exit("Usage: stage-install.py PROJECT PHRASE TOOLING_MERGE_SHA PREFLIGHT_DIR NEW_JOURNAL [PRIOR_JOURNAL]")
    try:
        run(sys.argv[1:])
    except Exception as error:
        # Deployment requests can complete after a timeout. No second attempt or blind rollback.
        detail = str(error) if type(error) is ValueError else (
            f"HTTP {error.code}" if isinstance(error, HTTPError) else type(error).__name__)
        print("STOP: " + detail + "; preserve any journal and reconcile before retrying", file=sys.stderr)
        sys.exit(1)
