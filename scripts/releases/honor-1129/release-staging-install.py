"""Stage exactly #1129 after a protected, immutable preflight. Never activate schedules."""
import gzip
import importlib
import io
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlencode, unquote, urlsplit
from urllib.request import Request, build_opener
import zipfile

pre = importlib.import_module("release-staging-preflight")
api, ready = pre.api, pre.ready
require = api.require
CF, RULES, P, HOSTING, SITE = ready.CF, ready.RULES, pre.P, pre.HOSTING, pre.SITE
SOURCE_UPLOAD_BUCKET = "gcf-v2-uploads-991554514268.us-central1.cloudfunctions.appspot.com"
STAGE = "STAGING_DEPLOY_1129_AUTHENTICATED_ACCEPTANCE"
STAGING_ORIGIN = f"https://{P}.web.app"
PREFLIGHT_SHA256 = "d9c4ba0884b0e02c3f939697a954f5b51c35d1e6d907d983b627af89bf72d756"
PREFLIGHT_RECEIPT_SHA256 = "a6cc780e54cc4fc9b02713ec483ffb7973c2cd4bd6ab6fb4e9898967bce9a389"


def guard():
    pre.guard({**os.environ, "CONFIRM_PHASE":"STAGING_PREFLIGHT_1129_READ_ONLY"})
    require(os.environ.get("CONFIRM_PHASE") == STAGE, "Scoped staging authorization missing")

def archive_files(payload):
    with zipfile.ZipFile(io.BytesIO(payload)) as z:
        names = z.namelist()
        require(len(names) == len(set(names)), "ZIP paths must be unique")
        return {k: api.sha(z.read(k)) for k in names if not k.endswith("/")}

def stable_function(row):
    return ({k:v for k,v in row["buildConfig"].items() if k not in {"build","source","sourceProvenance"}},
            {k:v for k,v in row["serviceConfig"].items() if k not in {"revision","uri"}},
            row.get("labels"),row.get("eventTrigger"),row.get("environment"))

def source_slot(upload):
    storage = upload["storageSource"]
    signed = urlsplit(upload["uploadUrl"])
    obj = storage["object"]
    require(storage["bucket"] == SOURCE_UPLOAD_BUCKET and re.fullmatch(r"[\w./-]+",obj)
            and ".." not in obj.split("/") and signed.scheme == "https" and signed.netloc == "storage.googleapis.com"
            and not signed.fragment and signed.query and unquote(signed.path) == f"/{SOURCE_UPLOAD_BUCKET}/{obj}",
            "Source upload slot not bound to staging")
    return storage

def capture_archive(tokens, name, source):
    url = pre.function_url(name)
    return capture_archive_at(tokens, url, source)


def capture_archive_at(tokens, url, source):
    for principal in tokens:
        if not api.permission_probe(principal, url+":testIamPermissions", {"cloudfunctions.functions.sourceCodeGet"}):
            continue
        signed = api.request(principal, url+":generateDownloadUrl", "POST", {})["downloadUrl"]
        return ready.source_download.download_resolved_source(signed, source, require_generation=True)
    raise RuntimeError("Source archive unavailable: "+url)

def patch(token, name, expected, payload, log):
    path = pre.function_url(name)
    require(api.request(token, path) == expected, f"Baseline drift before updating {name}")
    upload = api.request(token, CF + ready.PARENT + "/functions:generateUploadUrl","POST",{"environment":"GEN_2"})
    slot = source_slot(upload)
    api.upload_gen2_source(upload,payload)
    require(api.request(token,path) == expected, f"Baseline drift after upload for {name}")
    log("submitting-function-source", function=name, rollbackRevision=expected["serviceConfig"]["revision"])
    op = api.request(token,path+"?updateMask=buildConfig.source","PATCH",
                     {"name":expected["name"],"buildConfig":{"source":{"storageSource":slot}}})
    log("function-operation",function=name, operation=op["name"])
    api.wait_operation(token,op["name"],expected["name"])
    row = api.request(token,path)
    require(row["state"]=="ACTIVE" and stable_function(row)==stable_function(expected)
            and row["serviceConfig"]["revision"]!=expected["serviceConfig"]["revision"],
            f"Updated {name} has unexpected runtime configuration")
    return row

def overlay(files, manifest, root):
    result, blobs = dict(files), {}
    for path, expected in manifest["hosting"].items():
        raw = (root / path).read_bytes()
        require(api.sha(raw)==expected,"Hosting source hash drift")
        zipped = gzip.compress(raw,compresslevel=9,mtime=0)
        digest = api.sha(zipped)
        result["/" + path.removeprefix("public/")] = digest
        blobs[digest] = zipped
    return result, blobs

def make_version(token, old, manifest, root, log):
    config = api.request(token, HOSTING+old["version"])["config"]
    base = api.manifest(token,old["version"])
    require(api.sha(json.dumps(config,sort_keys=True).encode())==old["configSha256"]
            and api.sha(json.dumps(base,sort_keys=True).encode())==old["inventorySha256"],
            "Staging Hosting config/inventory drift")
    candidate, blobs = overlay(base, manifest, root)
    version = api.request(token, HOSTING+SITE+"/versions", "POST", {"config":config})["name"]
    require(re.fullmatch(re.escape(SITE)+r"/versions/[A-Za-z0-9_-]+",version), "Unexpected Hosting version")
    endpoint = "https://upload-firebasehosting.googleapis.com/upload/"+version+"/files"
    rows = sorted(candidate.items())
    needed = set()
    for start in range(0,len(rows),900):
        upload = api.request(token, HOSTING+version+":populateFiles", "POST", {"files":dict(rows[start:start+900])})
        required = set(upload.get("uploadRequiredHashes", []))
        require(required<=blobs.keys() and (not required or upload["uploadUrl"]==endpoint),
                "Hosting requested a file outside the approved overlay")
        needed.update(required)
    for item in sorted(needed):
        api.request(token,endpoint+"/"+item,"POST",blobs[item],binary=True)
    row = api.request(token, HOSTING+version+"?updateMask=status","PATCH",{"status":"FINALIZED"})
    require(row["status"]=="FINALIZED" and row["config"]==config and api.manifest(token,version)==candidate,
            "Final prepared Hosting inventory differs")
    log("prepared-hosting", version=version,rollbackVersion=old["version"])
    return version

def make_rules(token, old, root, log):
    contents = [{"name":"firestore.rules","content":(root/"rules/staging/candidate.firestore.rules").read_text()}]
    require(api.sha(contents[0]["content"].encode())==old["candidateSha256"],"Unexpected Rules candidate")
    candidate = api.request(token,RULES+f"projects/{P}/rulesets","POST",{"source":{"files":contents}})["name"]
    require(re.fullmatch(re.escape(f"projects/{P}/rulesets/")+r"[A-Za-z0-9_-]+",candidate)
            and api.request(token,RULES+candidate)["source"]["files"]==contents,
            "Prepared Firestore Rules read-back differs")
    log("prepared-rules",ruleset=candidate,rollbackRuleset=old["ruleset"])
    return candidate

def rules_ptr(token):
    return api.request(token,RULES+f"projects/{P}/releases/cloud.firestore")["rulesetName"]

def publish_rules(token, expected, new):
    require(rules_ptr(token)==expected,"Live Rules changed before publication")
    target=f"projects/{P}/releases/cloud.firestore"
    api.request(token,RULES+target,"PATCH",{"release":{"name":target,"rulesetName":new},"updateMask":"rulesetName"})
    require(rules_ptr(token)==new,"Rules read-back differs")

def publish_hosting(token, expected, version):
    require(pre.current_hosting(token)["release"]==expected,"Hosting changed before publication")
    url=HOSTING+SITE+"/releases?"+urlencode({"versionName":version})
    row=api.request(token,url,"POST",{})
    require(row["version"]["name"]==version and pre.current_hosting(token)["release"]==row["name"],
            "Hosting release read-back differs")
    return row["name"]

def http(url, method="GET", data=None):
    dest=urlsplit(url)
    require(dest.scheme=="https" and dest.netloc in {f"{P}.web.app", f"us-central1-{P}.cloudfunctions.net"},
            "Non-staging public verification")
    req=Request(url,data=data,method=method,headers={"Cache-Control":"no-cache","Content-Type":"application/json"})
    with build_opener(pre.transport.NoRedirect()).open(req,timeout=40) as res:
        return res.read()

def verify_hosted(manifest, root):
    for path, expected in manifest["hosting"].items():
        require(api.sha(http(STAGING_ORIGIN+"/"+path.removeprefix("public/")+"?v="+manifest["applicationSha"][:12]))==expected,
                "Staging CDN byte mismatch: "+path)

def read_preflight(path, plan, bundle):
    require(api.sha(path.read_bytes())==PREFLIGHT_RECEIPT_SHA256, "Wrong verified staging receipt bytes")
    row=json.loads(path.read_text())
    require(row.get("status")=="PASS_STAGING_RELEASE_PREFLIGHT_READ_ONLY"
            and row.get("applicationSha")==plan["applicationSha"] and row.get("project")==P
            and set(row["functions"])==set(pre.EXPECTED)
            and row["bundleSha256"]==api.sha((bundle/"bundle.json").read_bytes())==PREFLIGHT_SHA256,"Wrong protected preflight receipt")
    return row

def install(bundle, preflight, journal):
    guard()
    manifest=json.loads(Path(__file__).with_name("candidate.json").read_text())
    packaged=pre.bundle_input(bundle,manifest)
    prior=read_preflight(preflight,manifest,bundle)
    require(prior["functionArchives"]=={n:packaged["files"][f"functions/{n}.zip"] for n in pre.EXPECTED},
            "Functions do not match the preflight")
    def log(stage,**fields):
        with journal.open("a") as f:
            f.write(json.dumps(dict(stage=stage,**fields),sort_keys=True)+"\n")
        print(stage,flush=True)

    principal=ready.account_guard(f"sandman-practice-deployer@{P}.iam.gserviceaccount.com")
    publisher=os.environ["HONOR_STAGING_PUBLISHER_TOKEN"]
    auth=pre.transport.sessions(publisher)
    ready.require_permissions(principal,ready.PROJECT_IAM, {
        "cloudfunctions.functions.get", "cloudfunctions.functions.update",
        "cloudfunctions.functions.sourceCodeSet", "cloudfunctions.operations.get"})
    ready.require_permissions(publisher,ready.PROJECT_IAM, {
        "run.services.get", "firebaserules.releases.get", "firebaserules.releases.update",
        "firebaserules.rulesets.get", "firebaserules.rulesets.create", "firebasehosting.sites.get",
        "firebasehosting.sites.update"})
    originals, rollback, ingress={},{},{}
    def transport_state(name):
        live=api.request(publisher,"https://run.googleapis.com/v2/"+ready.PARENT+"/services/"+name.lower())
        return (live.get("ingress"), live.get("invokerIamDisabled",False))
    for n in pre.EXPECTED:
        row=api.request(principal,pre.function_url(n))
        source=pre.shape(row,n)
        evidence=prior["functions"][n]
        require(source==evidence["source"] and api.sha(json.dumps(row,sort_keys=True).encode())==evidence["configSha256"],
                "Function baseline drift: "+n)
        archive=capture_archive((principal,publisher),n,source)
        require(api.sha(archive)==evidence["sourceSha256"],"Rollback source drift: "+n)
        originals[n],rollback[n]=row,archive
        ingress[n]=transport_state(n)
    rules,hosting=prior["rules"],prior["hosting"]
    require(pre.current_rules(publisher,bundle)==rules and pre.current_hosting(publisher)==hosting,"Staging baseline drift")
    inventory=api.inventory(principal)
    log("rollback-verified", rules=rules,hosting=hosting,functions=prior["functions"])
    # Prepare inactive versions before switching anything that users can reach.
    v=make_version(publisher,hosting,manifest,bundle,log)
    rule=make_rules(publisher,rules,bundle,log)
    confirmed={}
    applied={}
    applied_rules=False
    applied_hosting=None
    uncertain=False
    try:
        for n in pre.EXPECTED:
            p=(bundle/"functions"/f"{n}.zip").read_bytes()
            # The staging bootstrap already installed these bytes. Avoid restarting it
            # if the downloaded archive has the same canonical file inventory.
            if n=="incrementXp":
                require(archive_files(rollback[n])==archive_files(p),"Staging incrementXp is not the approved bootstrap artifact")
                log("verified-existing-incrementXp",revision=originals[n]["serviceConfig"]["revision"])
                continue
            uncertain=True
            after=patch(principal,n,originals[n],p,log)
            applied[n]=after
            uncertain=False
            src=after["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
            actual=capture_archive((principal,publisher),n,src)
            require(transport_state(n)==ingress[n],"Cloud Run transport drift: "+n)
            require(archive_files(actual)==archive_files(p),"Active function bytes differ: "+n)
            confirmed[n]=after["serviceConfig"]["revision"]
            log("verified-function",function=n,revision=confirmed[n],source=src)

        new_inventory=api.inventory(principal)
        scope={originals[n]["name"] for n in confirmed}
        require(set(inventory)==set(new_inventory) and all(new_inventory[k]==v for k,v in inventory.items() if k not in scope),
                "Unrelated staging Functions changed")
        pre.transport.verify(auth)
        verify_spartan_auth(auth)
        verify_xp_http(auth)
        uncertain=True
        publish_rules(publisher,rules["ruleset"],rule)
        applied_rules=True
        uncertain=False
        log("rules-live",ruleset=rule)
        uncertain=True
        rel=publish_hosting(publisher,hosting["release"],v)
        applied_hosting=rel
        uncertain=False
        log("hosting-live",release=rel)
        verify_hosted(manifest,bundle)
        log("PASS_STAGING_INSTALL_ONLY",project=P,applicationSha=manifest["applicationSha"],
            functionRevisions={**pre.EXPECTED,**confirmed},hostingRelease=rel,ruleset=rule)

    except Exception:
        # Roll back only positively identified writes. If a request could have
        # committed but no acknowledged operation/revision is available, stop.
        if uncertain:
            log("STOP_NO_RETRY_UNCERTAIN_COMMIT")
            raise
        if applied_hosting:
            log("hosting-rollback", release=publish_hosting(publisher,applied_hosting,hosting["version"]))
        if applied_rules:
            publish_rules(publisher,rule,rules["ruleset"])
            log("rules-rollback",ruleset=rules["ruleset"])
        for n in reversed(applied):
            restored=patch(principal,n,applied[n],rollback[n],log)
            src=restored["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
            actual=capture_archive((principal,publisher),n,src)
            require(archive_files(actual)==archive_files(rollback[n]),"Rollback bytes differ: "+n)
            log("function-rollback",function=n,revision=restored["serviceConfig"]["revision"])
        log("STOP_NO_RETRY_AFTER_VERIFIED_ROLLBACK")
        raise


def verify_spartan_auth(session):
    (assigned,), (coach, athlete, outsider)=session
    path=f"https://us-central1-{P}.cloudfunctions.net/spartanSessionCall"
    for key, token, code, result in (
        ("signed out",None,401,"UNAUTHENTICATED"),
        ("outsider",outsider,403,"PERMISSION_DENIED"),
        ("athlete",athlete,200,None)):
        status, body=pre.transport.call(path,{"data":{"athleteId":assigned,"action":"delivery-calendar"}},token)
        require(status==code and (body.get("error",{}).get("status")==result if result else "enabled" in body.get("result",{})),
                f"Spartan staging auth check failed: {key}")

def verify_xp_http(session):
    (assigned,), (coach, athlete, outsider)=session
    path=f"https://us-central1-{P}.cloudfunctions.net/xpHttp"
    for who, token, code in (("signed out",None,401),("athlete",athlete,403),
                             ("outsider",outsider,403),("assigned coach",coach,400)):
        status, _=pre.transport.call(path,{"uid":assigned},token,{"Origin":STAGING_ORIGIN})
        require(status==code, "XP HTTP no-award check failed: "+who)

if __name__=="__main__":
    install(*map(Path,sys.argv[1:]))
