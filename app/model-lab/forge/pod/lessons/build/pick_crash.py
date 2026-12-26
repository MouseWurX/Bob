import sqlite3,collections as C,json
c=sqlite3.connect('arvo.db'); c.row_factory=sqlite3.Row; R=[dict(r) for r in c.execute("select * from arvo")]
cg={int(x.split(':')[1]) for x in json.load(open('cg_arvo.json'))}; full=json.load(open('cg.json'))
def names(o):
    if isinstance(o,str): return {o.lower()} if '/' in o else set()
    if isinstance(o,dict): return set().union(*[names(k)|names(v) for k,v in o.items()],set())
    return set().union(*map(names,o),set()) if isinstance(o,list) else set()
T=names(json.load(open('./bench/repos.json')))|names(json.load(open('./bench/repos_py.json')))
def repo(u): return '/'.join((u or '').lower().removesuffix('.git').rstrip('/').split('/')[-2:])
bp={x['project_name'].lower() for x in full}; cr={repo(x.get('project_main_repo')) for x in full}|{repo(r['repo_addr']) for r in R if r['project'].lower() in bp or r['localId'] in cg}
K=[r for r in R if r['project'].lower() not in bp and repo(r['repo_addr']) not in cr and not r['submodule_bug'] and repo(r['repo_addr']) not in T]
seen=set(); D=[]
for r in sorted(K,key=lambda r:(r['severity']!='High',r['sanitizer']=='msan',-r['localId'])):
    k=(repo(r['repo_addr']),r['fix_commit'])
    if k in seen: continue
    seen.add(k); D.append(r)
n=C.Counter((r['project'],repo(r['repo_addr'])) for r in D); print(len(R),len(T),len(K),len(D),len(n)); print('; '.join(f'{p} [{q}] {k}' for (p,q),k in n.most_common()))
json.dump(D,open('clean.json','w'))
