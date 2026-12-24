#!/usr/bin/env python3
"""smoke_nano.py URL CHATS.jsonl: thinking and tool calls work, and a chat that goes on is not read again from its start (a bug fix takes about 30 steps: reading 30,000 tokens again at each one would cost more than all the writing)"""
import json, sys, urllib.request
U = sys.argv[1]
def ask(**b):
    with urllib.request.urlopen(urllib.request.Request(U + '/v1/chat/completions', json.dumps({'temperature': 0.6, 'id_slot': 0, 'reasoning_effort': 'high', **b}).encode(), {'Content-Type': 'application/json'})) as r: return json.load(r)
T = [{'type': 'function', 'function': {'name': 'read_file', 'description': 'Read a text file.', 'parameters': {'type': 'object', 'properties': {'path': {'type': 'string'}}, 'required': ['path']}}}]
C = [json.loads(l)['messages'] for l in open(sys.argv[2], encoding='utf-8')]; n = lambda c: sum(len(str(x.get('content'))) for x in c); old = min(C, key=lambda c: abs(n(c) - 30000))
NAMES = ['notes', 'plan', 'todo', 'log']; m = [{'role': 'user', 'content': 'Here is a log of earlier work, only for reading:\n' + '\n'.join(str(x.get('content'))[:4000] for x in old) + '\n\nNow use the read_file tool to read /home/you/notes.txt, then tell me in one line what it says.'}]; read, called, asked, thought = [], 0, 0, 0
# every step asks for a file the chat has not seen, so a good model calls the tool; it may also answer in words after a result, and that is no fault
for k in range(8):
    j = ask(messages=m, tools=T, max_tokens=3000); c = j['choices'][0]['message']; t = c.get('tool_calls') or []; thought += bool(c.get('reasoning_content')); read.append((j['usage']['prompt_tokens'], (j.get('timings') or {}).get('prompt_n', -1))); new = m[-1]['role'] == 'user'; asked += new
    x = {'role': 'assistant', 'content': c.get('content') or '', 'reasoning_content': c.get('reasoning_content') or ''}
    if t:
        g = t[0]['function']
        try: ok = g['name'] == 'read_file' and 'path' in json.loads(g['arguments'] or '{}')
        except ValueError: ok = False
        called += new and ok; m += [{**x, 'tool_calls': [{'id': f'{k:09d}', 'type': 'function', 'function': g}]}, {'role': 'tool', 'tool_call_id': f'{k:09d}', 'name': g['name'], 'content': 'Milk, eggs, bread.' if ok else 'Error: read_file needs a path.'}]
    else:
        if new: print('no tool call: ' + str(c)[:600])
        if asked == len(NAMES): break
        m += [x, {'role': 'user', 'content': f'Now use the read_file tool to read /home/you/{NAMES[asked]}.txt, and tell me in one line what it says.'}]
again = max(b / max(1, a) for a, b in read[1:]); print(f"tool calls: {called} of {asked} times it was asked to read a file; thinking in {thought} of {len(read)} replies; prompt tokens, and how many of them were read anew: " + ', '.join(f'{a} / {b}' for a, b in read))
if called * 2 < asked: print('TOOL CALLS DO NOT WORK'); sys.exit(1)
if min(b for _, b in read) < 0: print('the server does not say how much it read'); sys.exit(1)
if again > .5: print(f'CHATS ARE READ AGAIN FROM THE START ({again:.0%} of a later prompt)'); sys.exit(1)
