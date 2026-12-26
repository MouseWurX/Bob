#!/usr/bin/env python3
"""venvs.py CVE.jsonl DIR: one Python 3.11 environment for each CVE job, exact versions, ready-made wheels only (nothing runs while installing)"""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
def one(j):
    v = f"{sys.argv[2]}/{j['key']}"
    if os.path.exists(v + '/.ok'): return True
    r = subprocess.run(['uv', 'venv', '-q', '--clear', '-p', '3.11', v], capture_output=True, text=True)
    if r.returncode == 0: r = subprocess.run(['uv', 'pip', 'install', '-q', '-p', v + '/bin/python', '--only-binary', ':all:', '--no-deps', *j['freeze']], capture_output=True, text=True)
    if r.returncode == 0: open(v + '/.ok', 'w').close()
    print(j['key'], 'ok' if r.returncode == 0 else r.stderr[-300:].replace('\n', ' '), flush=True); return r.returncode == 0
J = [json.loads(l) for l in open(sys.argv[1])]
with ThreadPoolExecutor(8) as x: ok = sum(x.map(one, J))
print(f'{ok} of {len(J)} CVE environments ready'); sys.exit(0 if ok > len(J) / 2 or not J else 1)
