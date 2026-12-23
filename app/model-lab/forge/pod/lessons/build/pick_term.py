#!/usr/bin/env python3
"""pick_term.py HARD.jsonl HEAL_IDS.tsv TASKS_DIR OUT.jsonl [--per-pool N] [--pools a,b]: UltraTerminal tasks for lessons. Only ids cleared for healing (the test ids, the dev
panel and the calibration ids are out already); leaves out crash-input writing (mimo_cyber) and every task whose files carry a benchmark canary."""
import argparse, json, os, random, sys
from concurrent.futures import ThreadPoolExecutor
from huggingface_hub import HfApi, hf_hub_download
REPO, REV = 'harness-hub/UltraTerminal', 'bcf9795872190c41f407e20f54dbb053e0b2c298'
A = argparse.ArgumentParser(); A.add_argument('hard'); A.add_argument('ids'); A.add_argument('dir'); A.add_argument('out'); A.add_argument('--per-pool', type=int, default=9999); A.add_argument('--pools', default='seta_env,termgrade,frontier_synth,mimo_terminal,traj2envs_rl,mimo_code,tmax_13k'); a = A.parse_args(); api = HfApi()
ok = {l.split('\t')[2] for l in open(a.ids)}; R = [json.loads(l) for l in open(a.hard, encoding='utf-8')]; J = []
for p in a.pools.split(','):
    v = [r for r in R if r['pool'] == p and r['task_id'] in ok]; random.Random(20261223).shuffle(v); J += v[:a.per_pool]
def get(r):
    d = f"{a.dir}/{r['task_path']}"
    for k in range(4):
        try:
            if not os.path.exists(d + '/.got'):
                for f in api.list_repo_tree(REPO, path_in_repo=r['task_path'], recursive=True, repo_type='dataset', revision=REV):
                    if hasattr(f, 'size'): hf_hub_download(REPO, f.path, repo_type='dataset', revision=REV, local_dir=a.dir)
                open(d + '/.got', 'w').close()
            break
        except Exception as e:
            if k == 3: print('no', r['task_id'], str(e)[:100], flush=True); return None
            import time; time.sleep(15 * (k + 1))
    for x, _, fs in os.walk(d):
        for f in fs:
            if os.path.getsize(f'{x}/{f}') < 5e6 and b'canary' in open(f'{x}/{f}', 'rb').read().lower(): return None
    s = json.loads(r['source_record_json']); t = open(d + '/instruction.md', encoding='utf-8').read().strip(); w = [l.split(None, 1)[1].strip() for l in open(d + '/environment/Dockerfile') if l.startswith('WORKDIR')]
    if len(t) > 9000: return None
    return {'id': 'ut-' + r['task_id'], 'key': os.path.basename(r['task_path']), 'type': 'term', 'pool': r['pool'], 'separate': s['verifier_mode'] == 'separate', 'cwd': w[-1] if w else '/', 'prompt': t, 'check': {'type': 'term'}, 'source': f"{REPO}@{REV} {r['task_id']}", 'licence': r['source_license']}
with ThreadPoolExecutor(12) as x: K = [j for j in x.map(get, J) if j]
open(a.out, 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in K)); print(len(K), 'of', len(J))
