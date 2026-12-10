"""Draft handoff validation before operator changes any production Rules."""
import hashlib
import importlib
import re
from datetime import datetime, timezone

op=importlib.import_module("operator-check")
require=op.require
SCOPED={"spartanSessionCall","xpHttp","incrementXp"}
HOSTING_ROOT="sites/sandman-main"
OBSERVED_HONOR_HTML_MAX_AGE=3600
HOSTS=("https://sandmancombat.com","https://sandman-main.web.app")

def qualify(receipt, now, expected_assets, expected_functions, read_live, read_public):
    """Validate the backend/Hosting receipt against fresh production observations."""
    require(receipt.get("status")=="PASS_FUNCTIONS_HOSTING_RULES_PENDING"
            and receipt.get("project")==op.P and receipt.get("applicationSha")==op.APP,
            "Wrong code or release stage")
    stamp=datetime.fromisoformat(receipt["verifiedAt"].replace("Z","+00:00"))
    require(stamp.tzinfo and 0<=(now-stamp).total_seconds()<=1200,"Handoff is stale")
    require(set(expected_functions)==SCOPED and len(expected_assets)==22,
            "Candidate manifest escaped approved scope")
    funcs=receipt.get("functions",{})
    require(set(funcs)==SCOPED and all(
        funcs[n].get("sourceSha256")==expected_functions[n]
        and re.fullmatch("[a-z0-9-]+", funcs[n].get("revision",""))
        for n in SCOPED),"Wrong Function fingerprints")
    h=receipt.get("hosting",{})
    require(re.fullmatch(HOSTING_ROOT+"/releases/[0-9]+",h.get("release",""))
            and re.fullmatch(HOSTING_ROOT+"/versions/[a-zA-Z0-9_-]+",h.get("version","")),
            "Wrong Hosting target")
    published=datetime.fromisoformat(h["publishedAt"].replace("Z","+00:00"))
    require(published.tzinfo and published<=stamp
            and (now-published).total_seconds()>=OBSERVED_HONOR_HTML_MAX_AGE,
            "Honor browser cache window has not drained")
    require(receipt.get("rules") == op.RULE,"Expected original Rules still in place")
    before=read_live()
    require(before=={"functions":funcs,"hosting":h,"rules":op.RULE,"schedulerEnabled":False},
            "Live migration state drifted")
    for host in HOSTS:
        for path,digest in expected_assets.items():
            require(path.startswith("public/") and ".." not in path.split("/"),
                    "Unsafe Hosting asset path")
            require(hashlib.sha256(read_public(host+"/"+path.removeprefix("public/"))).hexdigest()==digest,
                    "Live Hosting bytes differ: "+path)
    require(read_live()==before,"Production changed during handoff validation")
    return before
