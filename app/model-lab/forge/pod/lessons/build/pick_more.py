#!/usr/bin/env python3
"""pick_more.py OUT.jsonl TAKEN.tsv --deep N --polaris N DM*.parquet POLARIS.jsonl: a large pool of hard math with answers that are hard to guess, no two alike"""
import argparse, json, os, random, re, signal, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import checks, pyarrow.parquet as pq
A = argparse.ArgumentParser(); A.add_argument('out'); A.add_argument('taken'); A.add_argument('src', nargs='+'); A.add_argument('--deep', type=int, default=1500); A.add_argument('--polaris', type=int, default=1500); A.add_argument('--near'); A.add_argument('--min-level', type=float, default=7); a = A.parse_args()
taken = {l.rstrip('\n').split('\t')[-1] for l in open(a.taken, encoding='utf-8')}; seen = {}; rows = []; R = random.Random(20261224)
SKIP = r'\b(figure|diagram|graph below|shown below|as shown|picture|table below|true or false|verify|prove|proof|show that|justify|sketch|\(A\)|\(B\)|which of the following|AIME|AMC|HMMT|IMO|Putnam|Olympiad|hint)\b|\\text\{\(A\)|!\[|http|\basy\b'
def guessable(x):
    x = re.sub(r'^[^=]{1,12}=', '', x); t = re.sub(r'[\s$]|\\(?:text|left|right|,|!)', '', x); return bool(re.fullmatch(r'-?\d{1,2}|[A-Ea-e]|yes|no|true|false|\\infty|\\pi|1/2|\\d?frac\{1\}\{[23]\}', t, re.I)) or len(t) > 80
def late(*_): raise TimeoutError
signal.signal(signal.SIGALRM, late)
def reads(x):   # an answer the checker can't read in two seconds (a huge power) is no use
    if re.search(r'\^\{?\(?\d{3,}|!', x): return False
    signal.alarm(2)
    try: return checks.tex(x) is not None
    except TimeoutError: return False
    finally: signal.alarm(0)
def add(id_, q, ans, lv, topic, src, lic):
    q = q.strip()
    if id_ in taken or not 60 <= len(q) <= 1500 or re.search(SKIP, q, re.I) or q.count('?') > 1 or len(re.findall(r'(?m)^\s*\(?[a-c1-3][).]', q)) > 1 or guessable(ans): return False
    w = re.findall(r'[a-z0-9]+', q.lower()); g = {' '.join(w[i:i + 6]) for i in range(max(1, len(w) - 5))}; hit = {}
    for x in g:
        for k in seen.get(x, ())[:40]: hit[k] = hit.get(k, 0) + 1
    if any(n > .3 * len(g) for n in hit.values()) or not reads(ans): return False
    for x in g: seen.setdefault(x, []).append(id_)
    rows.append({'id': id_, 'type': 'math', 'level': lv, 'prompt': q + '\n\nGive the exact value. Put the final answer in \\boxed{}.', 'check': {'type': 'math', 'answer': ans}, 'topic': topic, 'source': src, 'licence': lic}); return True
for l in open(a.near, encoding='utf-8') if a.near else ():   # an earlier pool: nothing here may share its wording
    j = json.loads(l); w = re.findall(r'[a-z0-9]+', j['prompt'].split('\n\nGive the exact value')[0].lower())
    for i in range(max(1, len(w) - 5)): seen.setdefault(' '.join(w[i:i + 6]), []).append(j['id'])
D = []
for p in a.src:
    if p.endswith('.parquet'):
        k = re.search(r'dm(\d+)', p).group(1); t = pq.read_table(p, columns=['question', 'final_answer', 'difficulty', 'topic']).to_pylist(); D += [(r['difficulty'], f'deepmath-{k}-{i}', r) for i, r in enumerate(t) if r['difficulty'] >= a.min_level]
R.shuffle(D); n = 0
for _, i, r in D:
    n += n < a.deep and add(i, r['question'], r['final_answer'], 'hard', r['topic'], 'zwhe99/DeepMath-103K@5cf055d1fe3d7a2eb19719ac020211469736ae44', 'MIT')
P = [(i, json.loads(l)) for p in a.src if p.endswith('.jsonl') for i, l in enumerate(open(p, encoding='utf-8'))]; R.shuffle(P); m = 0
for i, r in P:
    m += m < a.polaris and r['difficulty'] in ('1/8', '2/8', '3/8') and add(f'polaris-{i}', r['problem'], str(r['answer']), 'polaris', '', 'POLARIS-Project/Polaris-Dataset-53K@296f8e34132e63f4a1d70e0dcc8bddebb43f03e4', 'Apache-2.0')
R.shuffle(rows); open(a.out, 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows)); print('deepmath', n, 'of', len(D), 'polaris', m, 'of', len(P))
