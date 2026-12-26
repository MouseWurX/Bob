#!/usr/bin/env python3
"""choose.py V21.jsonl V2.jsonl TAKEN.tsv LEFT_OUT_REPOS OUT.jsonl [--per-repo 8]: the jobs for the high-value batch, best first. Input files come from pick_bugs.py.
High value = the job list's own label says security, critical, crash-level major, regression or performance bug. Tier 1: security and critical, any language. Tier 2: the rest, languages with no free
finished fixes. Tier 3: the rest, Python, TypeScript, Go and JavaScript, the larger fixes first. Tools that need local sockets (Gradle, sbt, .NET) can't run in the boxes and are left out.
Rust, Java and Kotlin jobs that are only in V2, not in V2.1, are out too: 0 of 12 worked in a try on Dec 23, mostly because their images lack downloaded packages"""
import argparse, collections, json, re
A = argparse.ArgumentParser(); [A.add_argument(x) for x in ('v21', 'v2', 'taken', 'dead', 'out')]; A.add_argument('--per-repo', type=int, default=8); A.add_argument('--not-repos', nargs='*', default=[], help='json lists of repositories used by public tests'); a = A.parse_args()
rd = lambda f: [json.loads(l) for l in open(f, encoding='utf-8')]; TOP = {'security_bug', 'critical_bug'}; HI = TOP | {'major_bug', 'regression_bug', 'performance_bug'}; FREE = {'python', 'ts', 'go', 'js'}
taken = {l.split('\t')[0].removeprefix('bug-').lower() for l in open(a.taken)}; dead = {l.strip().lower() for l in open(a.dead)}; TESTS = {x.lower() for f in a.not_repos for x in json.load(open(f))}; seen = set(); n = collections.Counter(); out = []
for r in rd(a.v21) + rd(a.v2):
    i = r['instance_id'].lower()
    if i in taken or i in seen: continue
    seen.add(i); c = set(r['meta']['llm_metadata']['pr_categories']); s = json.dumps(r['install_config'])
    why = 'minor' if not c & HI else 'needs local sockets' if r['language'] in ('scala', 'csharp') or re.search(r'gradle|\bsbt\b|dotnet test', s) else 'repository in a public test' if r['repo'].lower() in TESTS else 'packages missing from its image' if not r['tags'] and r['language'] in ('rust', 'java', 'kotlin') else 'project failed before' if r['repo'].lower() in dead else ''
    n[why or 'kept'] += 1
    if why: continue
    r['workdir'] = r['workdir'] or '/' + r['repo'].split('/')[1]; r['tier'] = 1 if c & TOP else 3 if r['language'] in FREE else 2; r['value'] = sorted(c & HI); out.append(r)
out.sort(key=lambda r: (r['tier'], not r['tags'], -min(r['lines'], 60))); k = collections.Counter(); keep = []
for r in out:
    k[r['repo'].lower()] += 1
    if k[r['repo'].lower()] <= a.per_repo: keep.append(r)
open(a.out, 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False, default=str) + '\n' for r in keep)); print(dict(n), len(keep), 'after the limit a project')
for t in (1, 2, 3): v = [r for r in keep if r['tier'] == t]; print('tier', t, len(v), collections.Counter(r['language'] for r in v).most_common(), 'V2.1', sum(bool(r['tags']) for r in v))
