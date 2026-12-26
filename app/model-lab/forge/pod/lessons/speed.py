#!/usr/bin/env python3
"""speed.py URL N CHATS.jsonl: tokens a second with N chats at once that already hold thousands of tokens, as the real work does. Short chats hide the
slowdown: on Dec 23 one shared chat memory for 48 chats gave 453 tokens a second at the start and about 120 once the chats had grown."""
import json, sys, threading, time, urllib.error, urllib.request
U, N = sys.argv[1], int(sys.argv[2]); C = [json.loads(l)['messages'] for l in open(sys.argv[3], encoding='utf-8')]
with urllib.request.urlopen(U + '/props') as r: ROOM = json.load(r)['default_generation_settings']['n_ctx']
for m in C:
    while m[-1]['role'] == 'assistant': m.pop()   # the server refuses to carry on from a tool call
C = [m for m in C if len(json.dumps(m)) / 2.5 + 600 < ROOM] or sys.exit('no chat fits')   # a chat longer than one chat's memory would fail the whole trial; the work itself just ends such a chat
go = threading.Barrier(N, timeout=600); out, bad, span = [], [], []
def ask(m, n):
    b = {'messages': m, 'max_tokens': n, 'temperature': 0.6, 'reasoning_effort': 'low', 'ignore_eos': True}
    try:
        with urllib.request.urlopen(urllib.request.Request(U + '/v1/chat/completions', json.dumps(b).encode(), {'Content-Type': 'application/json'})) as r: return json.load(r)['usage']['completion_tokens']
    except urllib.error.HTTPError as e: raise RuntimeError(f'the server refused a chat: HTTP {e.code} ' + e.read().decode('utf-8', 'replace')[:300])
def one(i):
    m = [{'role': 'user', 'content': f'Chat {i}.'}, {'role': 'assistant', 'content': 'Ready.'}, *[x for x in C[i % len(C)] if x['role'] != 'system']]
    try: ask(m, 1); go.wait(); t = time.time(); n = ask(m, 250); out.append(n); span.append((t, time.time()))
    except Exception as e: bad.append(str(e)[:400]); go.abort()
th = [threading.Thread(target=one, args=(i,)) for i in range(N)]; [t.start() for t in th]; [t.join() for t in th]
if bad: print('SPEED failed: ' + (next((x for x in bad if x), 'chats waited for each other over 10 minutes')), file=sys.stderr); print(0); sys.exit()
print(round(sum(out) / max(.001, max(b for _, b in span) - min(a for a, _ in span))))
