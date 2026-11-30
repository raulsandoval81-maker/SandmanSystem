"""Publish only the existing verified Sprint 4 Ruleset and approved Hosting overlay."""
import argparse
import importlib
import io
import json
from pathlib import Path
import re
import zipfile

release = importlib.import_module("sprint4-protected-release")
operator, readiness, cloud = release.operator, release.readiness, release.cloud
require = release.require
RULESET = "projects/sandmandashboard/rulesets/ec1d8209-4d35-4650-b0cb-e6f304d04216"
JOURNAL_SHA = "b1db35a57ab70c8d3031a8a501285531370f8b67e5a0e8a8a5049e867aab654a"
ORIGINAL_RUN = "46522110009"
ORIGINAL_PACKAGE_SHA = "1137b4e399cba39c68982ffa79edfab9f81b37a0b6ee5668ac9f1edc088cd53e"
WORKFLOW = ".github/workflows/sprint4-production-publication-approval.yml"


def operations(raw, targets):
    require(cloud.digest(raw) == JOURNAL_SHA, "Original release journal differs")
    rows = [json.loads(line) for line in raw.splitlines()]
    require(rows[-1] == {"stage": "prepare-firestore-ruleset"}
            and [row["approvalRun"] for row in rows if row.get("stage") == "authorized-operator-start"] == [ORIGINAL_RUN]
            and [row["count"] for row in rows if row.get("stage") == "retained-pinned-rollback-archives"] == [5],
            "Original journal is outside the approved recovery checkpoint")
    verified = [row["target"] for row in rows if row.get("stage") == "verified"]
    require(len(verified) == len(targets) and set(verified) == set(targets), "Incomplete callable verification journal")
    submitted = [row["target"] for row in rows if row.get("stage") in {"create", "update"}]
    require(submitted == verified, "Callable submission order differs")
    current = None
    result = {}
    for row in rows:
        if row.get("stage") in {"create", "update"}:
            current = row["target"]
            require(row["stage"] == targets[current]["operation"], "Unexpected callable action")
        if "operation" in row:
            require(current in targets and current not in result and row.get("target", current) == current
                    and re.fullmatch(re.escape(operator.PARENT) + r"/operations/[A-Za-z0-9_-]+", row["operation"]),
                    "Unexpected operation in original journal")
            result[current] = row["operation"]
    require(set(result) == set(targets), "Missing callable operations")
    return result


def approved_package(raw, approved):
    require(cloud.digest(raw) == ORIGINAL_PACKAGE_SHA, "Original protected package digest differs")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = archive.namelist()
        require(len(names) == 3 and set(names) == {"manifest.json", "spartan.zip", "guardian.zip"},
                "Unexpected protected package inventory")
        record = json.loads(archive.read("manifest.json"))
        require(record["scope"] == approved and record["rulesSha256"] == readiness.RULES_SHA
                and record["operatorReceiptSha256"] == release.OPERATOR_SHA, "Original protected scope differs")
        for name in ("spartan", "guardian"):
            bundle = archive.read(name + ".zip")
            require(record["bundles"][name] == {"sha256": cloud.digest(bundle), "files": release.files(bundle)},
                    "Original callable package bytes differ")
    return record["bundles"]


def verify_approval(run_id):
    require(run_id.isdecimal() and run_id != ORIGINAL_RUN, "A separate continuation approval is required")
    prefix = f"repos/{cloud.REPO}/actions/runs/{run_id}"
    run = json.loads(operator.command("gh", "api", prefix))
    head = operator.command("git", "rev-parse", "HEAD")
    require(run["path"] == WORKFLOW and run["event"] == "workflow_dispatch"
            and run["run_attempt"] == 1 and run["head_branch"] == "main"
            and run["conclusion"] == "success" and run["repository"]["full_name"] == cloud.REPO
            and run["head_sha"] == head
            and not operator.command("git", "status", "--porcelain", "--untracked-files=no"),
            "Protected publication approval does not cover this clean checkout")
    jobs = json.loads(operator.command("gh", "api", prefix + "/attempts/1/jobs"))["jobs"]
    require(len(jobs) == 1 and jobs[0]["name"] == "approve" and jobs[0]["conclusion"] == "success"
            and any(step["name"] == "Record protected approval for Rules and Hosting only"
                    and step["conclusion"] == "success" for step in jobs[0]["steps"]),
            "Protected Rules and Hosting approval did not succeed")


def reconcile(token, baseline, completed, bundles):
    original = baseline["functions"]["inventory"]
    full_targets = {operator.PARENT + "/functions/" + name for name in completed}
    created = {operator.PARENT + "/functions/" + name for name in readiness.CREATES}
    current = readiness.inventory(token)
    require(len(current) == 134 and set(current) == set(original) | created
            and all(current[name] == old for name, old in original.items() if name not in full_targets)
            and all(current[name]["state"] == "ACTIVE" for name in full_targets),
            "Completed production Function inventory differs")
    for name, operation in completed.items():
        resource = operator.PARENT + "/functions/" + name
        state = operator.api(token, operator.CF + operation)
        require(state.get("done") and "error" not in state and state.get("response", {}).get("name") == resource,
                "Original callable operation does not reconcile: " + name)
        operation_revision = state["response"]["serviceConfig"]["revision"]
        require(current[resource]["revision"] == operation_revision, "Callable revision drifted: " + name)
        bundle = "spartan" if name == "challengeBlockCall" else "guardian"
        release.released_source(token, operator.CF + resource, bundles[bundle]["files"])
    require(readiness.inventory(token) == current, "Production Function inventory changed during reconciliation")
    return current


def publish(args):
    approved, baseline = readiness.inputs(args.baseline, args.qualified_rules)
    assets = release.scoped_assets(approved)
    completed = operations(args.original_journal.read_bytes(), baseline["functions"]["targets"])
    bundles = approved_package(args.original_package.read_bytes(), approved)
    with zipfile.ZipFile(args.qualified_rules) as archive:
        rules = archive.read("candidate.firestore.rules").decode()
    operator.validate_publication_name(RULESET, "ruleset")
    verify_approval(args.approval_run)
    token = operator.operator_token()
    operator.gate.verify_rollback(token, baseline)
    stored = operator.api(token, cloud.RULES + RULESET)["source"]["files"]
    require(stored == [{"name": "firestore.rules", "content": rules}], "Prepared Ruleset bytes differ")
    expected = reconcile(token, baseline, completed, bundles)

    def preserve():
        require(readiness.inventory(token) == expected, "Function inventory changed during publication")

    with args.publication_journal.open("x") as log:
        def record(**fields):
            log.write(json.dumps(fields, sort_keys=True) + "\n")
            log.flush()

        record(stage="approved-publication-only", approvalRun=args.approval_run, originalRun=ORIGINAL_RUN,
               originalJournalSha256=JOURNAL_SHA, ruleset=RULESET, preservedFunctions=len(expected))
        operator.gate.verify_rollback(token, baseline)
        preserve()
        operator.publish(token, baseline, rules, assets, record, preserve, prepared_ruleset=RULESET)
        preserve()
        for path, expected_bytes in assets.items():
            url = "https://sandman-main.web.app" + path
            with operator.build_opener(operator.NoRedirect).open(url, timeout=25) as response:
                require(response.read() == expected_bytes, "Published Hosting asset differs: " + path)
        record(status="PASS_PRODUCTION_DEPLOYMENT_PENDING_AUTHENTICATED_ACCEPTANCE", finalFunctionCount=134)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("baseline", "qualified_rules", "original_journal", "original_package", "publication_journal"):
        parser.add_argument(field, type=Path)
    parser.add_argument("approval_run")
    publish(parser.parse_args())
