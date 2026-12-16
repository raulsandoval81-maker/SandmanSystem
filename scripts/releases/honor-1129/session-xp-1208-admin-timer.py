"""Install or roll back only the private #1208 timer using an existing staging owner session."""
import importlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.request import Request, urlopen
import zipfile

release = importlib.import_module("session-xp-1208-install")
api, ready = release.api, release.ready
P, REPO, APP = release.P, release.REPO, release.APP
TIMER, JOB, INVOKER = release.TIMER, release.JOB, release.INVOKER
OWNER = "raulsandoval81@gmail.com"
SCHEDULE = "0 */4 * * *"
TIME_ZONE = "Etc/UTC"
INTERRUPTED_RECOVERY_RUN = "49898049047"
PARENT = ready.CF + ready.PARENT
TIMER_URL = PARENT + "/functions/" + TIMER
JOB_URL = release.JOBROOT + "/" + JOB
REQUIRED = {
    "cloudfunctions.functions.get",
    "cloudscheduler.jobs.create", "cloudscheduler.jobs.get",
    "cloudscheduler.jobs.pause", "cloudscheduler.jobs.delete",
    "run.services.get", "run.services.getIamPolicy", "run.services.setIamPolicy",
}
require = api.require


def gh(path):
    return subprocess.check_output(["gh", "api", f"repos/{REPO}/{path}"])


def protected_timer_payload(run_id):
    require(re.fullmatch(r"[1-9][0-9]+", run_id), "Expected protected GitHub run ID")
    run = json.loads(gh(f"actions/runs/{run_id}"))
    require(run["workflow_id"] == 393367802 and run["head_branch"] == "main"
            and run["event"] == "workflow_dispatch" and run["run_attempt"] == 1, "Wrong release run")
    require(run_id != "49717269116", "Run #64 is source evidence only")
    pr = json.loads(gh("pulls/1208"))
    require(pr["number"] == 1208 and pr["state"] == "closed"
            and pr["merged"] is True and pr["draft"] is False
            and pr["merge_commit_sha"] == "02ec78bf697f58269cbb9b6e7de78b477313de70"
            and pr["base"]["ref"] == "main" and pr["base"]["repo"]["full_name"] == REPO
            and pr["head"]["sha"] == APP and pr["head"]["repo"]["full_name"] == REPO,
            "Candidate is not the approved #1208 merge and pinned head")
    jobs = json.loads(gh(f"actions/runs/{run_id}/jobs?per_page=100"))["jobs"]
    require(any(job["name"] == "session-xp-1208-prepare" and job["conclusion"] == "success" for job in jobs)
            and any(job["name"] == "session-xp-1208-install" and job["status"] == "waiting" for job in jobs),
            "Protected preparation must pass and final approval must still be waiting")
    artifacts = json.loads(gh(f"actions/runs/{run_id}/artifacts?per_page=100"))["artifacts"]

    def member(label, filename):
        matches = [row for row in artifacts if row["name"] == f"session-xp-1208-{label}-{run_id}" and not row["expired"]]
        require(len(matches) == 1, "Missing unique protected " + label + " artifact")
        row = matches[0]
        raw = gh(f"actions/artifacts/{row['id']}/zip")
        require(row["digest"] == "sha256:" + api.sha(raw), "Artifact digest differs: " + label)
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            require(archive.namelist().count(filename) == 1, "Missing unique artifact member")
            return archive.read(filename)

    evidence = json.loads(member("prepare", "xp1208-prepare.json"))
    release.validate_prepared(evidence)
    require(evidence["run"] == run_id and evidence["commit"] == run["head_sha"], "Preparation provenance differs")
    name = f"functions/{TIMER}.zip"
    payload = member("bundle", name)
    require(api.sha(payload) == evidence["manifest"][name], "Timer archive differs from protected preparation")
    raw = gh("actions/artifacts/16956165595/zip")
    require(api.sha(raw) == "9a284d928b2a04a4635b07b03aef8cd98ad0ec187a6e5ad172baa50b2b6786e1",
            "Protected baseline artifact digest differs")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        baseline = archive.read("session-xp-1208-preflight.json")
    require(api.sha(baseline) == evidence["baselineSha256"], "Prepared baseline bytes differ")
    return payload, evidence, json.loads(baseline)



def owner_token():
    for key in os.environ:
        require(not key.startswith("CLOUDSDK_AUTH_") and key not in {
            "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_GHA_CREDS_PATH",
        }, "Use the existing signed-in gcloud owner without credential overrides")
    for property_name in ("auth/impersonate_service_account", "auth/credential_file_override",
                          "auth/access_token_file"):
        value = subprocess.check_output(
            ["gcloud", "config", "get-value", property_name], text=True, stderr=subprocess.DEVNULL,
        ).strip()
        require(value in {"", "(unset)"}, "Existing gcloud configuration overrides the owner identity")
    active = subprocess.check_output(
        ["gcloud", "auth", "list", "--filter=status:ACTIVE", "--format=value(account)"], text=True,
    ).strip()
    require(active == OWNER, "Existing staging owner session is unavailable")
    token = subprocess.check_output(
        ["gcloud", "auth", "print-access-token", "--account", OWNER, "--project", P], text=True,
    ).strip()
    require(bool(token), "Existing staging owner token unavailable")
    return token


def scheduler_request(token, method, url, body=None):
    require((method, url) in {("GET", JOB_URL), ("DELETE", JOB_URL),
                              ("POST", release.JOBROOT), ("POST", JOB_URL + ":pause")},
            "Unexpected private Scheduler operation")
    data = json.dumps(body).encode() if body is not None else None
    request = Request(url, data=data, method=method, headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json",
    })
    with urlopen(request, timeout=30) as response:
        return json.loads(response.read() or "{}")


def verify_job(token, timer):
    row = scheduler_request(token, "GET", JOB_URL)
    uri = timer["serviceConfig"]["uri"]
    # Scheduler may serialize the root path as "/" while Functions omits it.
    require(row["name"] == ready.PARENT + "/jobs/" + JOB
            and row["state"] == "PAUSED" and row["schedule"] == SCHEDULE and row["timeZone"] == TIME_ZONE
            and row["httpTarget"]["uri"] in (uri, uri + "/")
            and row["httpTarget"]["httpMethod"] == "POST"
            and row["httpTarget"]["oidcToken"] == {
                "serviceAccountEmail": INVOKER, "audience": timer["serviceConfig"]["uri"],
            }, "Private scheduler configuration differs")
    return row


def verify_live_baseline(token, evidence, baseline):
    release.validate_prepared(evidence)
    release.verify_idle(token)
    for name in release.OLD:
        row = api.request(token, PARENT + "/functions/" + name)
        require(api.sha(json.dumps(row, sort_keys=True).encode()) == baseline["functions"][name]["configSha256"],
                "Staging HTTP function drift: " + name)
    require(release.preflight.check.current_hosting(token) == baseline["hosting"]
            and release.install.rules_ptr(token) == evidence["rules"], "Staging Hosting or Rules drift")


def verify_run64(payload):
    raw = gh("actions/artifacts/16963055100/zip")
    require(api.sha(raw) == "e71d9f3da428a6da6d657414df953b4f8c8866d705a01eb225007389011f2208",
            "Run #64 bundle digest differs")
    name = f"functions/{TIMER}.zip"
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        require(archive.namelist().count(name) == 1, "Missing unique run #64 timer package")
        require(release.install.archive_files(archive.read(name)) == release.install.archive_files(payload),
                "Fresh timer package differs from run #64")


def reconcile_existing(token, payload, evidence, baseline, *, require_no_job=True):
    verify_live_baseline(token, evidence, baseline)
    timer = release.read_recovery_timer(token)
    require(timer == evidence["timer"], "Timer drift since preparation")
    release.verify_timer_archive((token,), payload)
    policy = release.timer_policy(token, [])
    require(policy.get("etag"), "Missing timer IAM etag")
    if require_no_job:
        require(release.optional(token, JOB_URL) is None, "Unexpected existing Scheduler job")
    for name in release.OLD:
        archive = release.install.capture_archive((token,), name, baseline["functions"][name]["source"])
        require(api.sha(archive) == evidence["archiveHashes"][name], "Rollback archive differs: " + name)
    return timer, policy


def verify_owner_ready(token, payload):
    ready.require_permissions(token, ready.PROJECT_IAM, REQUIRED)
    ready.require_permissions(token, f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{INVOKER}:testIamPermissions",
                              {"iam.serviceAccounts.actAs"})
    verify_run64(payload)


def install_timer(token, payload, evidence, baseline, journal):
    verify_owner_ready(token, payload)
    timer, policy = reconcile_existing(token, payload, evidence, baseline)
    with journal.open("x") as handle:
        handle.write(json.dumps({"stage": "STOP_RECONCILE_IF_INTERRUPTED", "project": P,
                                 "candidate": APP, "run": evidence["run"], "timer": timer}) + "\n")
    release.validate_prepared(evidence)
    release.verify_idle(token)
    require(release.read_recovery_timer(token) == timer and release.timer_policy(token, []) == policy
            and release.optional(token, JOB_URL) is None, "Recovery state changed before Scheduler creation")
    uri = timer["serviceConfig"]["uri"]
    scheduler_request(token, "POST", release.JOBROOT, {
        "name": ready.PARENT + "/jobs/" + JOB, "schedule": SCHEDULE, "timeZone": TIME_ZONE,
        "httpTarget": {"uri": uri, "httpMethod": "POST",
                       "oidcToken": {"serviceAccountEmail": INVOKER, "audience": uri}},
    })
    scheduler_request(token, "POST", JOB_URL + ":pause", {})
    finish_timer(token, timer, policy, verify_job(token, timer), evidence, journal)


def validate_interrupted_journal(raw, timer):
    rows = [json.loads(line) for line in raw.splitlines()]
    require(rows == [{"stage": "STOP_RECONCILE_IF_INTERRUPTED", "project": P,
                      "candidate": APP, "run": INTERRUPTED_RECOVERY_RUN, "timer": timer}],
            "Journal does not match the single interrupted staging run")


def resume_existing_timer(token, payload, evidence, baseline, interrupted, journal):
    require(interrupted.resolve() != journal.resolve(), "Use a new journal for resumption")
    verify_owner_ready(token, payload)
    timer, policy = reconcile_existing(token, payload, evidence, baseline, require_no_job=False)
    raw = interrupted.read_bytes()
    validate_interrupted_journal(raw, timer)
    job = verify_job(token, timer)
    with journal.open("x") as handle:
        handle.write(json.dumps({"stage": "STOP_RECONCILE_IF_INTERRUPTED", "project": P,
                                 "candidate": APP, "run": evidence["run"], "timer": timer,
                                 "resumedFrom": INTERRUPTED_RECOVERY_RUN,
                                 "sourceJournalSha256": api.sha(raw), "observedJob": job}, sort_keys=True) + "\n")
    finish_timer(token, timer, policy, job, evidence, journal)


def finish_timer(token, timer, policy, job, evidence, journal):
    release.validate_prepared(evidence)
    release.verify_idle(token)
    require(verify_job(token, timer) == job and release.read_recovery_timer(token) == timer
            and release.timer_policy(token, []) == policy,
            "Timer, Scheduler, or IAM drift before invoker grant")
    policy["bindings"] = policy.get("bindings", []) + [release.TIMER_BINDING]
    api.request(token, release.TIMER_RUN_URL + ":setIamPolicy", "POST", {"policy": policy})
    require(verify_job(token, timer) == job, "Private Scheduler job changed during invoker setup")
    require(release.verify_private_timer(token) == timer, "Timer changed during invoker setup")
    with journal.open("a") as handle:
        handle.write(json.dumps({"stage": "PRIVATE_TIMER_VERIFIED_PAUSED", "project": P,
                                 "candidate": APP, "run": evidence["run"], "timer": timer, "job": job}, sort_keys=True) + "\n")
    print("PRIVATE_TIMER_VERIFIED_PAUSED", flush=True)


def rollback_timer(token, journal):
    rows = [json.loads(line) for line in journal.read_text().splitlines()]
    require(len(rows) == 2 and rows[0].get("stage") == "STOP_RECONCILE_IF_INTERRUPTED"
            and rows[0].get("run") and rows[0]["run"] == rows[-1].get("run")
            and rows[0].get("timer") == rows[-1].get("timer")
            and rows[-1]["stage"] == "PRIVATE_TIMER_VERIFIED_PAUSED"
            and rows[-1]["project"] == P and rows[-1]["candidate"] == APP,
            "Rollback requires an unambiguous verified timer install")
    release.verify_idle(token)
    timer = release.verify_private_timer(token)
    require(timer == rows[-1]["timer"] and verify_job(token, timer) == rows[-1]["job"],
            "Private timer or job drift; reconcile before rollback")
    policy = release.timer_policy(token, [release.TIMER_BINDING])
    require(policy.get("etag"), "Missing rollback IAM etag")
    with journal.open("a") as handle:
        handle.write(json.dumps({"stage": "STOP_RECONCILE_ROLLBACK_IF_INTERRUPTED"}) + "\n")
    policy["bindings"].remove(release.TIMER_BINDING)
    api.request(token, release.TIMER_RUN_URL + ":setIamPolicy", "POST", {"policy": policy})
    release.timer_policy(token, [])
    require(verify_job(token, timer) == rows[-1]["job"], "Scheduler drift before rollback deletion")
    scheduler_request(token, "DELETE", JOB_URL)
    require(release.optional(token, JOB_URL) is None, "Scheduler deletion is uncertain")
    with journal.open("a") as handle:
        handle.write(json.dumps({"stage": "PRIVATE_TIMER_ROLLED_BACK"}) + "\n")


if __name__ == "__main__":
    require(len(sys.argv) in {5, 6} and sys.argv[2] == P,
            "Usage: recover|rollback sandman-combat-staging RUN_ID JOURNAL; "
            "resume-existing sandman-combat-staging RUN_ID INTERRUPTED_JOURNAL NEW_JOURNAL")
    operation, _, run_id, path, *rest = sys.argv[1:]
    journal = Path(path)
    if operation == "resume-existing":
        require(len(rest) == 1, "Resume requires the original and a new journal")
        payload, evidence, baseline = protected_timer_payload(run_id)
        resume_existing_timer(owner_token(), payload, evidence, baseline, journal, Path(rest[0]))
    elif operation == "recover":
        require(not rest, "Unexpected recovery argument")
        payload, evidence, baseline = protected_timer_payload(run_id)
        install_timer(owner_token(), payload, evidence, baseline, journal)
    elif operation == "rollback":
        require(run_id == "-" and not rest, "Use '-' for the unused rollback run argument")
        rollback_timer(owner_token(), journal)
    else:
        raise SystemExit("Unsupported timer operation")
