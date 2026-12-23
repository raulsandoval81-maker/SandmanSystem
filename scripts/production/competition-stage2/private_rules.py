"""Conservative read-only check of the deployed default Firestore rules.

All permitted match paths must begin with a literal collection name other than
competitionEventAudience. A wildcard-root match is accepted only when its
entire body is a literal denial. Unknown syntax fails closed. No rules are
created, tested against real records, or modified.
"""
import hashlib,json,re
from urllib.request import Request

RULES_URL="https://firebaserules.googleapis.com/v1/"

def need(ok,msg):
    if not ok:raise RuntimeError(msg)

def validate_private_deny(source):
    # A deployed ruleset has already been compiled by Firebase. Remove comments
    # and quoted strings so a comment or string cannot impersonate a denial.
    lexical=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'')
    code=lexical.sub(lambda m:" " if m.group().startswith(("//","/*")) else '""',source)
    need(len(re.findall(r'\bservice\s+cloud\.firestore\s*\{',code))==1
         and len(re.findall(r'\bservice\b',code))==1,"Unexpected live rules service")
    # The path grammar comprises literal segments and braced wildcards; remove
    # spaces from wildcard patterns only. Unmatched declarations fail closed.
    path=r'/(?:[A-Za-z0-9_-]+|\{\s*[A-Za-z_][A-Za-z0-9_]*(?:\s*=\s*\*\*)?\s*\})(?:/(?:[A-Za-z0-9_-]+|\{\s*[A-Za-z_][A-Za-z0-9_]*(?:\s*=\s*\*\*)?\s*\}))*'
    matches=list(re.finditer(r'\bmatch\s+('+path+r')\s*\{',code))
    need(len(matches)==len(re.findall(r'\bmatch\b',code)),"Unsupported live match syntax")
    roots=0;denials=0
    for m in matches:
        p=re.sub(r'\s+','',m.group(1))
        if p=="/databases/{database}/documents":
            roots+=1;continue
        first=p.split("/")[1]
        if first.startswith("{"):
            # Only a complete, exact fallback block, with no nested rules or
            # other allow declarations, may cover every collection.
            need(re.fullmatch(r'/\{[A-Za-z_][A-Za-z0-9_]*=\*\*\}',p) is not None
                 and re.match(r'\s*allow\s+read\s*,\s*write\s*:\s*if\s+false\s*;\s*\}',code[m.end():]) is not None,
                 "Live broad Firestore match is not a literal deny")
            denials+=1
        else:
            need(first not in ("competitionEventAudience","databases"),"Live rules explicitly or ambiguously match private audience collection")
    need(roots==1 and denials>=1,"Live rules missing reviewed default-deny structure")
    return True

def verify_live_rules(token,project,opener):
    need(project=="sandmandashboard","Wrong rules project")
    release="projects/"+project+"/releases/cloud.firestore"
    def fetch(name):
        with opener.open(Request(RULES_URL+name,headers={"Authorization":"Bearer "+token,"Accept-Encoding":"identity"}),timeout=40) as response:
            raw=response.read(2500001)
            need(len(raw)<=2500000,"Rules response too large")
            return json.loads(raw)
    state=fetch(release)
    ruleset=state.get("rulesetName")
    need(state.get("name")==release and isinstance(ruleset,str)
         and re.fullmatch(r"projects/"+project+r"/rulesets/[A-Za-z0-9_-]+",ruleset),"Unexpected live Firestore release")
    row=fetch(ruleset)
    need(row.get("name")==ruleset,"Ruleset identity mismatch")
    files=row.get("source",{}).get("files",[])
    need(isinstance(files,list) and len(files)==1 and isinstance(files[0].get("content"),str),"Unexpected deployed rule sources")
    source=files[0]["content"]
    validate_private_deny(source)
    need(fetch(release).get("rulesetName")==ruleset,"Live rules moved while reading")
    return {"ruleset":ruleset,"sourceSha":hashlib.sha256(source.encode()).hexdigest()}
