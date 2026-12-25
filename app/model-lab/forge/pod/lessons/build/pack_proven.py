#!/usr/bin/env python3
"""pack_proven.py PROVEN.jsonl JOBS.jsonl TASKS OUT.jsonl OUTTASKS [--per N] [--skip IDS]: jobs that prove.py has proven, packed for the writing kit. The languages take turns, one project after
another, so that every hour of a rented machine brings some of each. JOBS and TASKS are pack_hist.py's, several of each with commas between."""
import argparse, collections, json, os, re, shutil
A = argparse.ArgumentParser(); [A.add_argument(x) for x in ('proven', 'jobs', 'tasks', 'out', 'outtasks')]; A.add_argument('--per', type=int, default=40); A.add_argument('--skip', default=''); A.add_argument('--start', default='low'); A.add_argument('--own', nargs='*', default=[]); A.add_argument('--gold', nargs='*', default=[]); A.add_argument('--apart', required=True, help='projects kept back for a held-out test, one owner/name a line or in the second column of a table; no lesson may come from them. /dev/null if there are none'); a = A.parse_args()
APART = {w.lower() for l in open(a.apart, encoding='utf-8') for w in l.split() if re.fullmatch(r'[\w.-]+/[\w.-]+', w)}
plus = lambda t: frozenset(re.sub(r'\s+', '', l[1:]) for l in t.splitlines() if l[:1] == '+' and l[:3] != '+++' and len(l.strip()) > 8)
HAD = {plus(open(f, encoding='utf-8', errors='replace').read()) for f in a.gold} - {frozenset()}   # a fix that a lesson was written for already, whatever its job was called
def strings(x):
    if isinstance(x, str): yield x
    elif isinstance(x, dict): yield from (s for v in x.values() for s in strings(v))
    elif isinstance(x, list): yield from (s for v in x for s in strings(v))
def grams(t, n=9): w = re.findall(r'[a-z0-9]+', t.lower()); return {' '.join(w[i:i + n]) for i in range(len(w) - n + 1)}
OWN = set().union(*[grams(s) for f in a.own for l in open(f, encoding='utf-8') for s in strings(json.loads(l))]) if a.own else set(); out_ = collections.Counter()   # our own held-out jobs: anything like them stays out
P = [json.loads(l) for l in open(a.proven, encoding='utf-8')]; J = [{**json.loads(l), '_dir': d} for f, d in zip(a.jobs.split(','), a.tasks.split(','), strict=True) for l in open(f, encoding='utf-8')]; H = {j['key']: j for j in J if j.get('hist')}; Q = {j['image']: j for j in J if j.get('plant')}; KEYS = {}; skip = set(open(a.skip).read().split()) if a.skip else set(); G = {}
for x in P:
    if x['repo'].lower() in APART: out_['kept back for a held-out test'] += 1; continue
    if 'bug-' + x['key'] in skip or x['key'] in {y['key'] for y in G.get(x['image'], [])}: continue
    if KEYS.setdefault(x['key'], x['image']) != x['image']: x['key'] += '-' + x['image'].split('@sha256:')[1][:4]   # the same project from another image
    if not x.get('healthy'): out_['not run on a crowded machine yet'] += 1; continue
    if plus(x['patch']) in HAD: out_['written already'] += 1; continue
    if OWN and grams(x.get('message', '') + ' ' + x['patch']) & OWN: out_['like our own jobs'] += 1; continue
    b = H.get(x['key']) or Q[x['image']]; j = {k: v for k, v in b.items() if k not in ('plant', 'source_re', 'test_re', 'span', 'sisters')}
    j.update(id='bug-' + x['key'], key=x['key'], proven=1, start=a.start, src=x['src'], target=x['target'], keep=x['keep'], issue=f"Some of its tests fail. This is the part of the output that shows it:\n\n```\n{x['issue']}\n```", **({'planted': x['planted']} if x.get('planted') else {'needs': x['needs']}))
    if x.get('fix'): j.update({k: x[k] for k in ('fix', 'date', 'test_files', 'lines')}, hist=1, source=re.sub(r' at \w{40} with one PLANTED mistake', lambda m: f" at {x['fix']}, with its source change taken out: {x['title'][:120]}", j['source']))
    if len(G.setdefault(x['image'], [])) >= a.per: continue
    j['_patch'] = x['patch']; j['_from'] = f"{b['_dir']}/{b['key']}"; del j['_dir']; G[x['image']].append(j)
L = {}
for i, v in G.items(): L.setdefault(v[0]['level'], []).append(v)
order = []; n = collections.Counter()
while any(L.values()):
    l = min((k for k in L if L[k]), key=lambda k: n[k]); v = L[l].pop(0); order.append(v); n[l] += len(v)
T = sum(map(len, order)); at = 0; out = []
for v in order:
    for j in v:
        d = f"{a.outtasks}/{j['key']}"; shutil.rmtree(d, ignore_errors=True); shutil.copytree(j.pop('_from'), d); os.makedirs(d + '/solution', exist_ok=True); open(d + '/solution/gold.patch', 'w', encoding='utf-8', errors='surrogateescape').write(j.pop('_patch')); j.update(sisters=len(v), span=[at / T, (at + len(v)) / T]); out.append(j)
    at += len(v)
open(a.out, 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in out)); print(dict(out_)); print(len(out), 'jobs,', len(order), 'images;', dict(collections.Counter((j['level'] + (' planted' if j.get('planted') else ' real')) for j in out)))
