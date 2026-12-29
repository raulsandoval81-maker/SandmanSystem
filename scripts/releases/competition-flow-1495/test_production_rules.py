"""LOCAL only: prove actual copied production rules deny direct attendance access."""
import base64,hashlib,json,os,re,sys,time
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError
HOST=os.environ.get("FIRESTORE_EMULATOR_HOST","")
PROJECT=os.environ.get("GCLOUD_PROJECT","")
assert re.fullmatch(r"127\.0\.0\.1:[0-9]+",HOST) and PROJECT=="demo-competition-rules","Local-only emulator required"
ROOT=f"http://{HOST}/v1/projects/{PROJECT}/databases/(default)/documents"
def token(uid,role):
    def enc(x):return base64.urlsafe_b64encode(json.dumps(x,separators=(",",":")).encode()).rstrip(b"=").decode()
    now=int(time.time())
    return enc({"alg":"none","typ":"JWT"})+"."+enc({"sub":uid,"user_id":uid,"uid":uid,"role":role,"synthetic":True,
        "aud":PROJECT,"iss":"https://securetoken.google.com/"+PROJECT,"iat":now,"exp":now+3600,"firebase":{"sign_in_provider":"password"}})+"."
def call(path,auth,method="GET",body=None):
    headers={"Content-Type":"application/json"}
    if auth:headers["Authorization"]="Bearer "+auth
    try:
        with urlopen(Request(ROOT+"/"+path,headers=headers,method=method,data=None if body is None else json.dumps(body).encode()),timeout=10) as r:return r.status
    except HTTPError as e:return e.code
def doc(**fields):return {"fields":{k:{"stringValue":v} for k,v in fields.items()}}
private="competitionEventAttendance/emulator-fixture"
assert call(private,"owner","PATCH",doc(eventId="emulator-fixture"))==200
assert call(private,"owner")==200
assert call("practicePlans/emulator-fixture","owner","PATCH",doc(owner="synthetic-only"))==200
roles=("athlete","parent","coach","management","admin","outside-coach")
for role in ("coach","management","admin","outside-coach"):
    assert call("staff/fixture-"+role,"owner","PATCH",doc(role="coach" if role=="outside-coach" else role,status="active",locationId="lompoc" if role=="outside-coach" else "santa-ynez-valley"))==200
checks={}
for role in (*roles,"signed-out"):
    signed=None if role=="signed-out" else token("fixture-"+role,role)
    if signed:
        assert call("practicePlans/emulator-fixture",signed)==200,(role,"auth control")
    if role in ("coach","management","admin","outside-coach"):
        assert call("staff/fixture-"+role,signed)==200,(role,"staff control")
    statuses=[call(private,signed),call("competitionEventAttendance",signed),call("competitionEventAttendance/new-emulator-fixture",signed,"PATCH",doc(eventId="new")),call(private,signed,"PATCH",doc(eventId="changed")),call(private,signed,"DELETE")]
    assert statuses==[403]*5,(role,statuses)
    checks[role]=statuses
assert call(private,"owner")==200
proof={"status":"PASS_PRODUCTION_RULES_LOCAL_EMULATOR","rulesSha256":hashlib.sha256(Path(sys.argv[1]).read_bytes()).hexdigest(),"roles":checks,"productionTouched":False}
Path(sys.argv[2]).write_text(json.dumps(proof,sort_keys=True)+"\n")
print("PASS 35 direct client denials across seven identities; actual production rule bytes tested locally")
