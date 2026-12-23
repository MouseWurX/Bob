#!/usr/bin/env python3
"""make_bugs.py REBENCH_LIB ROWS.jsonl OUT_DIR: a small folder for each picked job, in the shape term.py knows"""
import json, os, re, sys
sys.path.insert(0, sys.argv[1])
from harbor_tasks.task_files import test_sh, solve_sh, config_json, grader_source
for l in open(sys.argv[2], encoding='utf-8'):
    r = json.loads(l); d = f"{sys.argv[3]}/{r['instance_id']}"
    for x in ('environment', 'tests', 'solution'): os.makedirs(f'{d}/{x}', exist_ok=True)
    w = lambda p, t: open(f'{d}/{p}', 'w', encoding='utf-8').write(t)
    env = ''.join(f"ENV {e['name']}={json.dumps(e['value'])}\n" for e in r['env'] or [])
    w('environment/Dockerfile', f"FROM {re.sub(r':[^:@/]+@', '@', r['image_name'])}\nWORKDIR {r['workdir']}\n{env}")
    sh = test_sh(r); a = 'if ! apply_patch /tmp/test.patch >'; assert sh.count(a) == 1; sh = sh.replace(a, 'if ! true >')   # the new tests are already committed in the box; putting them in again could add them twice

    w('tests/test.sh', sh); w('tests/test.patch', r['test_patch']); w('tests/config.json', config_json(r)); w('tests/grade.py', grader_source(r['install_config']['log_parser']))
    w('solution/solve.sh', solve_sh(r)); w('solution/gold.patch', r['patch'])
