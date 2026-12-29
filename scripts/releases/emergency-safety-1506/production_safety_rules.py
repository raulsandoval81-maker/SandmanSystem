"""Only local demo emulator: prove live rules' roster read and private intake boundaries."""
import base64,hashlib,json,os,re,sys,time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request,urlopen
HOST=os.environ.get("FIRESTORE_EMULATOR_HOST","")
PROJECT=os.environ.get("GCLOUD_PROJECT","")
assert re.fullmatch(r"127\.0\.0\.1:[0-9]+",HOST) and PROJECT=="demo-emergency-safety-rules","Local emulator only"
ROOT=f"http://{HOST}/v1/projects/{PROJECT}/databases/(default)/documents"
def enc(x):return base64.urlsafe_b64encode(json.dumps(x).encode()).rstrip(b"=").decode()
def token(uid):
    now=int(time.time())
    return enc({"alg":"none","typ":"JWT"})+"."+enc({"sub":uid,"user_id":uid,"uid":uid,"synthetic":True,"aud":PROJECT,"iss":f"https://securetoken.google.com/{PROJECT}","iat":now,"exp":now+3600,"firebase":{"sign_in_provider":"password"}})+"."
def val(x):
    if isinstance(x,bool):return {"booleanValue":x}
    if isinstance(x,list):return {"arrayValue":{"values":[val(v) for v in x]}}
    return {"stringValue":x}
def request(path,auth,method="GET",body=None):
    need=path.startswith("/") or path==":runQuery"
    assert need and not path.startswith("//")
    headers={"Content-Type":"application/json"}
    if auth:headers["Authorization"]="Bearer "+auth
    try:
        with urlopen(Request(ROOT+path,headers=headers,method=method,data=json.dumps(body).encode() if body is not None else None),timeout=12) as response:
            return response.status,json.load(response)
    except HTTPError as e:return e.code,{}
fixtures={
 "staff/synthetic-coach":{"role":"coach","status":"active","locationIds":["synthetic-host","synthetic-visitor"]},
 "staff/synthetic-outside":{"role":"coach","status":"active","locationIds":["synthetic-other"]},
 "athletes/F8_90001":{"uid":"F8_90001","locationId":"synthetic-host","coachUid":"synthetic-coach","coachIds":["synthetic-coach"],"authUid":"synthetic-athlete","parentUid":"synthetic-parent"},
 "athletes/F8_90002":{"uid":"F8_90002","locationId":"synthetic-visitor","coachUid":"synthetic-coach","coachIds":[],"authUid":"other-athlete"},
 "intakes/synthetic-intake":{"ownerUid":"synthetic-parent","locationId":"synthetic-host","approvedUid":"F8_90001","status":"approved","medical":"synthetic only"},
}
for path,data in fixtures.items():
    code,_=request("/"+path,"owner","PATCH",{"fields":{k:val(v) for k,v in data.items()}})
    assert code==200,(path,code)
checks=[]
def expect(path,uid,want,method="GET",body=None):
    code,_=request(path,token(uid) if uid else None,method,body)
    assert code==want,(path,uid,code,want)
    checks.append(code)
expect("/staff/synthetic-coach","synthetic-coach",200)
for uid in ("F8_90001","F8_90002"):
    expect("/athletes/"+uid,"synthetic-coach",200)
    expect("/athletes/"+uid,"synthetic-outside",403)
    expect("/athletes/"+uid,None,403)
for field,op,value in (("locationId","EQUAL","synthetic-host"),("locationId","EQUAL","synthetic-visitor"),("coachUid","EQUAL","synthetic-coach"),("coachIds","ARRAY_CONTAINS","synthetic-coach")):
    body={"structuredQuery":{"from":[{"collectionId":"athletes"}],"where":{"fieldFilter":{"field":{"fieldPath":field},"op":op,"value":val(value)}}}}
    expect(":runQuery","synthetic-coach",200,"POST",body)
    expect(":runQuery","synthetic-outside",403,"POST",body)
expect("/intakes/synthetic-intake","synthetic-parent",200)
for uid in ("synthetic-coach","synthetic-outside","synthetic-athlete",None):
    expect("/intakes/synthetic-intake",uid,403)
expect("/athletes/F8_90001","synthetic-coach",403,"PATCH",{"fields":{"medical":{"stringValue":"not allowed"}}})
expect("/intakes/synthetic-intake","synthetic-parent",403,"PATCH",{"fields":{"medical":{"stringValue":"not allowed"}}})
raw=Path(sys.argv[1]).read_bytes()
Path(sys.argv[2]).write_text(json.dumps({"status":"PASS_LOCAL_RULES","rulesSha256":hashlib.sha256(raw).hexdigest(),"checks":len(checks),"productionTouched":False},sort_keys=True)+"\n")
print(f"PASS {len(checks)} local production-rules access checks; no production records.")
