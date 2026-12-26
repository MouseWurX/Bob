#!/usr/bin/env python3
"""pick_bugs.py V21_DIR BENCH_DIR OUT.jsonl [--per-repo 3]: real bug fixes from SWE-rebench V2.1 that may become lessons, in the order to try them"""
import argparse, collections, duckdb, glob, hashlib, json, pickle, random, re
A = argparse.ArgumentParser(); A.add_argument('v21'); A.add_argument('bench'); A.add_argument('out'); A.add_argument('--per-repo', type=int, default=3); A.add_argument('--notin', help='a file of instance ids that match a public test (one per line are the CLEAN ids)'); A.add_argument('--languages', nargs='*'); A.add_argument('--raw', action='store_true', help='the rows are SWE-rebench V2 itself: no work folder, test files or environment yet'); A.add_argument('--own', nargs='*', default=[], help='our own held-out question files'); a = A.parse_args()
OK = {'MIT', 'Apache-2.0', 'BSD-3-Clause', 'BSD-2-Clause', 'ISC', 'CC0-1.0', 'MIT-0', 'Unlicense'}; BUG = {'minor_bug', 'major_bug', 'regression_bug', 'edge_case_bug', 'critical_bug', 'security_bug', 'performance_bug'}
repos = json.load(open(a.bench + '/repos.json')); G = pickle.load(open(a.bench + '/grams.pkl', 'rb')); clean = {l.strip().lower() for l in open(a.notin)} if a.notin else None
def grams(t, n=13): w = re.findall(r'[a-z0-9]+', t.lower()); return {int.from_bytes(hashlib.blake2b(' '.join(w[i:i + n]).encode(), digest_size=8).digest(), 'big') for i in range(len(w) - n + 1)}
def strings(x):
    if isinstance(x, str): yield x
    elif isinstance(x, dict): yield from (s for v in x.values() for s in strings(v))
    elif isinstance(x, list): yield from (s for v in x for s in strings(v))
OWN = set()
for f in a.own:
    for l in open(f, encoding='utf-8'):
        for s in strings(json.loads(l)): OWN |= grams(s, 9)
n = collections.Counter(); keep = []; c = duckdb.connect(); cur = c.sql(f"select * from '{a.v21}/*.parquet' where language!='python'"); K = cur.columns
for t in cur.fetchall():
    r = dict(zip(K, t))
    if a.languages and r['language'] not in a.languages: continue
    if a.raw: r.update(workdir=None, env=[], test_env=[], quality_flags=[], tags=[], test_files=re.findall(r'(?m)^\+\+\+ b/(.+?)\s*$', r['test_patch']))
    m = r['meta']['llm_metadata'] or {}; p = r['patch']; q = r['problem_statement']; lines = len(re.findall(r'(?m)^[+-](?![+-]{2} )', p)); files = len(re.findall(r'(?m)^diff --git', p))
    why = ('not a bug' if not set(m.get('pr_categories') or ()) & BUG else 'licence' if r['license'] not in OK else 'statement unclear' if m.get('code') != 'A' or m.get('intent_completeness') != 'complete' or r['quality_flags'] or m.get('external_urls') else
           'repository in a public test' if r['repo'].lower() in repos else 'same job as a public test' if clean is not None and r['instance_id'].lower() not in clean else 'wording of a public test' if grams(q) & G else 'wording of our own tests' if (grams(q, 9) | grams(r['test_patch'], 9)) & OWN else
           'size' if not 150 <= len(q) <= 6000 or not 2 <= lines <= 250 or files > 8 or len(r['FAIL_TO_PASS']) > 300 or len(r['test_files']) > 12 else 'names a pull request' if re.search(r'/pull/\d+|\bPR ?#?\d+|commit/[0-9a-f]{7}', q) else 'binary' if 'GIT binary patch' in p + r['test_patch'] else '')
    n[why or 'kept'] += 1
    if not why: r['lines'] = lines; r['files'] = files; keep.append(r)
R = random.Random(20261223); R.shuffle(keep); k = collections.Counter(); out = []
for r in keep:
    if k[r['repo'].lower()] < a.per_repo: k[r['repo'].lower()] += 1; r['turn'] = k[r['repo'].lower()]; out.append(r)
out.sort(key=lambda r: r['turn'])   # one of each repository first
open(a.out, 'w', encoding='utf-8').write(''.join(json.dumps(r, default=str, ensure_ascii=False) + '\n' for r in out))
print(dict(n)); print(len(out), 'from', len(k), 'repositories', collections.Counter(r['language'] for r in out).most_common())
