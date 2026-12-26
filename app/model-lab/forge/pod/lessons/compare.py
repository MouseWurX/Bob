#!/usr/bin/env python3
"""compare.py OUT DEEPSEEK.json RATE_USD_H SETUP_SECONDS: our file against DeepSeek on the same jobs: how many are fixed, and what a clean lesson costs with everything paid"""
import collections, json, os, statistics, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import re
out, DS, rate, setup = sys.argv[1], json.load(open(sys.argv[2])), float(sys.argv[3]), float(sys.argv[4]); POD = 3.29 / 191   # DeepSeek's own runs, Dec 23: $3.29 of CPU pods for 191 jobs
def bad_call(r):
    for x in r['messages']:
        for t in x.get('tool_calls') or []:
            try: ok = isinstance(json.loads(t['function']['arguments'] or '{}'), dict)
            except ValueError: ok = False
            if not ok or t['function']['name'] not in r['tools']: return True
    return False
med = lambda v: statistics.median(v) if v else 0; R = {}; P = {}
for k in 'abc':
    if not os.path.exists(f'{out}/{k}/answers.jsonl') or not os.path.exists(f'{out}/{k}/phase.json'): continue
    R[k] = {r['id']: r for r in (json.loads(l) for l in open(f'{out}/{k}/answers.jsonl', encoding='utf-8'))}; P[k] = json.load(open(f'{out}/{k}/phase.json')); v = list(R[k].values()); good = [r for r in v if r['check']['passed'] and not bad_call(r)]
    open(f'{out}/{k}/lessons.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in good)); s = P[k]['seconds']; tot = sum(r['written_tokens'] for r in v)
    log = open(f'{out}/{k}/writing.log', encoding='utf-8', errors='replace').read(); n = len(re.findall(r'(?m)^ready ', log)); lost = max(0, n - len(v)) if k != 'b' else 0; busy = re.search(r'MODEL (\d+) %', log)
    print(f"\nPart {k}: {P[k]['file']}, {P[k]['bytes'] / 1e9:.1f} GB, {P[k]['chats']} chats of {P[k]['room']} tokens, {s / 60:.0f} min, ${s / 3600 * rate:.2f}")
    print(f"  {sum(r['check']['passed'] for r in v)} of {len(v)} fixed, {len(good)} clean lessons" + (f'; {lost} more were set up but not finished when it stopped' if lost else '') + f". ${s / 3600 * rate / max(1, len(good)):.4f} a clean lesson for this part's time, all of the pod")
    print(f"  {tot} tokens written, {tot / s:.0f} a second, {tot // max(1, len(v))} a job (median {med([r['written_tokens'] for r in v]):.0f}); {med([r['tool_calls'] for r in v]):.0f} tool calls, {med([r['chat_seconds'] for r in v]) / 60:.0f} min a chat (medians); the model's chats were {busy[1] if busy else '?'} % busy")
    print(f"  read {sum(r['read_tokens'] for r in v)} prompt tokens in all; one card with nothing else to wait for would need about {sum(r['writer_seconds'] for r in v) / P[k]['chats'] / 60:.0f} min for these chats")
    print('  misses: ' + ('; '.join(f'{n}x {w}' for w, n in collections.Counter(re.sub(r'\d+ of \d+|\d+', 'N', r['check']['detail'])[:60] for r in v if not r['check']['passed']).most_common(6)) or 'none'))
def line(name, ids, rows, usd): ok = [i for i in ids if rows(i)]; print(f'| {name} | {len(ok)} of {len(ids)} | {usd:.2f} | {usd / max(1, len(ok)):.4f} |')
def table(title, ids, cols):
    if not ids: return
    print(f'\n{title}\n| Writer | Fixed | USD for these jobs | USD a fixed job |\n|---|---|---|---|'); line('DeepSeek V4.1 Flash 1214, fee and pods', ids, lambda i: DS[i]['passed'], sum(DS[i]['usd'] for i in ids) + POD * len(ids))
    for k in cols: line(f"{P[k]['bytes'] / 1e9:.1f} GB file, the whole pod", ids, lambda i, k=k: R[k][i]['check']['passed'], P[k]['seconds'] / 3600 * rate * len(ids) / len(R[k]))
if 'a' in R:
    ids = [i for i in R['a'] if i in DS]; table('The same jobs, main file against DeepSeek (without the start-up)', ids, ['a']); room = P['a']['room']
    table(f'Only jobs where DeepSeek\'s chat stayed under {room * 3 // 4} tokens', [i for i in ids if DS[i]['chat_tokens'] < room * 3 // 4], ['a'])
    if 'b' in R: table('The same jobs, both files (few jobs: a difference of two or three means nothing). Part b found its boxes ready, so its time is flattered', [i for i in R['b'] if i in ids], ['a', 'b'])
    print(f"\nWritten tokens on the same jobs: ours {sum(R['a'][i]['written_tokens'] for i in ids)}, DeepSeek {sum(DS[i]['written_tokens'] for i in ids)}\nStart-up of the pod (paid once a pod, not in the tables): {setup / 60:.0f} min, ${setup / 3600 * rate:.2f}\n\nBy language, main file / DeepSeek:")
    g = collections.defaultdict(list); [g[DS[i]['language']].append(i) for i in ids]
    for l, v in sorted(g.items()): print(f"  {l}: {sum(R['a'][i]['check']['passed'] for i in v)} / {sum(DS[i]['passed'] for i in v)} of {len(v)}")
