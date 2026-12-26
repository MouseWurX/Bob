#!/usr/bin/env python3
"""pick_code.py OUT.jsonl SHARD.parquet... --n N: coding questions with tests from nvidia/OpenCodeInstruct (CC-BY-4.0). Keeps the long ones whose reference
answer passes every test again here, and gives the names the tests call, so a right answer can't miss on a name. Run it where running the references is fine."""
import argparse, ast, json, random, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import pyarrow.parquet as pq
A = argparse.ArgumentParser(); A.add_argument('out'); A.add_argument('src', nargs='+'); A.add_argument('--n', type=int, default=60); a = A.parse_args(); C = []
BAD = r'input\(|open\(|socket|requests|urllib|subprocess|os\.|random|time\.|tkinter|matplotlib|sqlite|pandas|numpy|torch|flask|threading|datetime\.now'
for r in (r for p in a.src for r in pq.read_table(p).to_pylist()):
    u, s, o = json.loads(r['unit_tests']), json.loads(r['tests_execution_status']), r['output'] or ''; m = re.findall(r'```python\n(.*?)```', o, re.S)
    if len(u) < 8 or any(x != 'pass' for x in s) or len(m) != 1 or m[0].count('\n') < 40 or re.search(BAD, m[0] + ''.join(u)) or not r['input'].isascii(): continue
    try: t = ast.parse(m[0]); names = {n.id for x in u for n in ast.walk(ast.parse(x)) if isinstance(n, ast.Name)}
    except SyntaxError: continue
    d = [n for n in t.body if isinstance(n, (ast.FunctionDef, ast.ClassDef)) and n.name in names]
    if not d: continue
    sig = lambda f, i='': f'{i}def {f.name}({ast.unparse(f.args)})' + (f' -> {ast.unparse(f.returns)}' if f.returns else '')
    S = [x for n in d for x in ([sig(n)] if isinstance(n, ast.FunctionDef) else [f'class {n.name}'] + [sig(f, '    ') for f in n.body if isinstance(f, ast.FunctionDef) and (f.name == '__init__' or f.name[0] != '_')])]
    C.append((r, u, m[0], S))
random.Random(20261223).shuffle(C); C.sort(key=lambda x: -min(90, x[2].count('\n') + 25 * (r_ := x[0]['domain'] == 'algorithmic')))
def ok(c):
    try: return subprocess.run([sys.executable, '-I', '-c', c[2] + '\n' + '\n'.join(c[1])], capture_output=True, timeout=10).returncode == 0
    except subprocess.TimeoutExpired: return False
seen = {}; pool = []
for c in C:   # no two alike: at most 30% of the six-word runs shared with an earlier one
    w = re.findall(r'[a-z0-9]+', c[0]['input'].lower()); g = {' '.join(w[i:i + 6]) for i in range(max(1, len(w) - 5))}; hit = {}
    for x in g:
        for k in seen.get(x, ())[:40]: hit[k] = hit.get(k, 0) + 1
    if any(n > .3 * len(g) for n in hit.values()) or len(pool) >= a.n * 1.3: continue
    for x in g: seen.setdefault(x, []).append(len(pool))
    pool.append(c)
with ThreadPoolExecutor(8) as x: K = [c for c, g in zip(pool, x.map(ok, pool)) if g][:a.n]
with open(a.out, 'w', encoding='utf-8') as f:
    for r, u, ref, S in K:
        p = r['input'].strip() + '\n\nWrite it in Python 3 with the standard library only. Use exactly these names:\n```python\n' + '\n'.join(S) + '\n```\nFor example, this must hold:\n```python\n' + u[0].strip() + '\n```\nExplain your approach in a few sentences, then give the whole program in one ```python block, with no input() calls.'
        f.write(json.dumps({'id': 'oci-' + r['id'], 'type': 'code', 'prompt': p, 'check': {'type': 'code', 'tests': u}, 'ref': f'```python\n{ref}```', 'source': 'nvidia/OpenCodeInstruct@8f3ba5bafe4d6e8db46082cf7ae6741bc370604d', 'licence': 'CC-BY-4.0'}) + '\n')
print(len(C), 'fit,', len(K), 'kept')
