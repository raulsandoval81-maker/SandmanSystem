"""Draft exact Rules transition. No CLI or credentials; test with injected transport."""
import hashlib
import importlib
import re
op=importlib.import_module("operator-check")
CANDIDATE_SHA="cc0afae7af6cb9b15b330c4ece7bd3c60c6dde9d756dece0aaaa6372dd1d4f0a"
RELEASE=f"projects/{op.P}/releases/cloud.firestore"
RULESETS=f"projects/{op.P}/rulesets"
require=op.require

def source_matches(row,digest):
    files=row.get("source",{}).get("files",[])
    return len(files)==1 and files[0].get("name")=="firestore.rules" and hashlib.sha256(files[0].get("content","").encode()).hexdigest()==digest

def guarded_transition(read, write, expected, target, *, rollback=False):
    # The caller must verify the candidate Function and Hosting anchors before calling.
    require(expected!=target and all(re.fullmatch(re.escape(RULESETS)+r"/[a-zA-Z0-9_-]+",x) for x in (expected,target)),
            "Rules identities do not match the approved project")
    require(target==op.RULE if rollback else expected==op.RULE,"Wrong rollback anchor")
    a,b=(CANDIDATE_SHA,op.SHA) if rollback else (op.SHA,CANDIDATE_SHA)
    require(source_matches(read(op.R+expected),a) and source_matches(read(op.R+target),b),"Rules bytes changed")
    require(read(op.PTR).get("rulesetName")==expected,"Live Rules pointer drift")
    write(op.PTR+"?updateMask=rulesetName",{"release":{"name":RELEASE,"rulesetName":target},"updateMask":"rulesetName"})
    require(read(op.PTR).get("rulesetName")==target and source_matches(read(op.R+target),b),"Rules write outcome requires readback")
    return {"before":expected,"after":target,"sha256":b,"rollback":rollback}
