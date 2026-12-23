"""pack_bugs.py GAP.jsonl[,..] PROVEN.jsonl[,..] TASKS DATA PER_PART [PILOT]: the kit's data: bug-1.jsonl ... and one small folder a job. Part 1 is a pilot of PILOT jobs proven
on our own machine, spread over the languages (0: no pilot). The other parts hold the rest: every job except those that failed the proof. The pod proves each one again before anything is paid"""
import collections, json, os, random, re, shutil, sys
gap, out, tasks, D, per = sys.argv[1:6]; per = int(per); pilot = int(sys.argv[6]) if len(sys.argv) > 6 else 24; rd = lambda fs: [json.loads(l) for f in fs.split(',') for l in open(f, encoding='utf-8')]
J = {r['instance_id']: r for r in rd(gap)}; P = {r['id']: r for r in rd(out)}; R = random.Random(9); rows = []
good = lambda p: p['ok'] and len(p['keep']) >= .9 * (len(p['keep']) + p['lost']) and max(p['before_s'], p['after_s']) <= 200
for k, r in J.items():
    p = P.get(k)
    if p and not good(p): continue
    c = json.load(open(f'{tasks}/{k}/tests/config.json')); t = open(f'{tasks}/{k}/tests/test.sh').read(); cmd = re.search(r"<<'HARBOR_TEST_CMD_EOF'\n(.*?)\nHARBOR_TEST_CMD_EOF", t, re.S).group(1)
    rows.append({'id': 'bug-' + k, 'key': k, 'type': 'bug', 'level': r['language'], 'repo': r['repo'], 'cwd': r['workdir'], 'issue': r['problem_statement'].strip(), 'test_files': r['test_files'], 'test_cmd': cmd, 'target': p['target'] if p else c['FAIL_TO_PASS'], 'keep': p['keep'] if p else c['PASS_TO_PASS'], 'proven_before': bool(p), 'image': r['image_name'],
                 'source': f"SWE-rebench V2{'.1' if r['tags'] else ''} {k} (Nebius, CC-BY-4.0); code: github.com/{r['repo']} at {r['base_commit']}", 'licence': r['license'], 'check': {'type': 'tests'}})
R.shuffle(rows); by = collections.defaultdict(list); [by[r['level']].append(r) for r in rows if r['proven_before']]; first = []
while len(first) < pilot and any(by.values()): first += [v.pop() for v in by.values() if v]
first = first[:pilot]; ids = {r['id'] for r in first}; rest = sorted((r for r in rows if r['id'] not in ids), key=lambda r: r['level']); k = max(1, -(-len(rest) // per)); parts = ([first] if first else []) + [rest[i::k] for i in range(k)]
shutil.rmtree(D, ignore_errors=True); os.makedirs(D + '/tasks')
for i, v in enumerate(parts): open(f'{D}/bug-{i + 1}.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in v))
for r in rows: shutil.copytree(f"{tasks}/{r['key']}", f"{D}/tasks/{r['key']}")
c = lambda v: dict(collections.Counter(r['level'] for r in v).most_common())
print(len(rows), 'jobs,', sum(r['proven_before'] for r in rows), 'proven already,', len({r['repo'] for r in rows}), 'projects', c(rows)); [print('part', i + 1, len(v), c(v)) for i, v in enumerate(parts)]
