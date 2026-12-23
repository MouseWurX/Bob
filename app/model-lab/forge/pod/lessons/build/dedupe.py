#!/usr/bin/env python3
"""dedupe.py SETS_DIR TAKEN.tsv HELD_OUT.jsonl...: drops every question that another kit already draws or that shares wording with a held-out job"""
import glob, json, os, re, sys
d, taken, held = sys.argv[1], sys.argv[2], sys.argv[3:]
W = lambda s: re.findall(r'[a-z0-9]+', s.lower())
def grams(s, n=8):   # runs of bare letters and digits (hypothesis names, circuit inputs) say nothing about where a question came from
    w = W(s); return {' '.join(w[i:i + n]) for i in range(len(w) - n + 1) if sum(len(x) > 2 for x in w[i:i + n]) >= 4}
def strings(x): return [x] if isinstance(x, str) else [y for v in (x.values() if isinstance(x, dict) else x if isinstance(x, list) else []) for y in strings(v)]
H = set(); names = set(); full = set()
for f in held:
    for l in open(f, encoding='utf-8'):
        j = json.loads(l); t = ' '.join(str(j.get(k, '')) for k in ('prompt', 'statement', 'messages', 'text', 'question')); H |= grams(t); full.add(' '.join(W(t)))
        if j.get('name') and 'statement' in j: names.add(' '.join(W(j['statement'].split(j['name'], 1)[-1])))
T = {l.rstrip('\n').split('\t')[-1] for l in open(taken, encoding='utf-8')}
for f in sorted(glob.glob(d + '/*.jsonl')):
    rows = [json.loads(l) for l in open(f, encoding='utf-8')]; keep = []; out = []
    txt = [str(r.get('prompt') or r.get('advisory') or r['check'].get('statement')) + ' ' + str(r.get('informal', '')) for r in rows]
    for r, t in zip(rows, txt):
        g = grams(t); hit = [x for x in g & H]; same_ = r['type'] == 'lean' and ' '.join(W(re.sub(r'^\s*(theorem|lemma)\s+\S+', '', r['check']['statement']))) in names
        bare = r['id'].split('-', 2)[-1]
        if r['id'] in T or bare in T: out.append((r['id'], 'taken'))
        elif same_ or len(hit) >= 2 or (hit and len(hit) > .1 * len(g)): out.append((r['id'], hit[:1]))
        else: keep.append(r)
    open(f, 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in keep)); print(os.path.basename(f), len(rows), '->', len(keep), out[:6])
