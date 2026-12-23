"""join.py PARTS OUT SKIP TITLES DRIFT: one lesson file and one held-out file; no question twice, nothing shared between the two, no kept-out article anywhere; prints the counts"""
import collections, hashlib, json, random, re, sys
P, O, S, W, D = sys.argv[1:6]; skip = {l.strip().lower() for l in open(S, encoding='utf-8')}; rd = lambda ns: [json.loads(l) for n in ns for l in open(f'{P}/{n}.jsonl', encoding='utf-8')]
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
for i, j in enumerate(L + T):
    while j['id'] in ids: j['id'] += 'b'
    ids.add(j['id'])
bare = lambda t: t.split(' (')[0].lower(); wiki = lambda v: {p[0] for j in v if j['pack'] == 'Wikipedia' for p in j['pages']}
bad = [t for t in wiki(L + T) if t.lower() in skip or bare(t) in skip]; assert not bad, ('a drift-test article got in', bad[:5])
both = wiki(L) & wiki(T); assert not both, ('shared by lessons and test', list(both)[:5]); g = lambda v: {(x, j['pack']) for j in v if j['pack'] != 'Wikipedia' for x in j['check']['gold']}; both = g(L) & g(T); assert not both, list(both)[:5]
random.Random(9).shuffle(L); random.Random(9).shuffle(T)
for n, v in (('lookup', L), ('heldout', T)):
    open(f'{O}/{n}.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in v)); c = collections.Counter((j['cover'], j['pack'].split()[0]) for j in v); packs = sorted({k[1] for k in c})
    print(f'\n{n}: {len(v)}\n| Case | ' + ' | '.join(packs) + ' | All |\n|---|' + '---|' * (len(packs) + 1)); [print(f'| {k} | ' + ' | '.join(str(c[k, p]) for p in packs) + f' | {sum(c[k, p] for p in packs)} |') for k in ('full', 'part', 'none', 'clash', 'inject')]
    print('entries the answer rests on:', dict(sorted(collections.Counter(len(j['check']['gold']) for j in v).items())), '; answers:', dict(collections.Counter(p['kind'] for j in v for p in j['check']['parts'])))
open(f'{O}/heldout-ids.tsv', 'w').write(''.join(f"{j['id']}\t{hashlib.sha256(j['prompt'].encode()).hexdigest()}\n" for j in T))
