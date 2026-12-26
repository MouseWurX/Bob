#!/usr/bin/env python3
"""Picks the open questions of the first batch (Dec 23 2026): hard math, Lean, puzzles, lookups. pick.py SRC_DIR OUT_DIR
SRC_DIR holds the pinned downloads: dm0.parquet (zwhe99/DeepMath-103K), nl.parquet (project-numina/NuminaMath-LEAN), mq.jsonl (MuSiQue train)."""
import json, os, random, re, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import checks
import pyarrow.parquet as pq
src, out = sys.argv[1:3]; BIG = '--big' in sys.argv; os.makedirs(out, exist_ok=True); R = random.Random(20261224 if BIG else 20261223); SEED = 20261224 if BIG else 20261223
TAKEN = {l.rstrip('\n').split('\t')[-1] for l in open(sys.argv[sys.argv.index('--big') + 1], encoding='utf-8')} if BIG else set()   # --big TAKEN.tsv: the large pool, without any id already used
def save(n, rows): open(f'{out}/{n}.jsonl', 'w').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows)); print(n, len(rows))
SMALL = {'0', '1', '2', '-1', '3', '4'}
def math():
    d = pq.read_table(f'{src}/dm0.parquet', columns=['question', 'final_answer', 'difficulty', 'topic']).to_pandas(); d['i'] = d.index
    d = d.sample(frac=1, random_state=5); rows, n = [], {'hard': 0, 'mid': 0}; small = 0
    for q, a, df, t, i in zip(d.question, d.final_answer, d.difficulty, d.topic, d.i):
        lv = 'hard' if df >= 7 else 'mid' if df >= 5 else None
        if not lv or n[lv] >= {'hard': 120, 'mid': 60}[lv] or len(q) > 1500 or len(q) < 60 or re.search(r'\b(figure|diagram|graph below|shown below|true or false|verify|prove|show that|\(A\)|AIME|AMC|HMMT|IMO|Putnam|hint)\b', q, re.I): continue
        if checks.tex(a) is None or q.count('?') > 1: continue
        if a.strip() in SMALL:       # small whole numbers are easy to guess: at most one in six
            if small * 6 > len(rows): continue
            small += 1
        n[lv] += 1; rows.append({'id': f'deepmath-0-{i}', 'type': 'math', 'level': lv, 'prompt': q.strip() + '\n\nGive the exact value. Put the final answer in \\boxed{}.', 'check': {'type': 'math', 'answer': a}, 'topic': t,
                                 'source': 'zwhe99/DeepMath-103K@5cf055d1fe3d7a2eb19719ac020211469736ae44', 'licence': 'MIT'})
        if n == {'hard': 120, 'mid': 60}: break
    save('math', rows)
def lean():
    d = pq.read_table(f'{src}/nl.parquet').to_pandas(); d = d.sample(frac=1, random_state=6); rows, n = [], {'easy': 0, 'mid': 0, 'hard': 0}; cap = {'easy': 500, 'mid': 1000, 'hard': 500} if BIG else {'easy': 60, 'mid': 90, 'hard': 50}
    for r in d.itertuples():
        w = r.rl_data or {}; k = w.get('n_proofs') or 0; wr = w.get('win_rate') or 0; st = r.formal_statement.strip()
        lv = 'easy' if k and .5 <= wr <= .9 else 'mid' if k and .1 <= wr < .5 else 'hard' if (k and 0 < wr < .1) or (wr == 0 and r.ground_truth_type == 'complete') else None
        if not lv or n[lv] >= cap[lv] or f'numina-lean-{r.uuid}' in TAKEN or r.exam not in ('unknown',) or r.source in ('amc_aime', 'olympiads_ref', 'math_test', 'math_train') or re.search(r'AIME|AMC|IMO|HMMT|Olympiad|USAMO|Putnam', r.problem): continue
        if not st.endswith('by') or len(re.findall(r'^\s*(theorem|lemma)\b', st, re.M)) != 1 or len(st) > 1600 or 'sorry' in st: continue
        m = re.search(r'^\s*(theorem|lemma)\b', st, re.M); head, th = st[:m.start()].strip(), st[m.start():].strip()
        if not th.endswith(':= by'): continue
        n[lv] += 1; rows.append({'id': f'numina-lean-{r.uuid}', 'type': 'lean', 'level': lv, 'check': {'type': 'lean', 'preamble': re.sub(r'/-.*?-/', '', head, flags=re.S).strip(), 'statement': th[:-5].rstrip()}, 'win_rate': wr, 'informal': r.problem,
                                 'source': 'project-numina/NuminaMath-LEAN@51fa67f1f647ae1ecd81eef9f19306aa8a7b3a94', 'licence': 'Apache-2.0'})
        if n == cap: break
    print(n); save('lean', rows)
PZ = {'zebra_puzzles': {'num_people': 4, 'num_characteristics': 4}, 'countdown': {'min_numbers': 4, 'max_numbers': 5}, 'puzzle24': {}, 'futoshiki': {'min_board_size': 4, 'max_board_size': 5, 'max_difficulty': 2}, 'mini_sudoku': {}, 'quantum_lock': {}, 'cryptarithm': {'max_words': 2}, 'survo': {},
      'kakurasu': {}, 'self_reference': {}, 'circuit_logic': {}, 'dice': {}, 'tower_of_hanoi': {'max_disks': 4}, 'word_ladder': {}, 'list_functions': {}, 'n_queens': {'min_remove': 3, 'max_remove': 7}, 'rotten_oranges': {}, 'propositional_logic': {}}
def puzzles():
    import reasoning_gym as rg
    rows = []
    for name, cfg in PZ.items():
        try: d = rg.create_dataset(name, size=60 if BIG else 8, seed=SEED, **cfg); es = [d[i] for i in range(60 if BIG else 8)]
        except Exception as e: print('no', name, e); continue
        for i, e in enumerate(es):
            e = json.loads(json.dumps(e, default=str)); c = {'type': 'puzzle', 'name': name, 'config': cfg, 'entry': e}
            if e['answer'] and not checks.check(c, f"<answer>{e['answer']}</answer>")[0]: print('own answer fails', name, i); continue
            rows.append({'id': f'rg-{name}-{i}' if not BIG else f'rg-{name}-b{i}', 'type': 'puzzle', 'prompt': e['question'].strip() + '\n\nWork it out, then put only the final answer, in the format asked for, between <answer> and </answer>.', 'check': c, 'source': f'open-thought/reasoning-gym 0.1.25 (PyPI), seed {SEED}', 'licence': 'Apache-2.0'})
    R.shuffle(rows); save('puzzle', rows)
def lookups():
    full, none, pool = [], [], []
    for l in open(f'{src}/mq.jsonl'):
        j = json.loads(l); hops = int(j['id'][0])
        (full if j['answerable'] else none).append(j) if len(j['question']) < 220 else None
        if len(full) > 6000 and len(none) > 6000: break
    R.shuffle(full); R.shuffle(none)
    pool = [(p['title'], p['paragraph_text']) for j in full[1500:2100] for p in j['paragraphs']]; used, rows = set(), []
    def make(j, cover):
        ans = [j['answer'], *j['answer_aliases']]; own = [(p['title'], p['paragraph_text']) for p in j['paragraphs']]; low = [a.lower() for a in ans]
        more = [p for p in R.sample(pool, 150) if not any(a in p[1].lower() for a in low)][:120]
        if cover == 'none': own = [p for p in own if not any(a in p[1].lower() for a in low)]
        return {'id': f"musique-{j['id']}-{cover}", 'type': 'lookup', 'level': cover, 'prompt': j['question'], 'check': {'type': 'lookup', 'answers': ans if cover == 'full' else []}, 'pages': own + more, 'source': 'MuSiQue v1.0 train (bdsaglam/musique@22873a405dd809893b22ada0b499299fb612d2df)', 'licence': 'CC-BY-4.0 (passages from Wikipedia, CC BY-SA)'}
    for lst, cover, cap in ((full[:1500], 'full', 450), (none, 'none', 100)) if BIG else ((full[:300], 'full', 85), (none, 'none', 25)):
        n = 0
        for j in lst:
            if n >= cap: break
            if j['question'] in used or f"musique-{j['id']}-{cover}" in TAKEN or len(j['answer']) < 2 or (cover == 'none' and j['answer'].isdigit() and len(j['answer']) < 4): continue
            used.add(j['question']); rows.append(make(j, cover)); n += 1
    R.shuffle(rows); save('lookup', rows)
for f in (lean, puzzles, lookups) if BIG else (math, lean, puzzles, lookups): f()
