"""Install exactly one absent private callable on staging; no Hosting, IAM, or data writes."""
import hashlib, json, os, re, sys, time, zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request
import adult_quest_1325_preflight as pre

PROJECT=pre.PROJECT
NUMBER=pre.NUMBER
REPO=pre.REPO
TARGET=pre.TARGET
PARENT=f"projects/{PROJECT}/locations/us-central1"
NAME="collectedAthleteAwards"
FN=PARENT+"/functions/"+NAME
RUN=PARENT+"/services/"+NAME.lower()
RUNTIME="sandman-billing-runtime@"+PROJECT+".iam.gserviceaccount.com"
BUILDER="sandman-practice-build@"+PROJECT+".iam.gserviceaccount.com"
APPROVAL="APPROVE_ADULT_1325_ONE_STAGING_AWARDS_FUNCTION"
PACKAGE_SHA="8188f39054ed05c1d07ffe1ed79591c7bc8bd067c378a8d3f24369b0a61375ba"
VERSION="sites/sandman-combat-staging/versions/a9eb80dae53d2a99"
BASELINE={
 "getAthleteSkillsSummary":("47f1038996a09c073e799297705835df49c4d1819b9693bdb03deb19ae13734b","getathleteskillssummary-00003-rab"),
 "promoteTier":("0142191b9e15198b4590ef1b35b40f8867754530494bc87cb8361716ad3faa55","promotetier-00001-bil")
}
FILES={"index.cjs","package.json","package-lock.json","lib/modules/athlete/collectedAthleteAwards.js",
 "lib/services/athleteProfileReadAuthorization.js","lib/services/guardianRelationship.js","lib/services/staffAuthorization.js"}
OUT=Path("adult-quest-awards-install-receipt.json")
require=pre.require
CRM="https://cloudresourcemanager.googleapis.com/v1/projects/"
IAM="https://iam.googleapis.com/v1/projects/-/serviceAccounts/"

def guard(env):
    expected={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main",
        "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
        "GITHUB_WORKFLOW_REF":REPO+"/.github/workflows/"+pre.WORKFLOW+"@refs/heads/main",
        "CONFIRM_PROJECT":PROJECT,"CONFIRM_TARGET":TARGET,
        "STAGING_RELEASE":"adult-quest-1325","STAGING_ACTION":"adult-quest-1325-awards-create",
        "INSTALL_APPROVAL":APPROVAL}
    require(all(env.get(k)==v for k,v in expected.items()) and
        re.fullmatch(r"[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],
        "Protected exact staging-only create approval required")

def package(path):
    raw=(path/"collectedAthleteAwards.zip").read_bytes()
    receipt=json.loads((path/"package-receipt.json").read_text())
    require(pre.sha(raw)==PACKAGE_SHA and receipt["archiveSha256"]==PACKAGE_SHA
            and receipt["target"]==TARGET and receipt["project"]==PROJECT
            and receipt["function"]==NAME and receipt["installAuthorized"] is False,
            "Wrong approved offline package")
    with zipfile.ZipFile(path/"collectedAthleteAwards.zip") as z:
        require(len(z.infolist())==len(FILES) and set(z.namelist())==FILES,"Unexpected source archive")
        require(all(pre.sha(z.read(p))==receipt["members"][p] for p in FILES),"Archive member digest mismatch")
        require(json.loads(z.read("package.json"))["main"]=="index.cjs" and
                z.read("index.cjs").count(b"exports.collectedAthleteAwards=")==1,
                "Wrong callable entrypoint")
    return raw

def post(token,url,body):
    allowed={CRM+PROJECT+":testIamPermissions",
             IAM+RUNTIME+":testIamPermissions",IAM+BUILDER+":testIamPermissions",
             pre.CF+PARENT+"/functions:generateUploadUrl",
             pre.CF+PARENT+"/functions?"+urlencode({"functionId":NAME})}
    require(url in allowed,"Non-allowlisted POST")
    try:
        with pre.OPENER.open(Request(url,data=json.dumps(body).encode(),method="POST",
              headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}),timeout=45) as res:
            b=res.read(1_000_001)
            require(len(b)<=1_000_000,"Unexpected API response length")
            return json.loads(b)
    except HTTPError as e:
        raise RuntimeError("Scoped API rejected HTTP "+str(e.code)+"; STOP_NO_RETRY") from None

def permission(token,url,desired):
    got=set(post(token,url,{"permissions":sorted(desired)}).get("permissions",[]))
    require(desired<=got,"Missing existing permission(s): "+", ".join(sorted(desired-got)))

def inventory(token):
    items,seen,cursor={},set(),""
    while True:
        require(cursor not in seen,"Repeated Function inventory page")
        seen.add(cursor)
        data=pre.get(pre.CF+f"projects/{PROJECT}/locations/-/functions?"+
             urlencode({"pageSize":100,**({"pageToken":cursor} if cursor else {})}),token)
        for x in data.get("functions",[]):
            n=x["name"]
            require(n.startswith((f"projects/{PROJECT}/locations/",f"projects/{NUMBER}/locations/"))
                    and n not in items,"Unexpected Function inventory identity")
            items[n]={"state":x.get("state"),"revision":x.get("serviceConfig",{}).get("revision"),
                      "updateTime":x.get("updateTime")}
        cursor=data.get("nextPageToken","")
        if not cursor: break
    require(len(items)>20,"Incomplete staging Function inventory")
    return items

def absent(token):
    require(pre.get(pre.CF+FN,token) is None and pre.get(pre.RUN+RUN,token) is None,
            "Target Function or Cloud Run service already exists; STOP_NO_RETRY")

def host_identity(token):
    v=pre.get(pre.HOST+pre.SITE+"/channels/live/releases?pageSize=1",token)["releases"][0]["version"]["name"]
    require(v==VERSION,"Staging Hosting baseline drift")

def check(read_token,create_token):
    require(pre.get(pre.ORIGIN+"/staging-environment.json").get("projectId")==PROJECT,
            "Staging environment identity mismatch")
    info=pre.get(pre.ORIGIN+"/staging-environment.json")
    require(info.get("environment")=="staging" and info.get("syntheticDataOnly") is True,
            "Expected explicit synthetic-only staging")
    host_identity(read_token)
    absent(read_token)
    for name,(config,rev) in BASELINE.items():
        item=pre.callable_info(name,read_token,False)
        require(item.get("state")=="ACTIVE" and item.get("configDigest")==config
            and item.get("revision")==rev,"Verified rollback target drift: "+name)
    permission(create_token,CRM+PROJECT+":testIamPermissions",
               {"cloudfunctions.functions.create","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get"})
    for account in (RUNTIME,BUILDER):
        permission(create_token,IAM+account+":testIamPermissions",{"iam.serviceAccounts.actAs"})

def upload(token, raw):
    response=post(token,pre.CF+PARENT+"/functions:generateUploadUrl",{"environment":"GEN_2"})
    url,storage=response.get("uploadUrl"),response.get("storageSource")
    parsed=urlsplit(url) if isinstance(url,str) else None
    require(parsed and parsed.scheme=="https" and parsed.netloc=="storage.googleapis.com"
            and not parsed.fragment and isinstance(storage,dict) and storage.get("bucket") and storage.get("object"),
            "Unexpected generated upload target")
    try:
        with pre.OPENER.open(Request(url,data=raw,method="PUT",headers={"Content-Type":"application/zip"}),timeout=120) as res:
            require(res.status in (200,201,204),"Source upload rejected")
    except HTTPError as e:
        raise RuntimeError("Signed source upload failed HTTP "+str(e.code)+"; STOP_NO_RETRY") from None
    except Exception:
        raise RuntimeError("Signed source upload could not be verified; STOP_NO_RETRY") from None
    return storage

def write(value):
    OUT.write_text(json.dumps(value,sort_keys=True,indent=2)+"\n")
    print(json.dumps({k:v for k,v in value.items() if k!="beforeInventory"}),flush=True)

def create(path):
    guard(os.environ)
    raw=package(path)
    token=os.environ.get("STAGING_CREATE_TOKEN","").strip()
    read_token=os.environ.get("STAGING_BASELINE_TOKEN","").strip()
    require(token and read_token and token != read_token,"Both existing protected staging identities required")
    receipt={"project":PROJECT,"target":TARGET,"function":NAME,"archiveSha256":PACKAGE_SHA,
             "status":"STOP_NO_RETRY","phase":"preflight"}
    write(receipt)
    check(read_token,token)
    before=inventory(read_token)
    require(not any(n.endswith("/"+NAME) for n in before),"Function exists elsewhere; no create")
    receipt["beforeInventory"]=before
    receipt["phase"]="approved-and-absent"; write(receipt)
    absent(read_token);host_identity(read_token)
    storage=upload(token,raw)
    receipt["phase"]="source-uploaded";write(receipt)
    absent(read_token);host_identity(read_token)
    body={"name":FN,"environment":"GEN_2",
        "buildConfig":{"runtime":"nodejs22","entryPoint":NAME,"source":{"storageSource":storage},
                       "serviceAccount":f"projects/{PROJECT}/serviceAccounts/{BUILDER}",
                       "environmentVariables":{"GOOGLE_NODE_RUN_SCRIPTS":""}},
        "serviceConfig":{"serviceAccountEmail":RUNTIME,"availableMemory":"256Mi","timeoutSeconds":60,
                         "maxInstanceCount":2},
        "labels":{"sandman-release":"adult-quest-1325-awards"}}
    op=post(token,pre.CF+PARENT+"/functions?"+urlencode({"functionId":NAME}),body)
    name=op.get("name","")
    require(name.startswith(PARENT+"/operations/"),"Unexpected operation identity")
    receipt.update(phase="creation-submitted",operation=name);write(receipt)
    for _ in range(120):
        current=pre.get(pre.CF+name,token)
        if current.get("done"):
            require("error" not in current and current.get("response",{}).get("name")==FN,
                    "Create operation failed or target differed; STOP_NO_RETRY")
            break
        time.sleep(5)
    else:
        raise RuntimeError("Creation still unverified; STOP_NO_RETRY")
    record=pre.callable_info(NAME,read_token,True)
    require(record.get("state")=="ACTIVE" and record.get("runtime")=="nodejs22"
            and record.get("serviceAccount")==RUNTIME and record.get("rollbackVerified")
            and record.get("sourceArchiveSha256")==PACKAGE_SHA,"Created callable source/config could not be verified")
    policy=pre.get(pre.RUN+RUN+":getIamPolicy",read_token)
    require(policy is not None and not any(m in ("allUsers","allAuthenticatedUsers")
             for b in policy.get("bindings",[]) for m in b.get("members",[])),"New transport not verified private")
    cloud_run=pre.get(pre.RUN+RUN,read_token)
    require(cloud_run and cloud_run.get("invokerIamDisabled") is not True,"New transport not verified private")
    after=inventory(read_token)
    require(len(after)==len(before)+1 and all(after.get(n)==v for n,v in before.items())
            and set(after)-set(before) in ({FN},{FN.replace(PROJECT,NUMBER,1)}),
            "Existing Function inventory changed; STOP_NO_RETRY")
    host_identity(read_token)
    receipt.update(phase="verified-private-create",status="PASS_ONE_PRIVATE_STAGING_AWARDS_FUNCTION",
                   created=record,afterCount=len(after),hostingVersion=VERSION)
    write(receipt)

def selftest(path):
    package(path)
    env={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
      "GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":REPO+"/.github/workflows/"+pre.WORKFLOW+"@refs/heads/main",
      "CONFIRM_PROJECT":PROJECT,"CONFIRM_TARGET":TARGET,"STAGING_RELEASE":"adult-quest-1325",
      "STAGING_ACTION":"adult-quest-1325-awards-create","INSTALL_APPROVAL":APPROVAL,
      "GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
    guard(env)
    for k,v in (("CONFIRM_PROJECT","sandmandashboard"),("INSTALL_APPROVAL",""),("STAGING_ACTION","deploy"),("CONFIRM_HEAD","b"*40)):
        try: guard({**env,k:v})
        except RuntimeError: continue
        raise RuntimeError("Accepted wrong guard "+k)
    # Ensure the baseline reader is never passed to the create permission probe,
    # and the practice deployer is never passed to Hosting or callable reads.
    from unittest.mock import patch
    module=sys.modules[__name__]
    with patch.object(module,"host_identity") as host, patch.object(module,"absent") as absent_mock, \
         patch.object(module,"permission") as permissions, \
         patch.object(pre,"get",return_value={"projectId":PROJECT,"environment":"staging","syntheticDataOnly":True}), \
         patch.object(pre,"callable_info",side_effect=lambda name,token,archive:
             {"state":"ACTIVE","configDigest":BASELINE[name][0],"revision":BASELINE[name][1]}) as reads:
        check("baseline-reader","practice-creator")
        host.assert_called_once_with("baseline-reader")
        absent_mock.assert_called_once_with("baseline-reader")
        require(all(call.args[1]=="baseline-reader" for call in reads.call_args_list)
                and len(permissions.call_args_list)==3
                and all(call.args[0]=="practice-creator" for call in permissions.call_args_list),
                "Identity split failed")
    print("PASS_BASELINE_READER_AND_CREATE_PERMISSION_SEPARATION")
    print("PASS_SINGLE_STAGING_AWARDS_ARCHIVE_AND_APPROVAL_GUARDS")

if __name__=="__main__":
    require(len(sys.argv)==3,"Use selftest or create and reviewed package directory")
    if sys.argv[1]=="selftest": selftest(Path(sys.argv[2]))
    elif sys.argv[1]=="create": create(Path(sys.argv[2]))
    else: raise RuntimeError("Unknown mode")
