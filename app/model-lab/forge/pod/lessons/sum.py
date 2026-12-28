#!/usr/bin/env python3
"""sum.py OUT WRITE_SECONDS RATE_USD_H: passes, tokens and what a good lesson costs, by type; splits the passed ones into lessons.jsonl"""
import collections, json, os, sys
def bad_call(r):
    """a tool call that is not a JSON object, or names a tool the job doesn't have: nobody should learn to write those"""
    for x in r.get('messages') or []:
        for t in x.get('tool_calls') or []:
            try: ok = isinstance(json.loads(t['function']['arguments'] or '{}'), dict)
            except ValueError: ok = False
            if not ok or (r.get('tools') and t['function']['name'] not in r['tools']): return True
    return False
out, secs, rate = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]); rows = [json.loads(l) for l in open(out + '/answers.jsonl', encoding='utf-8')]; tot = sum(r['written_tokens'] for r in rows) or 1; usd = secs / 3600 * rate; paid = sum(r.get('usd', 0) for r in rows); g = collections.defaultdict(list)
for r in rows: g[(r['type'], r['shell'] + (' long' if '-long-' in r['id'] else '') if r['type'] == 'shell' else r['level'] if r['type'] in ('lean', 'math', 'detect', 'lookup', 'bug') else '')].append(r)
print(f'{len(rows)} attempts, {tot} tokens written in {secs / 60:.0f} min ({tot / max(secs, 1):.0f} a second), ${usd:.2f} of card time while writing')
paid and print(f'${paid:.2f} paid to the writer; the last money column is that alone')
p = out + '/paid.json'; gap = json.load(open(p))['paid_usd'] - paid if paid and os.path.exists(p) else 0
if gap > .01: print(f'${gap:.2f} MORE WENT TO CHATS THAT NEVER FINISHED; no column below counts it')
print('| Type | Questions | Right first try | Right in the end | Tokens a good lesson costs | USD a good lesson costs | Good lessons over 4,000 tokens |\n|---|---|---|---|---|---|---|'); good = []
for k, v in sorted(g.items()):
    q = {r['id'] for r in v}; ok = {}
    for r in v:
        if r['check']['passed']: ok.setdefault(r['id'], r)
    t = sum(r['written_tokens'] for r in v); good += ok.values()
    print(f"| {' '.join(x for x in k if x)} | {len(q)} | {sum({r['id']: r['check']['passed'] for r in reversed(v)}.values())} | {len(ok)} | {t // max(1, len(ok))} | {(sum(r['usd'] for r in v) if paid else usd * t / tot) / max(1, len(ok)):.4f} | {sum(r['chat_tokens'] > 4000 for r in ok.values())} |")
for k in sorted({r['type'] for r in rows}):   # first tries on low against first tries on high
    f = {}
    for r in rows:
        if r['type'] == k: f.setdefault(r['id'], r)
    e = {x: [r for r in f.values() if r['effort'] == x] for x in ('low', 'high')}
    if all(len(v) > 7 for v in e.values()): print(f'{k}, first try: ' + '; '.join(f"{x} {sum(r['check']['passed'] for r in v)} of {len(v)} right, {sum(r['written_tokens'] for r in v) // len(v)} tokens each" for x, v in e.items()))
right = len(good); good = [r for r in good if not bad_call(r)]; print(f'{len(good)} good lessons' + (f'; {right - len(good)} more were right but hold a badly formed tool call (answers.jsonl keeps them)' if right > len(good) else '')); w = collections.Counter((r['type'], r['check']['detail'][:60]) for r in rows if not r['check']['passed']); print('Most common misses: ' + '; '.join(f'{n}x {a}: {b}' for (a, b), n in w.most_common(12)))
open(out + '/lessons.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in good))
