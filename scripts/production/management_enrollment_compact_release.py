"""Protected Hosting-only overlay of the five approved Management Enrollment presentation assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/management-enrollment-compact-production.yml"
APPROVAL = "APPROVE_MANAGEMENT_ENROLLMENT_FIVE_FILES"
TARGET = "e60bd49c1632274605181a6b694113ceaeb3a668"
PRIOR_VERSION = "sites/sandman-main/versions/ce5586a72172b83b"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {'/intake-management/index.html': ['0e47761439c20c39e9ce614a6a7329ef21d560de', '2e58c77ff9b0650bd4f35e221990546cee32e56d'], '/intake-management/enrollment-polish.css': ['fd4cd3870581fc0e740493f99dd4500d24adea77', 'bdb879c369ec71e7f81484fb0d8999c27cc5273b'], '/management/enrollment-flow/index.html': ['df5e99b06f50a12b677ff07e0c97f67f1da045f1', 'fd88fa81874fbe98ec8b89403ada62dfa9ed5cb6'], '/management/enrollment-flow/enrollment-flow.js': ['fa4395841669368f9c31c67a91fc81d63459c5a4', 'f10b095d2ad4f745672b43cef525c4b046f120e8'], '/management/enrollment-flow/enrollment-flow.css': ['b4631a376572385d027e5ac4110152d7ed9c1897', 'c4ca756f307c7046a6c22ca008ae883b8b9767ce']}
SOURCE_PINS = {'/intake-management/index.html': 'd8a50d5e9f2ffd44c4ef6e710b90fa06df457a45', '/intake-management/enrollment-polish.css': 'bdb879c369ec71e7f81484fb0d8999c27cc5273b', '/management/enrollment-flow/index.html': 'fd88fa81874fbe98ec8b89403ada62dfa9ed5cb6', '/management/enrollment-flow/enrollment-flow.js': '34007d3f17f9be1959924c1f86533fd80b5ab053', '/management/enrollment-flow/enrollment-flow.css': 'c4ca756f307c7046a6c22ca008ae883b8b9767ce'}
PRESERVE_LIVE = {'/intake-management/index.html': [('management.intake.js?v=completed-intake-receipt', 'management.intake.js?v=20261009-1')], '/management/enrollment-flow/enrollment-flow.js': [('import { historicalPaymentSummary } from "/management/shared/services/historical-payment-summary.js";\nimport { db, collection, getDocs, query, where } from "/assets/js/firebase-init.js";\nimport { requireManagement, managementLoginUrl } from "/management/shared/guards/management-guard.js";\nconst $=id=>document.getElementById(id);\nconst clean=v=>String(v??"").trim();\nconst upper=v=>clean(v).toUpperCase();\nconst money=v=>{const n=Number(v);return Number.isFinite(n)?new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n):"—"};\nconst cents=v=>money(Number(v)/100);\nconst ms=v=>{if(!v)return 0;if(typeof v?.toMillis==="function")return v.toMillis();const n=new Date(v).getTime();return Number.isFinite(n)?n:0};\nconst date=v=>{const n=ms(v);return n?new Date(n).toLocaleString():"—"};\nconst esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll(\'"\',"&quot;").replaceAll("\'","&#39;");\nconst requestedProposalId=clean(new URLSearchParams(window.location.search).get("proposalId"));\nlet context=null,records=[],selectedId=requestedProposalId||null,filter="ALL";\nfunction familyName(p){return clean(p.prospect?.familyName)||clean(p.prospect?.primaryContactName)||clean(p.lockedSnapshot?.prospect?.familyName)||clean(p.athletes?.[0]?.name)||clean(p.lockedSnapshot?.athletes?.[0]?.name)||clean(p.id)||"Enrollment"}\nfunction athleteNames(p){const a=Array.isArray(p.lockedSnapshot?.athletes)?p.lockedSnapshot.athletes:Array.isArray(p.athletes)?p.athletes:[];return a.map(x=>clean(x?.name)).filter(Boolean).join(", ")||"Athlete not yet listed"}\nfunction findIntake(list,id){return list.filter(x=>clean(x.proposalId)===id).sort((a,b)=>ms(b.updatedAt||b.createdAt)-ms(a.updatedAt||a.createdAt))[0]||null}\nasync function scoped(name){if(context.isSystemAdmin){const s=await getDocs(collection(db,name));return s.docs.map(d=>({id:d.id,...d.data()}))}const ids=context.scope?.locationIds||[];const out=new Map();for(let i=0;i<ids.length;i+=10){const chunk=ids.slice(i,i+10);if(!chunk.length)continue;const s=await getDocs(query(collection(db,name),where("locationId","in",chunk)));s.docs.forEach(d=>out.set(d.id,{id:d.id,...d.data()}))}return [...out.values()]}\nimport { enrollmentStage } from "./enrollment-stage.js";\nconst stage=enrollmentStage;\nfunction build(proposals,intakes){return proposals.map(p=>{const id=clean(p.proposalId||p.id),i=findIntake(intakes,id),s=stage(p,i);if(s.key==="CLOSED")return null;const ledger=historicalPaymentSummary(p),cash=ledger?ledger.totalReceivedCents:Number(p.cashPrepayment?.amountCents||0),fee=p.cashPrepayment?.annualEnrollmentFee,legacyKnown=typeof p.cashPrepayment?.enrollmentFeePaid==="boolean",known=Boolean(ledger)||Number.isInteger(Number(fee?.outstandingCents))||legacyKnown,balance=ledger?ledger.enrollmentRemainingCents:Number.isInteger(Number(fee?.outstandingCents))?Number(fee.outstandingCents):(legacyKnown&&!p.cashPrepayment.enrollmentFeePaid?3000:0);return {id,proposal:p,intake:i,stage:s,name:familyName(p),athletes:athleteNames(p),location:clean(p.locationName||p.locationId)||"—",cash,ledgerType:ledger?"historical":"prepaid",feeKnown:known,feePaid:known?balance===0:null,feeBalanceCents:balance,updated:p.updatedAt||p.paidAt||i?.updatedAt||p.createdAt}}).filter(Boolean)}\nfunction steps(r){const p=r.proposal,i=r.intake,paid=upper(p.status)==="PAID",handoff=Boolean(i)||Boolean(p.enrollmentHandoff?.tokenHash),submitted=["SUBMITTED","APPROVED"].includes(upper(i?.status)),active=upper(i?.status)==="APPROVED"&&Boolean(clean(i?.approvedUid));return [["Proposal","Proposal is in the controlled enrollment pipeline.",true],["Payment",paid?"Payment recorded.":"Payment is not complete.",paid],["Enrollment handoff",handoff?"Digital enrollment handoff exists.":"Enrollment handoff still needs to be issued.",handoff],["Intake",submitted?"Intake status: "+upper(i?.status)+".":"Intake has not been submitted.",submitted],["Activation",active?"Verified activated athlete UID recorded.":"Athlete activation requires an approved Intake and athlete UID.",active]].map(x=>({label:x[0],desc:x[1],done:x[2]}))}\nasync function history(id){const s=await getDocs(collection(db,"proposals",id,"history"));return s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>ms(b.createdAt||b.occurredAt||b.correctedAt)-ms(a.createdAt||a.occurredAt||a.correctedAt)).slice(0,20)}\nfunction counts(){["ALL","PAYMENT","ENROLLMENT","INTAKE","ACTIVATION"].forEach((k,i)=>$(["countAll","countPayment","countEnrollment","countIntake","countActivation"][i]).textContent=records.filter(r=>k==="ALL"||r.stage.key===k).length)}\nfunction visible(){const q=clean($("flowSearch").value).toLowerCase();return records.filter(r=>filter==="ALL"||r.stage.key===filter).filter(r=>!q||[r.name,r.athletes,r.location,r.id,r.stage.label,r.stage.next].join(" ").toLowerCase().includes(q)).sort((a,b)=>ms(b.updated)-ms(a.updated))}\nfunction renderList(){const a=visible();$("flowVisibleCount").textContent=a.length+" "+(a.length===1?"record":"records");$("flowList").innerHTML=a.length?a.map(r=>"<article class=\\"flow-card "+(selectedId===r.id?"is-selected":"")+"\\" data-id=\\""+esc(r.id)+"\\"><div class=\\"flow-card-top\\"><div><strong>"+esc(r.name)+"</strong><small>"+esc(r.athletes)+" · "+esc(r.location)+"</small></div><span class=\\"flow-badge\\">"+esc(r.stage.label)+"</span></div><div class=\\"flow-next\\">Next: <strong>"+esc(r.stage.next)+"</strong></div></article>").join(""):"<div class=\\"flow-empty\\">No active enrollment cases in this view.</div>"}\n', 'import { db, collection, getDocs, query, where } from "/assets/js/firebase-init.js";\nimport { requireManagement, managementLoginUrl } from "/management/shared/guards/management-guard.js";\nconst $=id=>document.getElementById(id);\nconst clean=v=>String(v??"").trim();\nconst upper=v=>clean(v).toUpperCase();\nconst money=v=>{const n=Number(v);return Number.isFinite(n)?new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n):"—"};\nconst cents=v=>money(Number(v)/100);\nconst ms=v=>{if(!v)return 0;if(typeof v?.toMillis==="function")return v.toMillis();const n=new Date(v).getTime();return Number.isFinite(n)?n:0};\nconst date=v=>{const n=ms(v);return n?new Date(n).toLocaleString():"—"};\nconst esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll(\'"\',"&quot;").replaceAll("\'","&#39;");\nlet context=null,records=[],selectedId=null,filter="ALL";\nfunction familyName(p){return clean(p.prospect?.familyName)||clean(p.prospect?.primaryContactName)||clean(p.lockedSnapshot?.prospect?.familyName)||clean(p.athletes?.[0]?.name)||clean(p.lockedSnapshot?.athletes?.[0]?.name)||clean(p.id)||"Enrollment"}\nfunction athleteNames(p){const a=Array.isArray(p.lockedSnapshot?.athletes)?p.lockedSnapshot.athletes:Array.isArray(p.athletes)?p.athletes:[];return a.map(x=>clean(x?.name)).filter(Boolean).join(", ")||"Athlete not yet listed"}\nfunction findIntake(list,id){return list.filter(x=>clean(x.proposalId)===id).sort((a,b)=>ms(b.updatedAt||b.createdAt)-ms(a.updatedAt||a.createdAt))[0]||null}\nasync function scoped(name){if(context.isSystemAdmin){const s=await getDocs(collection(db,name));return s.docs.map(d=>({id:d.id,...d.data()}))}const ids=context.scope?.locationIds||[];const out=new Map();for(let i=0;i<ids.length;i+=10){const chunk=ids.slice(i,i+10);if(!chunk.length)continue;const s=await getDocs(query(collection(db,name),where("locationId","in",chunk)));s.docs.forEach(d=>out.set(d.id,{id:d.id,...d.data()}))}return [...out.values()]}\nfunction stage(p,i){const ps=upper(p.status),bs=upper(p.billingFollowUpStatus),is=upper(i?.status);if(["VOID","CLOSED"].includes(ps))return {key:"CLOSED",label:"Closed",next:"No action"};if(ps==="READY_FOR_CHECKOUT")return {key:"PAYMENT",label:"Awaiting checkout",next:"Complete Review & Confirm / payment"};if(["CHECKOUT_CREATED","PAYMENT_PENDING"].includes(ps))return {key:"PAYMENT",label:"Payment pending",next:"Wait for payment"};if(bs==="AUTOPAY_SETUP_REQUIRED"&&clean(p.paymentMethod)==="cash_prepaid")return {key:"PAYMENT",label:"Cash prepaid",next:"Send Stripe autopay setup"};if(ps==="PAID"){if(is==="APPROVED")return {key:"ACTIVATION",label:"Intake approved",next:"Complete athlete activation"};if(["SUBMITTED","REVIEW"].includes(is))return {key:"INTAKE",label:"Intake submitted",next:"Management review"};if(is)return {key:"INTAKE",label:"Intake in progress",next:"Complete intake handoff"};return {key:"ENROLLMENT",label:"Paid / enrollment handoff",next:"Issue or send digital intake"}}return {key:"ENROLLMENT",label:ps||"Enrollment",next:"Review case"}}\nfunction build(proposals,intakes){return proposals.map(p=>{const id=clean(p.proposalId||p.id),i=findIntake(intakes,id),s=stage(p,i);if(s.key==="CLOSED")return null;const cash=Number(p.cashPrepayment?.amountCents||0),known=typeof p.cashPrepayment?.enrollmentFeePaid==="boolean";return {id,proposal:p,intake:i,stage:s,name:familyName(p),athletes:athleteNames(p),location:clean(p.locationName||p.locationId)||"—",cash,feeKnown:known,feePaid:known?p.cashPrepayment.enrollmentFeePaid:null,updated:p.updatedAt||p.paidAt||i?.updatedAt||p.createdAt}}).filter(Boolean)}\nfunction steps(r){const p=r.proposal,i=r.intake,paid=upper(p.status)==="PAID",handoff=Boolean(i)||Boolean(p.enrollmentHandoff?.tokenHash),submitted=["SUBMITTED","APPROVED"].includes(upper(i?.status)),active=upper(i?.status)==="APPROVED";return [["Proposal","Proposal is in the controlled enrollment pipeline.",true],["Payment",paid?"Payment recorded.":"Payment is not complete.",paid],["Enrollment handoff",handoff?"Digital enrollment handoff exists.":"Enrollment handoff still needs to be issued.",handoff],["Intake",submitted?"Intake status: "+upper(i?.status)+".":"Intake has not been submitted.",submitted],["Activation",active?"Management-approved activation state recorded.":"Athlete is not yet shown as activation-complete.",active]].map(x=>({label:x[0],desc:x[1],done:x[2]}))}\nasync function history(id){const s=await getDocs(collection(db,"proposals",id,"history"));return s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>ms(b.createdAt||b.occurredAt)-ms(a.createdAt||a.occurredAt)).slice(0,20)}\nfunction counts(){["ALL","PAYMENT","ENROLLMENT","INTAKE","ACTIVATION"].forEach((k,i)=>$(["countAll","countPayment","countEnrollment","countIntake","countActivation"][i]).textContent=records.filter(r=>k==="ALL"||r.stage.key===k).length)}\nfunction visible(){const q=clean($("flowSearch").value).toLowerCase();return records.filter(r=>filter==="ALL"||r.stage.key===filter).filter(r=>!q||[r.name,r.athletes,r.location,r.id,r.stage.label,r.stage.next].join(" ").toLowerCase().includes(q)).sort((a,b)=>ms(b.updated)-ms(a.updated))}\nfunction renderList(){const a=visible();$("flowVisibleCount").textContent=a.length+" "+(a.length===1?"record":"records");$("flowList").innerHTML=a.length?a.map(r=>"<article class=\\"flow-card "+(selectedId===r.id?"is-selected":"")+"\\" data-id=\\""+esc(r.id)+"\\"><div class=\\"flow-card-top\\"><div><strong>"+esc(r.name)+"</strong><small>"+esc(r.athletes)+" · "+esc(r.location)+"</small></div><span class=\\"flow-badge\\">"+esc(r.stage.label)+"</span></div><div class=\\"flow-next\\">Next: <strong>"+esc(r.stage.next)+"</strong></div></article>").join(""):"<div class=\\"flow-empty\\">No active enrollment cases in this view.</div>"}\n'), ('\n$("flowList").addEventListener("click",e=>{const card=e.target.closest("[data-id]");if(!card)return;selectedId=card.dataset.id;renderList();void renderDetail(records.find(r=>r.id===selectedId))});\ndocument.querySelectorAll("[data-filter]").forEach(b=>b.addEventListener("click",()=>{filter=b.dataset.filter;document.querySelectorAll("[data-filter]").forEach(x=>x.classList.toggle("is-active",x===b));renderList()}));\n$("flowSearch").addEventListener("input",renderList);$("refreshFlow").addEventListener("click",()=>void load());\nasync function load(){$("refreshFlow").disabled=true;$("flowStatus").textContent="Loading enrollment flow…";try{context=await requireManagement();const [p,i]=await Promise.all([scoped("proposals"),scoped("intakes")]);records=build(p,i);if(selectedId&&!records.some(r=>r.id===selectedId))selectedId=null;if(selectedId){filter="ALL";$("flowSearch").value=selectedId;document.querySelectorAll("[data-filter]").forEach(b=>b.classList.toggle("is-active",b.dataset.filter==="ALL"));}counts();renderList();if(selectedId)await renderDetail(records.find(r=>r.id===selectedId)||null);$("flowStatus").textContent=records.length+" active enrollment cases loaded."}catch(e){console.error("[enrollment-flow]",e);records=[];counts();renderList();$("flowStatus").textContent="Unable to load Enrollment Flow. Check Management access and Firestore permissions.";$("flowStatus").classList.add("is-error");if(e?.code==="unauthenticated")window.location.href=managementLoginUrl()}finally{$("refreshFlow").disabled=false}}\nvoid load();\n', '\n$("flowList").addEventListener("click",e=>{const card=e.target.closest("[data-id]");if(!card)return;selectedId=card.dataset.id;renderList();void renderDetail(records.find(r=>r.id===selectedId))});\ndocument.querySelectorAll("[data-filter]").forEach(b=>b.addEventListener("click",()=>{filter=b.dataset.filter;document.querySelectorAll("[data-filter]").forEach(x=>x.classList.toggle("is-active",x===b));renderList()}));\n$("flowSearch").addEventListener("input",renderList);$("refreshFlow").addEventListener("click",()=>void load());\nasync function load(){$("refreshFlow").disabled=true;$("flowStatus").textContent="Loading enrollment flow…";try{context=await requireManagement();const [p,i]=await Promise.all([scoped("proposals"),scoped("intakes")]);records=build(p,i);counts();renderList();if(selectedId)await renderDetail(records.find(r=>r.id===selectedId)||null);$("flowStatus").textContent=records.length+" active enrollment cases loaded."}catch(e){console.error("[enrollment-flow]",e);records=[];counts();renderList();$("flowStatus").textContent="Unable to load Enrollment Flow. Check Management access and Firestore permissions.";$("flowStatus").classList.add("is-error");if(e?.code==="unauthenticated")window.location.href=managementLoginUrl()}finally{$("refreshFlow").disabled=false}}\nvoid load();'), ('const fee=r.feeKnown?(r.feePaid?"Paid":"Outstanding"):"Not recorded",balance=r.feeKnown?cents(r.feeBalanceCents):"—";', 'const fee=r.feeKnown?(r.feePaid?"Paid":"Unpaid"):"Not recorded",balance=r.feeKnown&&!r.feePaid?"$30":"$0";'), ('class=\\"flow-actions\\"><a class=\\"button button-secondary\\" href=\\"/management/billing/?proposalId="+encodeURIComponent(r.id)+"\\">Open Billing</a><a class=\\"button button-secondary\\" href=\\"/intake-management/?proposalId="+encodeURIComponent(r.id)+"\\">Open Enrollment</a><a class=\\"button button-secondary\\" href=\\"/connect/proposals/?proposalId="+encodeURIComponent(r.id)+"\\">Open Proposals</a></div>', 'class=\\"flow-actions\\"><a class=\\"button button-secondary\\" href=\\"/management/billing/\\">Open Billing</a><a class=\\"button button-secondary\\" href=\\"/intake-management/\\">Open Enrollment</a><a class=\\"button button-secondary\\" href=\\"/connect/proposals/\\">Open Proposals</a></div>'), ('<div class=\\"flow-finance\\"><div class=\\"flow-metric\\"><span>"+(r.ledgerType==="historical"?"Historical payments received":"Payment")+"</span><strong>"+(r.cash?esc(cents(r.cash)):(upper(r.proposal.status)==="PAID"?"Paid":"Pending"))+"</strong></div><div class=\\"flow-metric\\"><span>Enrollment fee</span><strong>"+esc(fee)+"</strong></div><div class=\\"flow-metric\\"><span>Balance</span><strong>"+esc(balance)+"</strong></div></div>"+(r.feeBalanceCents>0?"<div class=\\"flow-alert\\"><strong>Balance to resolve:</strong> Annual enrollment fee has an outstanding balance.</div>":"")+"', '<div class=\\"flow-finance\\"><div class=\\"flow-metric\\"><span>Payment</span><strong>"+(r.cash?esc(cents(r.cash)):(upper(r.proposal.status)==="PAID"?"Paid":"Pending"))+"</strong></div><div class=\\"flow-metric\\"><span>Enrollment fee</span><strong>"+esc(fee)+"</strong></div><div class=\\"flow-metric\\"><span>Balance</span><strong>"+esc(balance)+"</strong></div></div>"+(balance!=="$0"?"<div class=\\"flow-alert\\"><strong>Balance to resolve:</strong> Annual enrollment fee is marked unpaid.</div>":"")+"'), ('date(x.createdAt||x.occurredAt||x.correctedAt)', 'date(x.createdAt||x.occurredAt)')]}
JOURNAL = Path("management-enrollment-compact-production.jsonl")
CAP = 3_000_000
require = read.require

def log(stage, **data):
    line = json.dumps({"stage":stage, **data}, sort_keys=True)
    with JOURNAL.open("a") as out:
        out.write(line + "\n")
    print(line, flush=True)

def git_blob(raw):
    return hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()

def guard(env):
    expected = {"GITHUB_ACTOR": REPO.split("/")[0], "GITHUB_REPOSITORY": REPO,
                "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_RUN_ATTEMPT": "1", "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
                "CONFIRM_PROJECT": PROJECT, "RELEASE_APPROVAL": APPROVAL}
    head = env.get("GITHUB_SHA","")
    require(re.fullmatch("[a-f0-9]{40}",head) and head == env.get("CONFIRM_HEAD")
            and all(env.get(k) == v for k,v in expected.items()), "Exact protected approval required")

def candidate(root):
    head = subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
    require(head == TARGET, "Wrong approved immutable Management Enrollment source")
    assets = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == SOURCE_PINS[p] for p,raw in assets.items()),
            "Candidate bytes differ from reviewed five files")
    return assets

def preserved_overlay(source):
    # Exact reviewed source; preserve live Enrollment script URL and live Enrollment Flow behavior.
    # Every other live Hosting path remains byte-for-byte untouched.
    require(set(source)==set(PATHS) and all(git_blob(raw)==SOURCE_PINS[p] for p,raw in source.items()),
            "Unreviewed source for Management Enrollment overlay")
    result = dict(source)
    for p, pairs in PRESERVE_LIVE.items():
        for old, new in pairs:
            old, new = old.encode(), new.encode()
            require(result[p].count(old)==1, "Preservation hunk drift: "+p)
            result[p] = result[p].replace(old,new)
    require(all(git_blob(raw)==PATHS[p][1] for p,raw in result.items()), "Unexpected release overlay bytes")
    return result

def verify_live_presentation(assets):
    # This release deliberately does not activate repo-only enrollment-stage,
    # historical payment, or proposal selection logic.
    js=assets["/management/enrollment-flow/enrollment-flow.js"]
    html=assets["/intake-management/index.html"]
    require(b'enrollment-stage.js' not in js and b'historicalPaymentSummary' not in js
            and b'requestedProposalId' not in js, "Unapproved Enrollment Flow dependency")
    require(b'management.intake.js?v=20261009-1' in html
            and b'completed-intake-receipt' not in html, "Live intake module reference changed")
    for path in (b'/management/billing/',b'/intake-management/',b'/connect/proposals/'):
        require(b'href='+bytes([92,34])+path+bytes([92,34]) in js, "Missing existing workspace link")
    require(b'flow-current-stage' in js and b'flow-history-disclosure' in js
            and b'const historyPanel=$("flowHistory")' in js, "Missing reviewed presentation")
    subprocess.run(["node","--input-type=module","--check"],input=js,check=True)
    print("PASS_LIVE_WORKFLOW_PRESENTATION_OVERLAY")

def verify_main_assets(root, assets):
    require(all((root/"public"/p.lstrip("/")).read_bytes() == raw for p,raw in assets.items()),
            "Main does not contain the exact reviewed files")

def current_main():
    req = Request(f"https://api.github.com/repos/{REPO}/git/ref/heads/main",
                  headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"]})
    with build_opener(read.NoRedirect()).open(req,timeout=25) as res:
        sha = json.load(res)["object"]["sha"]
    require(sha == os.environ["CONFIRM_HEAD"],"Main advanced after dispatch")

def live_bytes(origin,path):
    require(origin in ORIGINS and path in PATHS,"Unapproved asset read")
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    req = Request(origin + served_path + "?" + urlencode({"managementenrollment":time.time_ns()}),
                  headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(read.NoRedirect()).open(req,timeout=35) as res:
        raw = res.read(CAP+1)
        require(0 < len(raw) <= CAP,"Unexpected live asset size")
        return raw

def verify_public_baseline():
    for path,(baseline,_) in PATHS.items():
        for origin in ORIGINS:
            try:
                actual = git_blob(live_bytes(origin,path))
            except HTTPError as error:
                if error.code == 404 and baseline is None:
                    continue
                raise
            require(actual == baseline, f"Live baseline drift {origin}{path} {actual}")

def overlay(inventory, assets):
    require(len(PATHS)==5 and set(assets)==set(PATHS),"Unsafe release scope")
    require(all((p in inventory)==(old is not None) for p,(old,_) in PATHS.items()),
            "Existing/new asset inventory mismatch")
    require(all(git_blob(raw)==PATHS[p][1] for p,raw in assets.items()),"Unreviewed asset")
    updated, uploads = dict(inventory), {}
    for p,raw in assets.items():
        compressed = gzip.compress(raw,compresslevel=9,mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[p] = digest
        uploads[digest] = compressed
    require(set(inventory)<=set(updated) and {p for p in updated if updated[p]!=inventory.get(p)}==set(PATHS),
            "Expected exactly five changes and zero deletions")
    return updated,uploads

def baseline(token):
    current_main()
    read.project_identity(token)
    prior = host.latest(token)
    require(prior[1] == PRIOR_VERSION,"Live Hosting version differs from last verified release")
    permissions = {"firebasehosting.sites.get","firebasehosting.sites.update"}
    granted = read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(permissions))
    require(permissions<=set(granted.get("permissions",[])),"Existing Hosting identity lacks permissions")
    version = read.request(token,read.HOST+PRIOR_VERSION)
    config = version.get("config")
    require(version.get("name")==PRIOR_VERSION and version.get("status")=="FINALIZED"
            and isinstance(config,dict) and read.digest(config)==CONFIG,"Rollback/config drift")
    inventory = host.inventory(token,PRIOR_VERSION)
    require(len(inventory)==int(version["fileCount"]),"Rollback file count mismatch")
    verify_public_baseline()
    require(host.latest(token)==prior,"Hosting changed during baseline verification")
    log("ROLLBACK_VERIFIED",release=prior[0],version=PRIOR_VERSION,inventory=read.digest(inventory),config=CONFIG)
    return prior,config,inventory

def stage(token,prior,config,updated,uploads):
    require(host.latest(token)==prior,"Hosting changed before staging")
    version = host.post_host(token,host.SITE+"/versions",{"config":config})["name"]
    require(host.VERSION_PATTERN.fullmatch(version) and version!=PRIOR_VERSION,"Unexpected inactive version")
    log("INACTIVE_HOSTING_CANDIDATE",version=version,rollback=PRIOR_VERSION)
    entries,needed=sorted(updated.items()),set()
    for i in range(0,len(entries),900):
        response=host.post_host(token,version+":populateFiles",{"files":dict(entries[i:i+900])})
        missing=set(response.get("uploadRequiredHashes",[]))
        require(missing<=set(uploads) and (not missing or response.get("uploadUrl")==host.UPLOAD+version+"/files"),
                "Hosting requested an unrelated upload")
        needed.update(missing)
    for digest in sorted(needed):
        host.upload(token,version,digest,uploads[digest])
    final=host.post_host(token,version+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    require(final.get("name")==version and final.get("status")=="FINALIZED" and final.get("config")==config
            and host.inventory(token,version)==updated,"Inactive candidate mismatch")
    return version

def release(token,assets):
    prior,config,inventory=baseline(token)
    updated,uploads=overlay(inventory,assets)
    current_main()
    version=stage(token,prior,config,updated,uploads)
    require(host.latest(token)==prior and host.inventory(token,PRIOR_VERSION)==inventory
            and read.request(token,read.HOST+PRIOR_VERSION).get("config")==config,"Rollback drift before publish")
    verify_public_baseline()
    current_main()
    require(host.latest(token)==prior,"Hosting changed before publish")
    log("HOSTING_PROMOTION_ATTEMPT",version=version,rollback=PRIOR_VERSION)
    result=host.post_host(token,host.CHANNEL+"/releases?"+urlencode({"versionName":version}),{})
    receipt,published=host.live_identity(result)
    require(published==version,"Wrong published version")
    log("RELEASE_RETURNED",release=receipt,version=version,rollback=PRIOR_VERSION)
    host.reconcile(token,prior,receipt,version)
    for i in range(6):
        require(host.latest(token)==(receipt,version),"Unexpected Hosting advance")
        try:
            if all(live_bytes(origin,p)==raw for p,raw in assets.items() for origin in ORIGINS):
                break
        except (HTTPError,RuntimeError):
            if i==5: raise
        if i<5: time.sleep(4)
    else:
        raise RuntimeError("Published bytes not confirmed on both origins")
    require(host.inventory(token,version)==updated and host.inventory(token,PRIOR_VERSION)==inventory
            and read.request(token,read.HOST+version)["config"]==config
            and host.latest(token)==(receipt,version),"Post-release inventory/config drift")
    log("PASS_LIVE_MANAGEMENT_ENROLLMENT_COMPACT",release=receipt,version=version,rollback=PRIOR_VERSION,
        paths=sorted(PATHS),writes=5,deletions=0,functionsChanged=0,recordWrites=0)

def selftest():
    import unittest
    from unittest.mock import patch
    mod=sys.modules[__name__]
    class Cases(unittest.TestCase):
        def test_guard(self):
            env={"GITHUB_ACTOR":REPO.split("/")[0],"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main",
                 "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":f"{REPO}/{WORKFLOW}@refs/heads/main",
                 "CONFIRM_PROJECT":PROJECT,"RELEASE_APPROVAL":APPROVAL,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
            guard(env)
            for k in env:
                with self.subTest(k=k),self.assertRaises(RuntimeError): guard({**env,k:"wrong"})
        def test_overlay(self):
            assets={p:p.encode() for p in PATHS}
            pins={p:(old,git_blob(assets[p])) for p,(old,_) in PATHS.items()}
            before={p:"0"*64 for p,(old,_) in pins.items() if old} | {"/bulletin":"1"*64}
            with patch.object(mod,"PATHS",pins):
                after,uploads=overlay(before,assets)
                self.assertEqual(after["/bulletin"],before["/bulletin"])
                self.assertEqual(set(after),set(before)|set(pins))
                self.assertEqual({gzip.decompress(v) for v in uploads.values()},set(assets.values()))
                for p,(old,_) in pins.items():
                    bad=dict(before)
                    if old: bad.pop(p)
                    else: bad[p]="0"*64
                    with self.assertRaises(RuntimeError): overlay(bad,assets)
                with self.assertRaises(RuntimeError): overlay(before,{**assets,"/extra":b"x"})
                with self.assertRaises(RuntimeError): overlay(before,{**assets,next(iter(assets)):b"tamper"})
        def test_public_baseline(self):
            missing=HTTPError("",404,"",{},None)
            with patch.object(mod,"PATHS",{"/new":(None,"x")}),patch.object(mod,"live_bytes",side_effect=missing):
                verify_public_baseline()
            with patch.object(mod,"PATHS",{"/new":(None,"x")}),patch.object(mod,"live_bytes",return_value=b"bad"):
                with self.assertRaises(RuntimeError): verify_public_baseline()
        def test_no_write_on_preflight_failure(self):
            with patch.object(mod,"baseline",side_effect=RuntimeError("stop")),patch.object(host,"post_host") as write:
                with self.assertRaises(RuntimeError): release("fixture",{})
                write.assert_not_called()
        def test_hosting_move_blocks_stage(self):
            with patch.object(host,"latest",return_value=("different",PRIOR_VERSION)),patch.object(host,"post_host") as write:
                with self.assertRaises(RuntimeError): stage("fixture",("original",PRIOR_VERSION),{}, {},{})
                write.assert_not_called()
        def test_unrelated_upload_blocked(self):
            v=host.SITE+"/versions/fixture"
            prior=("old",PRIOR_VERSION)
            with patch.object(host,"latest",return_value=prior),patch.object(host,"post_host",side_effect=[{"name":v},{"uploadRequiredHashes":["unrelated"]}]) as write,patch.object(host,"upload") as upload,patch.object(mod,"log"):
                with self.assertRaises(RuntimeError): stage("fixture",prior,{}, {"/same":"0"*64},{})
                self.assertEqual(write.call_count,2)
                upload.assert_not_called()
        def test_preservation_fails_closed(self):
            with self.assertRaises(RuntimeError): preserved_overlay({})
            with patch.object(mod,"SOURCE_PINS",{"/x":git_blob(b"expected")}),patch.object(mod,"PATHS",{"/x":("old",git_blob(b"other"))}),patch.object(mod,"PRESERVE_LIVE",{"/x":[("missing","replacement")]}):
                with self.assertRaises(RuntimeError): preserved_overlay({"/x":b"expected"})
            with patch.object(mod,"SOURCE_PINS",{"/x":git_blob(b"expected")}),patch.object(mod,"PATHS",{"/x":("old",git_blob(b"kept"))}),patch.object(mod,"PRESERVE_LIVE",{"/x":[("expected","kept")]}):
                self.assertEqual(preserved_overlay({"/x":b"expected"}),{"/x":b"kept"})
            with patch.object(mod,"SOURCE_PINS",{"/x":git_blob(b"expected")}),patch.object(mod,"PATHS",{"/x":("old",git_blob(b"wrong"))}),patch.object(mod,"PRESERVE_LIVE",{"/x":[("expected","kept")]}):
                with self.assertRaises(RuntimeError): preserved_overlay({"/x":b"expected"})
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Cases))
    require(result.wasSuccessful(),"Offline checks failed")

def main():
    if sys.argv[1:]==["selftest"]: return selftest()
    require(len(sys.argv)==3 and sys.argv[1] in {"verify","protected"},"Unknown mode")
    assets=candidate(Path(sys.argv[2]))
    verify_main_assets(Path.cwd(),assets)
    assets=preserved_overlay(assets)
    verify_live_presentation(assets)
    if sys.argv[1]=="verify":
        print("PASS_EXACT_FIVE_MANAGEMENT_ENROLLMENT_ASSETS")
        return
    guard(os.environ)
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: release(token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()

