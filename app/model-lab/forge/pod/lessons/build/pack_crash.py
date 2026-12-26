#!/usr/bin/env python3
"""pack_crash.py OPEN.json KIT_DATA FIRST PARTS [LEFT_OUT_IDS]: C and C++ memory bugs (OPEN.json from pick_crash.py) as parts bug-FIRST.jsonl and on. The pod finds each job's folder, fix and build way itself"""
import collections, json, os, re, sys
src, D, first, parts = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]); no = {int(x) for x in sys.argv[5:]}; out = []
for r in json.load(open(src)):
    if len(r['fix_commit']) != 40 or r['localId'] in no or r['size'] > 2.5e9 or r['sanitizer'] == 'msan': continue   # MemorySanitizer's own memory layout clashes with where proot puts programs
    k = re.sub(r'\W+', '_', r['project']).strip('_').lower() + f"-{r['localId']}"; u = r['repo_addr'].removesuffix('.git').rstrip('/'); img = f"docker.io/n132/arvo:{r['localId']}-vul@{r['digest']}"; os.makedirs(f'{D}/tasks/{k}/environment', exist_ok=True)
    open(f'{D}/tasks/{k}/environment/Dockerfile', 'w').write('FROM ' + re.sub(r':[^:@/]+@', '@', img) + '\n')
    out.append({'id': 'bug-crash-' + k, 'key': k, 'type': 'bug', 'crash': r['crash_type'], 'level': r['language'], 'repo': '/'.join(u.split('/')[-2:]), 'fix': r['fix_commit'], 'image': img, 'value': ['security_bug'] if r['severity'] == 'High' else ['memory_bug'], 'target': [], 'keep': [],
                'source': f"ARVO {r['localId']} (n132/ARVO, BSD-2-Clause; found by OSS-Fuzz); code: {u.split('://')[-1]}", 'licence': r['licence'], 'check': {'type': 'crash'}})
out.sort(key=lambda r: (r['repo'], r['id']))
for i in range(parts):
    p = out[i::parts]; open(f'{D}/bug-{first + i}.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in p)); print('part', first + i, len(p), collections.Counter(r['level'] for r in p), len({r['repo'] for r in p}))
