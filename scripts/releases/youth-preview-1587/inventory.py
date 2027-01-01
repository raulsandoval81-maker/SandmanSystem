"""Order-independent, lossless proof of all 84 historical staging Functions.

Historical receipt #99 contains raw hashes, not raw configuration. Never
replace them with the hash of a newly observed configuration. If a raw hash
differs, accept only a permutation of explicitly unordered collections that
reproduces the historical digest exactly. Unknown changes fail closed.
"""
import copy, itertools, re
import stable_inventory as stable

MAX_VARIANTS=100000
PIN_SHA='d28a3c3bb418b30ac7eb92ce978e2d48d6ee7eefc4124d4ee367f10a0691f3b9'

def paths(row):
    # Nested versions must be permuted before their containing volumes.
    svc=row.get('serviceConfig',{})
    out=[]
    for i,volume in enumerate(svc.get('secretVolumes',[])):
        if 'versions' in volume:
            out.append(('serviceConfig','secretVolumes',i,'versions'))
    for key in ('secretEnvironmentVariables','secretVolumes'):
        if key in svc:out.append(('serviceConfig',key))
    if 'stateMessages' in row:out.append(('stateMessages',))
    return out

def parent(row,path):
    for k in path[:-1]:row=row[k]
    return row,path[-1]

def historical(r,row,expected,limit=MAX_VARIANTS):
    # Validate uniqueness/key shapes, even for an exact raw match.
    stable.function_configuration(row)
    if r.digest(row)==expected:return 'exact'
    candidate=copy.deepcopy(row)
    locations=paths(candidate)
    tried=0
    def variants(i):
        nonlocal tried
        if i==len(locations):
            tried+=1
            return r.digest(candidate)==expected
        obj,key=parent(candidate,locations[i])
        original=obj[key]
        try:
            for values in itertools.permutations(original):
                if tried>=limit:return False
                obj[key]=list(values)
                if variants(i+1):return True
            return False
        finally:obj[key]=original
    if variants(0):return 'ordering_proven'
    return 'search_limit' if tried>=limit else 'historical_mismatch'

def canonical(r,rows,names):
    expected={r.REGION+'/functions/'+n for n in names}
    r.need(set(rows)==expected,'Function names differ from #99')
    results={}
    for key,row in sorted(rows.items()):
        r.need(row.get('name')==key,'Wrong Function row identity')
        results[key.rsplit('/',1)[-1]]=r.digest(stable.function_configuration(row))
    return results

def qualify(r,first,second,pins):
    names=pins['perFunctionDigests']
    r.need(len(names)==84,'Expected 84 pinned Functions')
    a,b=canonical(r,first,names),canonical(r,second,names)
    changes=sorted(n for n in names if a[n]!=b[n])
    report={'count':len(names),'configurationDigests':b,'canonicalDigest':r.digest(b),
            'unstableFunctions':changes,'historicalStatus':{}}
    # Evaluate every function; report all blockers together instead of
    # failing on the first changed hash and repeating the same workflow.
    for name,expected in sorted(names.items()):
        key=r.REGION+'/functions/'+name
        # Any direct matching read proves historical bytes for the same
        # canonical row. Otherwise reconstruct only allowed orderings.
        if r.digest(first[key])==expected or r.digest(second[key])==expected:
            result='exact'
        elif name in changes:
            result='unstable'
        else:result=historical(r,second[key],expected)
        report['historicalStatus'][name]=result
    report['unverifiedFunctions']=[n for n,v in report['historicalStatus'].items() if v not in ('exact','ordering_proven')]
    report['qualified']=not changes and not report['unverifiedFunctions']
    return report

class Proof:
    def __init__(self,r,first,second,pins):
        self.r=r;self.names=pins['perFunctionDigests']
        self.report=qualify(r,first,second,pins)

    def verify(self,rows):
        self.r.need(self.report['qualified'],'Unqualified historical baseline')
        actual=canonical(self.r,rows,self.names)
        changed=sorted(n for n in actual if actual[n]!=self.report['configurationDigests'][n])
        self.r.need(not changed,'Function configuration drift: '+','.join(changed))
        return self.report['canonicalDigest']
