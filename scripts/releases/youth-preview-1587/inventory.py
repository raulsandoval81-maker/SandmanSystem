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
    if stable.unordered_filters(row):out.append(('eventTrigger','eventFilters'))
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
    prefix=r.REGION+'/functions/'
    extra=(set(first)|set(second))-{prefix+n for n in names}
    status={k:'unexpected' for k in sorted(extra)}
    changes=[]
    verified={}
    for name,expected in sorted(names.items()):
        key=prefix+name
        if key not in first or key not in second:
            status[name]='missing'
            continue
        try:
            a=canonical(r,{key:first[key]},[name])[name]
            b=canonical(r,{key:second[key]},[name])[name]
        except (RuntimeError,TypeError,AttributeError,KeyError):
            status[name]='invalid_configuration'
            continue
        verified[name]=b
        if a!=b:
            changes.append(name)
            status[name]='unstable'
        elif r.digest(first[key])==expected:
            status[name]='exact'
        else:
            status[name]=historical(r,second[key],expected)
    unresolved=[n for n,v in status.items() if v not in ('exact','ordering_proven')]
    return {'count':len(names),'configurationDigests':verified,
            'canonicalDigest':None if unresolved else r.digest(verified),
            'unstableFunctions':changes,'historicalStatus':status,
            'unverifiedFunctions':unresolved,'qualified':not unresolved}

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
