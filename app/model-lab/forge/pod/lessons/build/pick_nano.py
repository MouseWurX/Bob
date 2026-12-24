"""pick_nano.py KIT_DATA RUNS OUT.json: the jobs of the first NemoChonk bug run. a: 64 that DeepSeek has done, same shares of languages; b: 24 of them again for the smaller file; c: 30 new ones.
KIT_DATA holds bug-N.jsonl; RUNS holds DeepSeek's finished parts as pN/buglessons-out"""
import collections, json, random, re, sys
K, RUNS, OUT = sys.argv[1:4]; rows = {}
for p in (1,2,3):
    for l in open(f'{K}/bug-{p}.jsonl'): r=json.loads(l); rows[r['id']]=r
D={}
for p in (1,2,3):
    for l in open(f'{RUNS}/p{p}/buglessons-out/answers.jsonl'): r=json.loads(l); D[r['id']]=r
print(len(rows),len(D),len(set(D)-set(rows)))
ready={}
for p in (1,2,3):
    for l in open(f'{RUNS}/p{p}/buglessons-out/writing.log'):
        m=re.match(r'ready (\S+) (\d+) s',l)
        if m: ready['bug-'+m[1]]=int(m[2])
slow=[i for i in D if D[i]['seconds']>1500 or ready.get(i,0)>1200]; print('slow',len(slow),[(i,D[i]['language'],D[i]['check']['passed'],round(D[i]['seconds']),ready.get(i)) for i in slow])
pool=[i for i in D if i in rows and i not in slow]; by=collections.defaultdict(list)
for i in sorted(pool): by[D[i]['language']].append(i)
R=random.Random(1224); N=64; a=[]
q={k:N*len(v)/len(pool) for k,v in by.items()}; n={k:int(x) for k,x in q.items()}
for k in sorted(q,key=lambda k:-(q[k]-n[k]))[:N-sum(n.values())]: n[k]+=1
for k,v in sorted(by.items()): a+=R.sample(v,n[k])
R.shuffle(a); b=a[:24]
print('a',len(a),n,'DeepSeek right',sum(D[i]['check']['passed'] for i in a),'of all',sum(D[i]['check']['passed'] for i in pool),len(pool)); print('b',collections.Counter(D[i]['language'] for i in b),sum(D[i]['check']['passed'] for i in b)); print('proof s',sorted(ready.get(i,0) for i in a)[::8])
J=[json.loads(l) for l in open(f'{K}/bug-15.jsonl')]; c=R.sample(J,30); print('c',collections.Counter(j['level'] for j in c))
n = len(a); mark = lambda j, i, n, **x: {**j, 'start': 'high', 'span': [i / n, (i + 1) / n], **x}
json.dump({'a': [mark(rows[i], k, n, **({'hold': True} if i in b else {})) for k, i in enumerate(a)], 'b': [mark(rows[i], k, 24) for k, i in enumerate(b)], 'c': [mark(j, k, 30) for k, j in enumerate(c)],
           'deepseek': {i: {k: D[i][k] for k in ('usd', 'written_tokens', 'chat_tokens', 'tool_calls', 'seconds', 'language')} | {'passed': D[i]['check']['passed']} for i in a}}, open(OUT, 'w'))
