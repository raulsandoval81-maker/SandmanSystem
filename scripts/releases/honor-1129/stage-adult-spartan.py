"""Publish only the verified adult Spartan delta to protected staging."""
import importlib
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.request import Request, build_opener

installer = importlib.import_module("release-staging-install")
pre, api, ready = installer.pre, installer.api, installer.ready
require, P = api.require, installer.P
SOURCE = "604ff4fcb6986dce3fa42ca3c334d574f86c20a7"
OLD = "2004d7abecd6de229a8b9f00300659130d41acaa"
PHASE = "STAGING_1129_ADULT_DELTA_SCHEDULE_OFF"
SOURCE_SHA = "00e259b4c28ca8c54c4e23c35782d6c9810d070b46c930b7378bebaa1b5f2ad4"
OLD_SHA = "1b67f6fbdb4b1b5c2643a0859b3e3c74dcce9e66dfe5f998265e71868e4a7baf"
FILES = {
    "public/athletes/arsenal/strength/index.html": "67ee31fea346159e6104e261c99ea24a4651bce19e34411f4cc7f0e13e7876bf",
    "public/athletes/arsenal/strength/strength.app.js": "7e1f13a96aa2bfe5d6b3a4fbafbe72cdb8527f9063e40717f80783b32accfa4f",
}
REVISIONS = {
    "spartanSessionCall": "spartansessioncall-00004-meb", "xpHttp": "xphttp-00004-cej",
    "incrementXp": "incrementxp-00001-niq",
}
OLD_RELEASE = f"sites/{P}/releases/1796836987422000"
OLD_VERSION = f"sites/{P}/versions/bacbbb5ba10f1b81"
RULESET = f"projects/{P}/rulesets/d4cef5e3-2610-4387-a231-dedc8fac0675"
NAME = "spartanSessionCall"

def guard(env):
    for name, expected in {
        "GITHUB_REPOSITORY": pre.REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": pre.REPO + "/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
        "CONFIRM_PROJECT": P, "CONFIRM_PHASE": PHASE,
    }.items():
        require(env.get(name) == expected, "Unexpected " + name)

def package(app, dest):
    require(subprocess.check_output(["git", "-C", str(app), "rev-parse", "HEAD"], text=True).strip() == SOURCE,
            "Wrong merged application commit")
    dest.mkdir()
    pre.package.source_archive(app / "functions", NAME, dest / "source.zip")
    require(api.sha((dest / "source.zip").read_bytes()) == SOURCE_SHA, "Unexpected compiled Spartan archive")
    for path, sha in FILES.items():
        data = (app / path).read_bytes()
        require(api.sha(data) == sha, "Unexpected adult Strength asset")
        target = dest / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)

def inactive(token):
    root=f"projects/{P}/databases/(default)/documents"
    names=[f"{root}/spartanDeliverySettings/{d}" for d in ("system","honor1129StageTestBackup")]
    req=Request(f"https://firestore.googleapis.com/v1/{root}:batchGet",
        data=json.dumps({"documents":names,"mask":{"fieldPaths":["enabled","honor1129TestRun"]}}).encode(),
        headers={"Authorization": "Bearer "+token, "Content-Type":"application/json"},method="POST")
    with build_opener(pre.transport.NoRedirect()).open(req, timeout=30) as response:
        rows=json.loads(response.read(30000))
    found = {r.get("missing") or r.get("found",{}).get("name"): r for r in rows}
    require(len(rows)==2 and set(found)==set(names), "Staging scheduler state could not be identified")
    require(found[names[1]].get("missing")==names[1], "Existing scheduler rollback marker")
    fields=found[names[0]].get("found",{}).get("fields",{})
    require("honor1129TestRun" not in fields and ("enabled" not in fields or fields["enabled"]=={"booleanValue":False}),
            "Shared scheduler is not inactive")
    return found[names[0]].get("found",{}).get("updateTime")

def install(dest, baseline, journal):
    guard(os.environ)
    def log(stage,**fields):
        with journal.open("a") as f:
            f.write(json.dumps(dict(stage=stage,project=P,applicationSha=SOURCE,**fields),sort_keys=True)+"\n")
        print(stage,flush=True)
    require(baseline=={"applicationSha":OLD,"project":P,"stage":"PASS_STAGING_INSTALL_ONLY",
        "functionRevisions":REVISIONS,"hostingRelease":OLD_RELEASE,"ruleset":RULESET}, "Unexpected prior staging receipt")
    payload=(dest/"source.zip").read_bytes()
    require(api.sha(payload)==SOURCE_SHA, "Unexpected adult Spartan payload")
    for name, h in FILES.items():
        require(api.sha((dest/name).read_bytes())==h, "Unexpected delta Hosting payload")
    principal=ready.account_guard(f"sandman-practice-deployer@{P}.iam.gserviceaccount.com")
    publisher=os.environ["HONOR_STAGING_PUBLISHER_TOKEN"]
    ready.require_permissions(principal,ready.PROJECT_IAM,{
        "cloudfunctions.functions.get","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get"})
    ready.require_permissions(publisher,ready.PROJECT_IAM,{
        "run.services.get","firebaserules.releases.get","firebasehosting.sites.get","firebasehosting.sites.update"})
    auth=pre.transport.sessions(publisher)
    snapshot=inactive(publisher)
    old=pre.current_hosting(publisher)
    require(old["release"]==OLD_RELEASE and old["version"]==OLD_VERSION and installer.rules_ptr(publisher)==RULESET,
        "Staging Hosting or Rules baseline drift")
    config_rows={n:api.request(principal,pre.function_url(n)) for n in REVISIONS}
    for n, revision in REVISIONS.items():
        row=config_rows[n]
        require(row.get("name")==ready.PARENT+"/functions/"+n and row.get("state")=="ACTIVE" and
                row["serviceConfig"]["revision"]==revision and row.get("environment")=="GEN_2", "Staging revision drift")
    original=config_rows[NAME]
    old_source=original["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    require(old_source=={"bucket":"gcf-v2-sources-991554514268-us-central1","object":"spartanSessionCall/function-source.zip",
                        "generation":"1796836839589520"}, "Staging rollback source pointer changed")
    runtime=lambda: api.request(publisher,"https://run.googleapis.com/v2/"+ready.PARENT+"/services/spartansessioncall")
    ingress=lambda r: (r.get("ingress"),r.get("invokerIamDisabled",False))
    transport=ingress(runtime())
    rollback=installer.capture_archive((principal,publisher),NAME,old_source)
    require(api.sha(rollback)==OLD_SHA,
            "Rollback source bytes differ")
    a,b=installer.archive_files(rollback),installer.archive_files(payload)
    require(a.keys()==b.keys() and {k for k in a if a[k]!=b[k]}=={"lib/modules/athlete/spartanSessionCall.js"},
        "Compiled delta exceeds the reviewed Spartan module")
    plan=json.loads(Path(__file__).with_name("candidate.json").read_text())
    require(plan["applicationSha"]==OLD and set(FILES)<=plan["hosting"].keys(), "Unexpected original Hosting manifest")
    installer.verify_hosted(plan,dest)
    log("rollback-verified",functionSourceSha256=api.sha(rollback),hosting=old,schedulerInactive=True,ruleset=RULESET)
    version=installer.make_version(publisher,old,{"hosting":FILES},dest,log)
    require(inactive(publisher)==snapshot and installer.rules_ptr(publisher)==RULESET and pre.current_hosting(publisher)==old,
        "Staging baseline changed before update")
    updated=None
    published=None
    uncertain=False
    try:
        uncertain=True
        updated=installer.patch(principal,NAME,original,payload,log)
        uncertain=False
        src=updated["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
        actual=installer.capture_archive((principal,publisher),NAME,src)
        require(installer.archive_files(actual)==b and ingress(runtime())==transport, "Staged Spartan bytes or access drift")
        installer.verify_spartan_auth(auth)
        uncertain=True
        published=installer.publish_hosting(publisher,OLD_RELEASE,version)
        uncertain=False
        installer.verify_hosted({"applicationSha":SOURCE,"hosting":{**plan["hosting"],**FILES}},dest)
        for n in REVISIONS.keys()-{NAME}:
            require(api.request(principal,pre.function_url(n))==config_rows[n],"Unrelated staging Function changed")
        require(inactive(publisher)==snapshot and installer.rules_ptr(publisher)==RULESET, "Staging scheduler or Rules drift")
        log("PASS_STAGING_ADULT_DELTA", revision=updated["serviceConfig"]["revision"],hostingRelease=published,
            schedulerInactive=True,ruleset=RULESET,productionTouched=False)
    except Exception:
        if uncertain:
            log("STOP_NO_RETRY_UNCERTAIN_COMMIT")
            raise
        if published:
            log("hosting-rollback",release=installer.publish_hosting(publisher,published,OLD_VERSION))
        if updated:
            restored=installer.patch(principal,NAME,updated,rollback,log)
            actual=installer.capture_archive((principal,publisher),NAME,restored["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
            require(installer.archive_files(actual)==a and ingress(runtime())==transport,"Restored staging function differs")
            log("function-rollback",revision=restored["serviceConfig"]["revision"])
        log("STOP_NO_RETRY_AFTER_VERIFIED_ROLLBACK")
        raise

if __name__=="__main__":
    if sys.argv[1]=="package":
        package(*map(Path,sys.argv[2:]))
    elif sys.argv[1]=="install":
        data=Path(sys.argv[3]).read_text().splitlines()
        install(Path(sys.argv[2]),json.loads(data[-1]),Path(sys.argv[4]))
    else:
        raise SystemExit("No supported stage action")
