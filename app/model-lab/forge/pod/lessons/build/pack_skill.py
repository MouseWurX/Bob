#!/usr/bin/env python3
"""pack_skill.py TASKS_DIR SKILLHUB_LICENSES.csv KIT_DATA N [TAKEN.tsv]: picks N of NVIDIA's Skill2Env jobs (Harbor folders with their own checker and solution, from Harbor Hub)
and packs them as term rows for write.py, an even mix of kinds. Only jobs whose source skill is MIT or Apache-2.0, whose image is pinned, and whose setup needs no internet once
the job's own files are in the box; out are jobs with a benchmark canary. The skill's own rubric and the job's origin card (task.toml) stay out of the kit. After it: dedupe.py."""
import collections, csv, glob, json, os, random, re, shutil, sys, tomllib
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); import term
src, lic, out, want = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]); taken = {l.split('\t')[0].strip() for l in open(sys.argv[5])} if len(sys.argv) > 5 else set()
L = collections.defaultdict(set); url = {}; kinds = collections.defaultdict(list); no = collections.Counter(); NET = r'apt-get|\bapk\b|pip3? install|\bnpm\b|\bnpx\b|\bcurl\b|\bwget\b|git clone|\buv\b|https?://'
for r in csv.DictReader(open(lic, encoding='utf-8')):
    for k in (r['skill_id'], r['local_path'].split('/skills/', 1)[-1].removesuffix('/SKILL.md')): L[k].add(r['license']); url[k] = r['source_link']
for d in sorted(glob.glob(src + '/*/')):
    d = d.rstrip('/'); k = os.path.basename(d)
    try: m = tomllib.load(open(d + '/task.toml', 'rb'))['metadata']; S = term.steps(open(d + '/environment/Dockerfile', encoding='utf-8').read()); p = open(d + '/instruction.md', encoding='utf-8').read().strip()
    except (OSError, ValueError, KeyError) as e: no['not a whole job'] += 1; continue
    s = m['source_skill'].removeprefix('local/'); s = s if s in L else s.split('/')[-1]; i = next((i for i, x in enumerate(S) if x[0] in ('COPY', 'ADD')), len(S)); f = [v for a, v, _ in S if a == 'FROM']; cwd = '/'
    for a, v, _ in S: cwd = os.path.normpath(os.path.join(cwd, v.strip())) if a == 'WORKDIR' else cwd
    why = 'used before' if 's2e-' + k in taken else 'licence' if len(L[s]) != 1 or not L[s] <= {'MIT', 'Apache-2.0'} else 'image' if len(f) != 1 or not re.match(r'(python|node|debian):\S+@sha256:[0-9a-f]{64}$', f[0]) else 'internet too late' if any(a == 'RUN' and re.search(NET, v + ' '.join(b)) for a, v, b in S[i:]) else 'canary' if any('canary' in open(x, errors='ignore').read().lower() for x in glob.glob(d + '/**', recursive=True) if os.path.isfile(x) and os.path.getsize(x) < 1e6) else ''
    if why: no[why] += 1; continue
    kinds[m['archetype']].append({'id': 's2e-' + k, 'key': k, 'type': 'term', 'pool': 'skill2env', 'separate': False, 'cwd': cwd, 'prompt': p, 'source': f'skill2env/skill2env-lite {k}; skill {s} from {url[s]}', 'licence': next(iter(L[s])) + ' (the skill)', 'level': f"{m['archetype']}, {m['complexity']}", 'check': {'type': 'term'}})
print('left out:', dict(no)); print('left to pick from:', {k: len(v) for k, v in kinds.items()}); J = []; R = random.Random(20261224); [R.shuffle(v) for v in kinds.values()]; seen = set()
while len(J) < want and any(kinds.values()):   # one of each kind in turn, one job a skill
    for v in kinds.values():
        while v and (j := v.pop())['source'].split('; ')[1] in seen: pass
        if v and len(J) < want: J.append(j); seen.add(j['source'].split('; ')[1])
shutil.rmtree(out, ignore_errors=True); os.makedirs(out + '/tasks'); net = collections.Counter()
for j in J:
    for x in ('environment', 'tests', 'solution'): shutil.copytree(f"{src}/{j['key']}/{x}", f"{out}/tasks/{j['key']}/{x}", symlinks=True)
    if os.path.exists(r := f"{out}/tasks/{j['key']}/tests/rubric.md"): os.remove(r)
    S = term.steps(open(f"{out}/tasks/{j['key']}/environment/Dockerfile", encoding='utf-8').read()); net.update(v for a, v, _ in S if a == 'RUN' and re.search(NET, v))
open(out + '/term.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in J)); print(len(J), 'jobs. Steps that will have internet, read them:'); [print(n, ' '.join(v.split())) for v, n in net.most_common()]
