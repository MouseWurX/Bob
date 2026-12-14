import json, sys, hashlib, os, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cats import topic
src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
rows = [json.loads(l) for l in open(src, encoding='utf-8')]
def render(x):
    s = []
    for m in x['messages']:
        role = m.get('role'); c = m.get('content') or ''
        if isinstance(c, list): c = ''.join(p.get('text', '') for p in c if isinstance(p, dict))
        if role == 'assistant' and m.get('tool_calls'):
            c += ''.join('\n<tool_call>\n' + json.dumps({'name': t['function']['name'], 'arguments': t['function'].get('arguments')}, ensure_ascii=False) + '\n</tool_call>' for t in m['tool_calls'])
        if role == 'tool': role, c = 'user', '<tool_response>\n' + c + '\n</tool_response>'
        s.append(f'<|im_start|>{role}\n{c}<|im_end|>\n')
    return ''.join(s)
by = collections.defaultdict(list)
for x in rows:
    t = topic(x)
    if t == 'java': t = 'js' if False else 'java'
    if t in ('rust', 'cpp', 'js', 'java', 'mail', 'blender', 'unreal'):
        k = hashlib.sha256(json.dumps(x['messages'][:2], sort_keys=True).encode()).hexdigest()
        by[t].append((k, render(x)))
probe, check = {}, {}
for t, L in by.items():
    L.sort()
    n = max(1, len(L) // 4)
    check[t], probe[t] = L[:n], L[n:]
def interleave(d, cap_chars):
    out, i, total = [], 0, 0
    keys = sorted(d)
    while total < cap_chars and any(i < len(d[k]) for k in keys):
        for k in keys:
            if i < len(d[k]): out.append(d[k][i][1]); total += len(d[k][i][1])
        i += 1
    return ''.join(out)
open(f'{out}/jobs-probe.txt', 'w', encoding='utf-8').write(interleave(probe, 1_200_000))
open(f'{out}/jobs-check.txt', 'w', encoding='utf-8').write(interleave(check, 700_000))
for t, L in check.items():
    if len(L) >= 3:
        txt = ''.join(r for _, r in L)
        open(f'{out}/topic-{t}.txt', 'w', encoding='utf-8').write(txt[:400_000])
print({t: (len(probe[t]), len(check[t])) for t in by})
for f in sorted(os.listdir(out)): print(f, os.path.getsize(f'{out}/{f}'))
