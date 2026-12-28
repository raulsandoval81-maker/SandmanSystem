"""Run direct-client deny checks against exact copied staging rules in a LOCAL emulator only."""
import base64,json,os,time,re
from urllib.request import Request,urlopen
from urllib.error import HTTPError
HOST=os.environ.get("FIRESTORE_EMULATOR_HOST","")
PROJECT=os.environ.get("GCLOUD_PROJECT","")
assert re.fullmatch(r"127\.0\.0\.1:[0-9]+",HOST) and PROJECT=="demo-competition-rules","Local-only rules emulator required"
ROOT=f"http://{HOST}/v1/projects/{PROJECT}/databases/(default)/documents"
def token(uid,role):
    def enc(x):return base64.urlsafe_b64encode(json.dumps(x,separators=(",",":")).encode()).rstrip(b"=").decode()
    now=int(time.time())
    return enc({"alg":"none","typ":"JWT"})+"."+enc({"sub":uid,"user_id":uid,"uid":uid,"role":role,"synthetic":True,
        "aud":PROJECT,"iss":"https://securetoken.google.com/"+PROJECT,"iat":now,"exp":now+3600,"firebase":{"sign_in_provider":"password"}})+"."
def request(path,auth,method="GET",body=None):
    headers={"Content-Type":"application/json"}
    if auth:headers["Authorization"]="Bearer "+auth
    try:
        with urlopen(Request(ROOT+"/"+path,headers=headers,method=method,data=None if body is None else json.dumps(body).encode()),timeout=10) as r:return r.status
    except HTTPError as e:return e.code
# Confirm the emulator accepts a signed-in client on an existing auth-only path.
for role in ("athlete","parent","coach","admin","management"):
    signed=token("fixture-"+role,role)
    assert request("practicePlans/fixture",signed)==404,(role,"auth-only control failed")
    assert request("competitionEventAttendance/fixture",signed)==403,(role,"read allowed")
    assert request("competitionEventAttendance/fixture",signed,"PATCH",{"fields":{"synthetic":{"booleanValue":True}}})==403,(role,"write allowed")
assert request("competitionEventAttendance/fixture",None)==403
assert request("competitionEventAttendance/fixture",None,"PATCH",{"fields":{"synthetic":{"booleanValue":True}}})==403
print("PASS exact active staging rules deny direct read/write for athlete, parent, coach, admin, management and signed-out clients")
