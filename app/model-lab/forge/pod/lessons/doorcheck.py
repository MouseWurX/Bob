#!/usr/bin/env python3
"""doorcheck.py FOLDER [--port 8099]: a handful of real calls (about 2 cents) through an open keydoor.py, before any batch. Answers four questions:
is the thinking whole (its length against the thinking we are billed for), do the 20 likeliest tokens come with thinking and tools on, do they cost or slow
anything, and is a repeated call free. FOLDER is keydoor's --out folder."""
import argparse, json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import keydoor
sys.stdout.reconfigure(errors='replace'); A = argparse.ArgumentParser(); A.add_argument('out'); A.add_argument('--port', type=int, default=8099); a = A.parse_args(); U = f'http://127.0.0.1:{a.port}'; bad = []
def ask(job, **b):
    t = time.time(); r = urllib.request.Request(U + '/v1/chat/completions', json.dumps(b).encode(), {'Content-Type': 'application/json', 'X-Job': job})
    try:
        with urllib.request.urlopen(r) as f: j = json.load(f)
    except urllib.error.HTTPError as e: sys.exit(f'CHECK FAILED {job}: HTTP {e.code} {e.read().decode()[:300]}')
    return j, time.time() - t
def lim():
    with urllib.request.urlopen(U + '/limits') as f: return json.load(f)
def show(name, j, s):
    u = j['usage']; m = j['choices'][0]['message']; r = (u.get('completion_tokens_details') or {}).get('reasoning_tokens') or 0; t = m.get('reasoning_content') or ''
    print(f"{name}: model {j.get('model')}, finish {j['choices'][0]['finish_reason']}, {u['prompt_tokens']} in, {u['completion_tokens']} out of which {r} thinking; thinking text {len(t)} letters ({len(t) / max(r, 1):.1f} a token); {u['completion_tokens'] / max(s, .01):.0f} tokens a second; ${j['door_usd']:.5f}"); return r, t
Q = [{'role': 'user', 'content': 'How many positive integers n below 2000 have n^2 + n + 41 divisible by 47? Think it through, then answer in one line.'}]
F = [{'type': 'function', 'function': {'name': 'lookup', 'description': 'Look up reference knowledge.', 'parameters': {'type': 'object', 'properties': {'query': {'type': 'string'}}, 'required': ['query']}}}]
for e in ('low', 'high'):
    j, s = ask('check-' + e, messages=Q, max_tokens=16000, reasoning_effort=e); r, t = show('thinking ' + e, j, s)
    if r > 200 and len(t) < 1.5 * r: bad.append(f'the thinking text at {e} is much shorter than the thinking billed: a summary or a cut')
    if r and not t: bad.append('no thinking text came back')
j2, s2 = ask('check-high', messages=Q, max_tokens=16000, reasoning_effort='high'); print('the same call again:', 'free, from disk' if j2.get('door_free') and j2['door_usd'] == 0 else 'PAID AGAIN')
if not j2.get('door_free'): bad.append('a repeated call was paid again')
M = [{'role': 'user', 'content': 'Use lookup to find when the Eiffel Tower opened, then tell me the year.'}]
j, s = ask('check-tool', messages=M, tools=F, max_tokens=8000, reasoning_effort='high'); show('tool call', j, s); m = j['choices'][0]['message']; c = m.get('tool_calls') or []
if not c: bad.append('no tool call came back')
else:
    M += [{k: m[k] for k in ('role', 'content', 'reasoning_content', 'tool_calls') if m.get(k) is not None}] + [{'role': 'tool', 'tool_call_id': x['id'], 'content': 'From the knowledge library:\n1. Eiffel Tower (Encyclopedia): It opened on 31 March 1889.'} for x in c]
    j, s = ask('check-tool-2', messages=M, tools=F, max_tokens=8000, reasoning_effort='high'); show('answer after the tool', j, s); print('  it says:', (j['choices'][0]['message'].get('content') or '')[:100])
n = 0; calls = {}
for l in open(a.out + '/calls.jsonl', encoding='utf-8'): x = json.loads(l); calls[x['key']] = x
if os.path.exists(a.out + '/top20.bin'):
    for key, p in keydoor.top20(a.out + '/top20.bin'):
        x = calls[key]; u = x['reply']['usage']; got = {k: len(v) for k, v in p.items()}; tot = sum(got.values()); n += 1; w = [len(s) for v in p.values() for s in v]
        print(f"top 20 of {x['job']}: {got} steps for {u['completion_tokens']} tokens billed, {min(w or [0])} to {max(w or [0])} entries a step; {x['bytes']} bytes came, {x['top20']} kept")
        t = ''.join(s[0][0] for s in p.get('reasoning_content', [])); r = x['reply']['choices'][0]['message'].get('reasoning_content') or ''
        if r and not p.get('reasoning_content'): bad.append(f"{x['job']}: no top 20 for the thinking")
        elif r: print('  the top-20 steps spell the thinking', 'exactly' if t.strip() == r.strip() else f'nearly ({len(t)} letters against {len(r)})')
    k = sum(x['top20'] for x in calls.values()); o = sum(x['reply']['usage']['completion_tokens'] for x in calls.values()); b = sum(x['bytes'] for x in calls.values()); print(f'disk for $50 (at most 80 million tokens written): top 20 about {k / o * 80e6 / 1e9:.1f} GB kept, {b / o * 80e6 / 1e9:.0f} GB downloaded')
    if n < len(calls): bad.append('some calls came without the top 20')
print('spent', lim()['spent_usd']); print('CHECK OK' if not bad else 'CHECK SAYS: ' + '; '.join(dict.fromkeys(bad)))
