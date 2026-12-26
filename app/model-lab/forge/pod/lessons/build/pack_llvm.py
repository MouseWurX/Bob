#!/usr/bin/env python3
"""pack_llvm.py LLVM_CLONE FIXES.json OUT.jsonl CLEAN.json: jobs in LLVM's graphics card code. FIXES.json comes from mine.py (only fixes whose change can still be taken out of
the commit mined.py names). A job holds the fix against that commit, its tests as they are there, and 60 other tests from the same folders that must keep passing"""
import hashlib, json, os, re, subprocess, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); import mined
repo, src, out = sys.argv[1:4]; BAD = {x[0] for x in json.load(open(sys.argv[4]))["bad"]};   # tests that fail or do not run even without a bug
git = lambda *c: subprocess.run(['git', '-C', repo, *c], capture_output=True, text=True, errors='surrogateescape').stdout
at = mined.R['llvm-gpu']['at']; files = set(git('ls-tree', '-r', '--name-only', at, '--', 'llvm/test').splitlines()); TEST = re.compile(r'\.(ll|mir|s|txt)$'); n = lost = 0; date = git('log', '-1', '--format=%ad', '--date=short', at).strip()
with open(out, 'w', encoding='utf-8') as f:
    for r in json.load(open(src)):
        t = [x for x in r['tests'] if x in files and x not in BAD and TEST.search(x) and re.search('/(AMDGPU|NVPTX)/', x)]
        if not t or len(t) > 12: lost += 1; continue
        dirs = {os.path.dirname(x) for x in t}; near = sorted((x for x in files if os.path.dirname(x) in dirs and TEST.search(x) and x not in t and x not in BAD), key=lambda x: hashlib.sha256((r['fix'] + x).encode()).hexdigest())[:60]
        q = 'llvm-gpu-' + r['fix'][:10]; n += 1
        f.write(json.dumps({'id': 'bug-' + q, 'key': q, 'type': 'bug', 'mined': 'llvm-gpu', 'level': 'c++', 'software': 'graphics card compilers', 'repo': 'llvm/llvm-project', 'cwd': '/src/llvm-project', 'parent': r['parent'], 'fix': r['fix'], 'date': date, 'fixed': r['date'],
                            'tests': t, 'near': near, 'gold': git('diff', '--no-renames', r['parent'], r['fix'], '--', *r['src']), 'image': mined.BASE, 'value': ['merged_fix'], 'issue': '', 'target': [], 'keep': [], 'source': f"github.com/llvm/llvm-project at {at}, with {r['fix']} taken out: {r['title'][:200]}",
                            'licence': 'Apache-2.0 WITH LLVM-exception', 'check': {'type': 'tests'}}, ensure_ascii=False) + '\n')
print(n, 'jobs,', lost, 'without a usable test')
