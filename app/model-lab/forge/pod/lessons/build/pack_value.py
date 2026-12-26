#!/usr/bin/env python3
"""pack_value.py CHOSEN.jsonl TASKS DATA FIRST PARTS PER_PART: adds the high-value batch to a kit's data as bug-FIRST.jsonl and on. The first half of the parts holds the security and critical bugs
and the languages without free finished fixes, the second half Python, TypeScript, Go and JavaScript in equal shares. Slow languages get an early span"""
import collections, json, os, re, shutil, sys
src, tasks, D, first, parts, per = sys.argv[1:7]; first, parts, per = int(first), int(parts), int(per); J = [json.loads(l) for l in open(src, encoding='utf-8')]; SLOW = {'elixir': (0, .25), 'julia': (0, .25), 'kotlin': (0, .25), 'swift': (0, .5)}
def row(r):
    k = r['instance_id']; t = open(f'{tasks}/{k}/tests/test.sh').read(); cmd = re.search(r"<<'HARBOR_TEST_CMD_EOF'\n(.*?)\nHARBOR_TEST_CMD_EOF", t, re.S).group(1)
    return {'id': 'bug-' + k, 'key': k, 'type': 'bug', 'level': r['language'], 'repo': r['repo'], 'cwd': r['workdir'], 'issue': r['problem_statement'].strip(), 'test_files': r['test_files'], 'test_cmd': cmd, 'target': r['FAIL_TO_PASS'], 'keep': r['PASS_TO_PASS'], 'proven_before': False,
            'image': r['image_name'], 'value': r['value'], 'tier': r['tier'], 'source': f"SWE-rebench V2{'.1' if r['tags'] else ''} {k} (Nebius, CC-BY-4.0); code: github.com/{r['repo']} at {r['base_commit']}", 'licence': r['license'], 'check': {'type': 'tests'}, **({'span': SLOW[r['language']]} if r['language'] in SLOW else {})}
A = [r for r in J if r['tier'] < 3]; B = collections.defaultdict(list); [B[r['language']].append(r) for r in J if r['tier'] == 3]; a = [r for r in A][:parts // 2 * per]; need = parts * per - len(a); b = []
while len(b) < need and any(B.values()): b += [v.pop(0) for v in B.values() if v]
b = b[:need]; key = lambda r: (r['language'], r['tier'], r['instance_id']); a.sort(key=key); h = parts // 2; P = [a[i::h] for i in range(h)]
for p in P:   # fill up the first half
    while len(p) < per and b: p.append(b.pop(0))
b.sort(key=key); P += [b[i::parts - h] for i in range(parts - h)]; os.makedirs(D + '/tasks', exist_ok=True)
for i, p in enumerate(P):
    open(f'{D}/bug-{first + i}.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(row(r), ensure_ascii=False) + '\n' for r in p)); print('part', first + i, len(p), dict(collections.Counter(r['language'] for r in p).most_common()))
    for r in p: shutil.copytree(f"{tasks}/{r['instance_id']}", f"{D}/tasks/{r['instance_id']}", dirs_exist_ok=True)
v = [r for p in P for r in p]; print(len(v), 'jobs', len({r['repo'] for r in v}), 'projects', collections.Counter(x for r in v for x in r['value']), collections.Counter(r['language'] for r in v).most_common())
