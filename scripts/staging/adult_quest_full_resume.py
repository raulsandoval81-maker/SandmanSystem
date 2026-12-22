"""Resume only the uncompleted promotion source update and prepared Adult staging Hosting."""
import json, os, re, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, quote
from urllib.request import Request
import adult_quest_full_staging as full
import adult_quest_1325_preflight as pre

APPROVAL="APPROVE_ADULT_1325_RESUME_PROMOTION_AND_HOSTING"
RECEIPT="6c6f9c2d86405e1d71502e705f1d6e014bdca2a757bfd6bf83d189b69f8dbd3d"
INACTIVE=pre.SITE+"/versions/2d7d8a94a8121728"
TARGET_INVENTORY="096c1f503f9eddd31f29a77c662cea506fccf826c573ee51c27baa03c29406c0"
SKILLS_NEW="5139ddba386e34516cb4d7cb53b0a860a3aa38466e41b0130bebd32040fb932a"
SKILLS_CONFIG="910fbea85d07fd690d8663caf05704593eacae52a9c5a57a89b41afa1c89d274"
PROMOTE_NEW="95f41e338156cdfad8debfbf659164912e1ccc638b4c4497c1fe2242f760e83d"
RUNTIME="sandman-wrestling-runtime@"+pre.PROJECT+".iam.gserviceaccount.com"
IAM_DIGEST="de8e97540ca3499319bd4571ad89c465fd68328a4c4f26d143ca6f58d31816ac"
OUT=Path("adult-quest-resume-receipt.json")
require=pre.require

def guard(e):
    expected={"GITHUB_REPOSITORY":pre.REPO,"GITHUB_REF":"refs/heads/main",
        "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
        "GITHUB_WORKFLOW_REF":pre.REPO+"/.github/workflows/"+pre.WORKFLOW+"@refs/heads/main",
        "CONFIRM_PROJECT":pre.PROJECT,"CONFIRM_TARGET":pre.TARGET,"STAGING_RELEASE":"adult-quest-1325",
        "STAGING_ACTION":"adult-quest-1325-resume-promotion-hosting","REVIEWED_RECEIPT":RECEIPT,"RELEASE_APPROVAL":APPROVAL}
    require(all(e.get(k)==v for k,v in expected.items()) and
            re.fullmatch(r"[0-9a-f]{40}",e.get("GITHUB_SHA","")) and e.get("CONFIRM_HEAD")==e["GITHUB_SHA"],
            "Exact protected resume guard failed")

def active_skills(reader):
    skills=pre.callable_info("getAthleteSkillsSummary",reader,True)
    require(skills.get("state")=="ACTIVE" and skills.get("rollbackVerified") and
        skills.get("revision")=="getathleteskillssummary-00004-var" and
        skills.get("sourceGeneration")=="1797964486602559" and skills.get("sourceArchiveSha256")==SKILLS_NEW and
        skills.get("configDigest")==SKILLS_CONFIG,"Completed Skills Summary no longer matches")
    return skills

def version_inventory(reader):
    v=pre.get(pre.HOST+INACTIVE,reader)
    require(v["name"]==INACTIVE and v["status"]=="FINALIZED" and pre.digest(v["config"])==full.CONFIG_DIGEST,
            "Inactive Hosting candidate/config changed")
    rows,cursor,seen={},"",set()
    while True:
        require(cursor not in seen,"Repeated inactive inventory page");seen.add(cursor)
        x=pre.get(pre.HOST+INACTIVE+"/files?"+urlencode({"pageSize":500,**({"pageToken":cursor} if cursor else {})}),reader)
        for row in x["files"]:
            require(row["path"] not in rows,"Duplicate candidate path"); rows[row["path"]]=row["hash"]
        cursor=x.get("nextPageToken","")
        if not cursor:break
    require(pre.digest(rows)==TARGET_INVENTORY,"Inactive Hosting inventory differs")
    return rows

def act_as(creator):
    url="https://iam.googleapis.com/v1/projects/-/serviceAccounts/"+RUNTIME+":testIamPermissions"
    try:
        with pre.OPENER.open(Request(url,data=b'{"permissions":["iam.serviceAccounts.actAs"]}',method="POST",
              headers={"Authorization":"Bearer "+creator,"Content-Type":"application/json"}),timeout=30) as res:
            x=json.loads(res.read(8193))
    except HTTPError as e:
        raise RuntimeError("Scoped runtime permission check rejected HTTP "+str(e.code)) from None
    require("iam.serviceAccounts.actAs" in x.get("permissions",[]),
            "Temporary scoped wrestling runtime actAs is not effective; no write")

def save(state,**fields):
    OUT.write_text(json.dumps({"status":state,**fields},indent=2,sort_keys=True)+"\n")
    print(json.dumps({"status":state,**fields},sort_keys=True),flush=True)

def resume(candidate,baseline):
    guard(os.environ)
    modules,assets=full.local(candidate,baseline)
    reader=os.environ.get("STAGING_BASELINE_TOKEN","").strip()
    creator=os.environ.get("STAGING_CREATE_TOKEN","").strip()
    require(reader and creator and reader!=creator,"Existing separate protected identities required")
    identity=pre.get(pre.ORIGIN+"/staging-environment.json")
    require(identity.get("projectId")==pre.PROJECT and identity.get("environment")=="staging" and
            identity.get("syntheticDataOnly") is True,"Wrong staging environment")
    old=full.prior_host(reader)
    skills=active_skills(reader);awards=full.check_awards(reader)
    promote_prior=full.archive_bytes(reader,"promoteTier",full.FUNCTIONS["promoteTier"])
    new=full.overlay(promote_prior,modules["promoteTier"])
    require(pre.sha(new)==PROMOTE_NEW,"Promotion overlay differs from reviewed candidate")
    target,_=full.host_overlay(old["files"],assets)
    require(version_inventory(reader)==target and pre.digest(target)==TARGET_INVENTORY,"Prepared Hosting mismatches reviewed files")
    full.probe(creator,{"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get"})
    full.probe(reader,{"firebasehosting.sites.get","firebasehosting.sites.update"})
    act_as(creator)
    receipt={"project":pre.PROJECT,"target":pre.TARGET,"originalApplyRun":51137249874,
        "verifiedReceipt":RECEIPT,"rollbackHosting":full.ROLLBACK,"inactiveHosting":INACTIVE,
        "preservedSkills":skills,"preservedAwards":awards["revision"],"promotionRollback":full.FUNCTIONS["promoteTier"],
        "promotionCandidate":PROMOTE_NEW}
    save("STOP_NO_RETRY",phase="resume-before-first-write",**receipt)
    # No Skills Summary patch, no new Hosting version. Only remaining source update.
    full.prior_host(reader);active_skills(reader);full.check_awards(reader);version_inventory(reader)
    act_as(creator)
    item=full.update_function(creator,reader,"promoteTier",promote_prior,new)
    require(item.get("serviceAccount")==RUNTIME and item.get("entryPoint")=="promoteTier" and
        item.get("iamDigest")==IAM_DIGEST and item.get("cloudRunIamDigest")==IAM_DIGEST,
        "Promotion runtime or IAM changed; STOP_NO_RETRY")
    receipt["updatedPromotion"]=item
    save("STOP_NO_RETRY",phase="promotion-verified-before-publish",**receipt)
    full.prior_host(reader);active_skills(reader);full.check_awards(reader)
    require(version_inventory(reader)==target,"Inactive candidate drift")
    row=full.req(reader,pre.HOST+full.CHANNEL+"/releases?"+urlencode({"versionName":INACTIVE}),"POST",{})
    require(full.latest_identity(reader)==(row["name"],INACTIVE),"Publication not verified")
    receipt["release"]=row["name"];receipt["publishedVersion"]=INACTIVE
    save("STOP_NO_RETRY",phase="published-awaiting-cdn-verify",**receipt)
    for _ in range(6):
        try:
            good=all(pre.get(pre.ORIGIN+quote(p,safe="/")+"?adult-release="+INACTIVE.rsplit("/",1)[-1],
                                  cap=25_000_000,hash_only=True)==(None if b is None else pre.sha(b)) for p,b in assets.items())
        except RuntimeError:good=False
        require(full.latest_identity(reader)==(row["name"],INACTIVE),"Staging release drift")
        if good:
            save("PASS_ADULT_STAGING_RESUMED_ACCEPTANCE_PENDING",**receipt)
            return
        time.sleep(5)
    raise RuntimeError("Published Hosting requires CDN inspection; no retry")

def selftest():
    e={"GITHUB_REPOSITORY":pre.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
       "GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":pre.REPO+"/.github/workflows/"+pre.WORKFLOW+"@refs/heads/main",
       "CONFIRM_PROJECT":pre.PROJECT,"CONFIRM_TARGET":pre.TARGET,"STAGING_RELEASE":"adult-quest-1325",
       "STAGING_ACTION":"adult-quest-1325-resume-promotion-hosting","REVIEWED_RECEIPT":RECEIPT,
       "RELEASE_APPROVAL":APPROVAL,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
    guard(e)
    for k,v in (("CONFIRM_PROJECT","sandmandashboard"),("RELEASE_APPROVAL",""),("REVIEWED_RECEIPT","0"*64),
                ("STAGING_ACTION","adult-quest-1325-full-apply"),("CONFIRM_HEAD","b"*40)):
        try:guard({**e,k:v})
        except RuntimeError:continue
        raise RuntimeError("Guard accepted wrong "+k)
    print("PASS_EXACT_STAGING_RESUME_GUARD")

if __name__=="__main__":
    if sys.argv[1:]==["selftest"]:selftest()
    elif len(sys.argv)==4 and sys.argv[1]=="resume":resume(Path(sys.argv[2]),Path(sys.argv[3]))
    else:raise RuntimeError("Use selftest or resume with pinned checkouts")
