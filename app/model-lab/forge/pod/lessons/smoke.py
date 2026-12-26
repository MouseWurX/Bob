#!/usr/bin/env python3
"""smoke.py URL N: low thinking took, a tool call comes back whole, and the speed at N chats at once"""
import json, sys, threading, time, urllib.request
U, N = sys.argv[1], int(sys.argv[2])
def ask(**b):
    with urllib.request.urlopen(urllib.request.Request(U + '/v1/chat/completions', json.dumps({'max_tokens': 600, 'temperature': 0.6, **b}).encode(), {'Content-Type': 'application/json'})) as r: return json.load(r)
q = lambda t: [{'role': 'user', 'content': t}]; think = {}
for e in ('low', 'high'): m = ask(messages=q('Is 1001 a prime number? Answer yes or no.'), reasoning_effort=e)['choices'][0]['message']; think[e] = len((m.get('reasoning_content') or '').split())
T = [{'type': 'function', 'function': {'name': 'lookup', 'description': 'Look up reference knowledge.', 'parameters': {'type': 'object', 'properties': {'query': {'type': 'string'}}, 'required': ['query']}}}]
m = ask(messages=q('Use the lookup tool to find when the Eiffel Tower opened.'), tools=T, reasoning_effort='low')['choices'][0]['message']; c = (m.get('tool_calls') or [{}])[0].get('function', {})
ok = c.get('name') == 'lookup' and 'query' in json.loads(c.get('arguments') or '{}'); print(f'thinking words low {think["low"]}, high {think["high"]}; tool call {"works" if ok else "BROKEN: " + str(m)[:300]}')
out = []; t0 = time.time(); th = [threading.Thread(target=lambda i=i: out.append(ask(messages=q(f'Explain topic number {i} of a statistics course in about 200 words.'), max_tokens=300, reasoning_effort='low')['usage']['completion_tokens'])) for i in range(N)]
[t.start() for t in th]; [t.join() for t in th]; r = sum(out) / max(.001, time.time() - t0); print(f'{len(out)} of {N} chats at once: {r:.0f} tokens a second')
sys.exit(0 if ok and len(out) == N and r > 150 else 1)
