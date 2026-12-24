#!/usr/bin/env python3
"""mine.py REPO TESTS_REGEX SOURCE_REGEX SINCE: bug fixes in a project's own history that came with a test; one JSON line each"""
import json, re, subprocess, sys
repo, T, S, since = sys.argv[1:5]; T, S = re.compile(T), re.compile(S)
FIX = re.compile(r'\b(fix(es|ed|ing)?|bug|crash|regress\w*|overflow|incorrect|wrong|leak|race|deadlock|out[- ]of[- ]bounds|segfault|assert\w*|corrupt\w*|undefined behaviou?r|uninit\w*|broken)\b', re.I); NO = re.compile(r'\b(typo|docs?|readme|warning|compile error|build|ci|format|lint|comment|revert|sync)\b', re.I)
o = subprocess.run(['git', '-C', repo, 'log', '--no-merges', '--since=' + since, '--no-renames', '--numstat', '--format=%x01%H%x00%P%x00%ad%x00%B%x02', '--date=short', *(['--full-diff', '--', *sys.argv[5:]] if sys.argv[5:] else [])], capture_output=True, text=True, errors='replace').stdout
for c in o.split('\x01')[1:]:
    h, st = c.split('\x02', 1); H, P, D, B = h.split('\0', 3); t = B.strip().split('\n')[0]; F = [x.split('\t') for x in st.strip().splitlines() if x.count('\t') == 2]
    if not FIX.search(t) or NO.search(t): continue
    src = [f for f in F if S.search(f[2]) and not T.search(f[2])]; tst = [f for f in F if T.search(f[2])]; n = sum(int(a) + int(b) for a, b, _ in src if a != '-')
    if src and tst and len(F) <= 25 and 0 < n <= 600: print(json.dumps({'fix': H, 'parent': P.split()[0], 'date': D, 'title': t, 'src': [f[2] for f in src], 'tests': [f[2] for f in tst], 'lines': n, 'body': B[:3000]}))
