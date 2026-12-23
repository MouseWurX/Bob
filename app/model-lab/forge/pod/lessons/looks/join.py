"""join.py PARTS OUT SKIP TITLES DRIFT [DONE]: one lesson file and one held-out file; no question twice, nothing shared between the two, no kept-out article anywhere; prints the counts. DONE: an answers.jsonl already paid for; its questions are left out"""
import collections, hashlib, json, random, re, sys
P, O, S, W, D = sys.argv[1:6]; done = [json.loads(l) for l in open(sys.argv[6], encoding='utf-8')] if len(sys.argv) > 6 else []; skip = {l.strip().lower() for l in open(S, encoding='utf-8')}; rd = lambda ns: [json.loads(l) for n in ns for l in open(f'{P}/{n}.jsonl', encoding='utf-8')]
def once(v):
    seen = set(); o = []
    for j in v:
        k = (j['prompt'].split('?')[0][-90:], tuple(sorted(j['check']['gold'])) or j['prompt'])
        if k not in seen: seen.add(k); o.append(j)
    return o
L, T = once(rd(['w1', 'w2', 'w3', 'o1', 'd1'])), once(rd(['wt', 'ot', 'dt'])); ids = set()
own = {n for j in L + T if j['pack'] == 'Reference library' for p in j['pages'] for n in (p[0].lower(), p[0].lower().split(' (')[0])}; real = {x for l in open(W, encoding='utf-8') if (x := l.strip().lower()) in own}   # a made-up name that is a real article's title: the question goes
out = lambda v: [j for j in v if j['pack'] != 'Reference library' or not real & {n for p in j['pages'] for n in (p[0].lower(), p[0].lower().split(' (')[0])}]; print('made-up names that are real titles:', sorted(real)); L, T = out(L), out(T)
def runs(t, n=10): w = re.findall(r'\w+', t.lower()); return {' '.join(w[i:i + n]) for i in range(len(w) - n + 1)}
J = runs(open(D, encoding='utf-8').read()); near = {t for t, b in {tuple(p) for j in L + T if j['pack'] == 'Wikipedia' for p in j['pages']} if len(runs(b) & J) >= 6}   # a sister ship or another record of the same singer can share whole sentences with a drift-test text; a stock phrase shares one or two runs
print('entries sharing six or more ten-word runs with a drift-test text, left out:', sorted(near)); far = lambda v: [j for j in v if j['pack'] != 'Wikipedia' or not near & {p[0] for p in j['pages']}]; L, T = far(L), far(T)
bare = lambda t: t.split(' (')[0].lower()
DIGIT = {'How long is': r'\d[\d.,]*[  ]?(?:km|kilomet|mi\b|miles?\b|m\b|met(?:er|re))', 'elevation': r'\d[^.]{0,30}(?:elevation|altitude|above (?:mean )?sea)|(?:elevation|altitude)[^.]{0,30}\d', 'area': r'\d[\d.,]* ?(?:km|sq|acre|hectare|ha\b)', 'employees': r'\d[\d,]* (?:employees|staff|people)', 'students': r'\d[\d,]* (?:\w+ )?students|enrol[^.]{0,30}\d', 'pages': r'\d+ ?(?:pages|pp)', 'capacity': r'(?:capacity|seat)[^.]{0,30}\d|\d[\d,]* (?:seat|spectator|people)', 'episodes': r'\d+[ -]episode'}
def doubt(j):
    """is it unfair to call this fact missing, or to ask for it this way"""
    if j['pack'] != 'Wikipedia': return ''
    P = dict(j['pages']); e = P.get(j['entries'][j['steps'] - 1]['title'], ''); q = j['prompt']; k = [p['kind'] for p in j['check']['parts']]
    if 'How many students' in q and 'Undergraduates:' in e and 'Students:' not in e: return 'the box counts undergraduates, the question says students'
    if 'none' not in k: return ''
    if j['cover'] == 'none' and bare(j['entries'][j['steps'] - 1]['title']) not in (j['prompt'] if j['steps'] == 1 else P.get(j['entries'][j['steps'] - 2]['title'], '')).lower(): return ''   # the entry itself was taken out
    s = re.split(r', and (?=how|what|which|in|on)', q); q = s[k.index('none')] if len(s) == len(k) else q
    if re.search(r'Which (family|order) does', q, re.I): return 'the family or order can be worked out from the genus'
    return next(('the missing fact is there in other words' for w, r in DIGIT.items() if w.lower() in q.lower() and re.search(r, e, re.I)), '')
D_ = collections.Counter(filter(None, map(doubt, L + T))); print('left out:', dict(D_)); L, T = ([j for j in v if not doubt(j)] for v in (L, T))
core = lambda q: re.search(r'(?:what|which|in|on|how|who|going)\b.*\?', q.lower())[0][-120:] if '?' in q else q.lower(); paid, asked = {r['id'] for r in done}, {core(r['messages'][1]['content']) for r in done}; n = len(L); L = [j for j in L if j['id'] not in paid and core(j['prompt']) not in asked]; done and print('already answered, left out:', n - len(L))
for i, j in enumerate(L + T):
    while j['id'] in ids: j['id'] += 'b'
    ids.add(j['id'])
wiki = lambda v: {p[0] for j in v if j['pack'] == 'Wikipedia' for p in j['pages']}
bad = [t for t in wiki(L + T) if t.lower() in skip or bare(t) in skip]; assert not bad, ('a drift-test article got in', bad[:5])
both = wiki(L) & wiki(T); assert not both, ('shared by lessons and test', list(both)[:5]); g = lambda v: {(x, j['pack']) for j in v if j['pack'] != 'Wikipedia' for x in j['check']['gold']}; both = g(L) & g(T); assert not both, list(both)[:5]
random.Random(9).shuffle(L); random.Random(9).shuffle(T)
for n, v in (('lookup', L), ('heldout', T)):
    open(f'{O}/{n}.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in v)); c = collections.Counter((j['cover'], j['pack'].split()[0]) for j in v); packs = sorted({k[1] for k in c})
    print(f'\n{n}: {len(v)}\n| Case | ' + ' | '.join(packs) + ' | All |\n|---|' + '---|' * (len(packs) + 1)); [print(f'| {k} | ' + ' | '.join(str(c[k, p]) for p in packs) + f' | {sum(c[k, p] for p in packs)} |') for k in ('full', 'part', 'none', 'clash', 'inject')]
    print('entries the answer rests on:', dict(sorted(collections.Counter(len(j['check']['gold']) for j in v).items())), '; answers:', dict(collections.Counter(p['kind'] for j in v for p in j['check']['parts'])))
open(f'{O}/heldout-ids.tsv', 'w').write(''.join(f"{j['id']}\t{hashlib.sha256(j['prompt'].encode()).hexdigest()}\n" for j in T))
