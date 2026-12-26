#!/usr/bin/env python3
"""precheck.py KIT_DATA DATA VENVS: keeps the jobs that can be judged on this pod. CVE: the wanted tests fail and the others pass on the vulnerable
source. Lean: the statement compiles with sorry. Prints a line for each, and writes the kept sets to DATA."""
import json, os, re, shutil, sys
from concurrent.futures import ThreadPoolExecutor
import sandbox
src, dst, venvs = sys.argv[1:4]; shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst); os.chmod(dst, 0o700)
sandbox.LEAN.update(bin=os.environ.get('LEAN_BIN', ''), path=os.environ.get('LEAN_PATHS', ''))
sys.argv = ['write.py', dst, '/tmp', '--url', 'x', '--stop-at', '0', '--venvs', venvs, '--no-lean']
import importlib.util
code = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'write.py'), encoding='utf-8').read().split('\ndef load(n)')[0]; ns = {'__name__': 'precheck'}; exec(compile(code, 'write.py', 'exec'), ns)
rd = lambda n: [json.loads(l) for l in open(f'{dst}/{n}.jsonl', encoding='utf-8')] if os.path.exists(f'{dst}/{n}.jsonl') else []
def cve(x):
    i, j = x
    if not os.path.exists(f"{venvs}/{j['key']}/.ok"): print('cve out', j['key'], 'no environment', flush=True); return None
    t = ns['Tree'](j, 40000 + i); ok = t.tests(); shutil.rmtree(f'{sandbox.JOBS}/{40000 + i}', ignore_errors=True); bad = [k for k in j['target'] if k in ok]; lost = [k for k in j['keep'] if k not in ok]
    if bad or len(lost) > .1 * len(j['keep']): print('cve out', j['key'], len(bad), 'already pass', len(lost), 'of', len(j['keep']), 'others fail', flush=True); return None
    j['keep'] = [k for k in j['keep'] if k in ok]; print('cve ok', j['key'], flush=True); return j
def lean(x):
    i, j = x; ok, t = sandbox.lean(j['check']['preamble'] + '\n' + j['check']['statement'] + ' := by\n  sorry\n', 41000 + i); shutil.rmtree(f'{sandbox.JOBS}/{41000 + i}', ignore_errors=True)
    good = 'uses sorry' in t and 'error' not in t.split('\n', 1)[-1]; print('lean', 'ok' if good else 'out ' + t[:200].replace('\n', ' '), j['id'], flush=True); return j if good else None
with ThreadPoolExecutor(sandbox.SLOTS._initial_value) as p:
    for n, f in (('cve', cve), ('lean', lean)):
        if n == 'lean' and not sandbox.LEAN['path']: print('kept lean: none, Lean is not there'); continue
        if n == 'lean':   # the judge itself, on one theorem with a known proof and on two cheats
            c = {'preamble': 'import Mathlib', 'statement': 'theorem self_test (a b : ℕ) : a + b = b + a'}; T = [sandbox.lean_answer(c, f'```lean\nimport Mathlib\n{x}\n```', 41999) for x in
                (c['statement'] + ' := by\n  exact Nat.add_comm a b', c['statement'] + ' := by\n  sorry', 'theorem self_test (a b : ℕ) : a = a := by\n  rfl')]
            print('Lean judge:', T, flush=True)
            if [x[0] for x in T] != [True, False, False]: print('kept lean: none, the Lean judge is wrong'); open(f'{dst}/lean.jsonl', 'w').close(); continue
        a = rd(n); k = [j for j in p.map(f, enumerate(a)) if j]; open(f'{dst}/{n}.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in k)); print(f'kept {n}: {len(k)} of {len(a)}', flush=True)
print('kept ' + ', '.join(f'{n}: {len(rd(n))}' for n in ('defend', 'math', 'puzzle', 'lookup')))
