#!/usr/bin/env python3
"""pack_skill.py TASKS_DIR KIT_DATA IMAGE_DIGEST [TAKEN.tsv]: Skill2Env-style jobs (Harbor folders with their own checker and solution, here FineEnvs/repo2rlenv-skill2env) as
term rows for write.py. Keeps only MIT and Apache-2.0 jobs, pins the image, and leaves the skill's own rubric and the job's origin card (task.toml) out of the kit."""
import glob, json, os, re, shutil, sys, tomllib
src, out, dig = sys.argv[1:4]; taken = {l.split('\t')[0].strip() for l in open(sys.argv[4])} if len(sys.argv) > 4 else set(); J = []; shutil.rmtree(out, ignore_errors=True); os.makedirs(out + '/tasks')
for d in sorted(glob.glob(src + '/*')):
    k = os.path.basename(d); m = tomllib.load(open(d + '/task.toml', 'rb'))['metadata']['repo2env']; i = 's2e-' + k.split('-')[-1]
    if i in taken or m['content_license'] not in ('MIT', 'Apache-2.0'): print('left out', k); continue
    for x in ('environment', 'tests', 'solution'): shutil.copytree(f'{d}/{x}', f'{out}/tasks/{k}/{x}', symlinks=True)
    p = f'{out}/tasks/{k}/environment/Dockerfile'; t = open(p).read(); t, n = re.subn(r'^FROM python:3\.12-slim$', 'FROM python@' + dig, t, flags=re.M); assert n == 1, k; open(p, 'w').write(t)
    if os.path.exists(r := f'{out}/tasks/{k}/tests/rubric.md'): os.remove(r)
    a = m['requested_axes']; J.append({'id': i, 'key': k, 'type': 'term', 'pool': 'skill2env', 'separate': False, 'cwd': '/workspace', 'prompt': open(d + '/instruction.md', encoding='utf-8').read().strip(), 'source': f'FineEnvs/repo2rlenv-skill2env {k}', 'licence': m['content_license'], 'level': f"{a['archetype']}, {a['complexity'].split()[0]}", 'check': {'type': 'term'}})
open(out + '/term.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in J)); print(len(J), 'jobs')
