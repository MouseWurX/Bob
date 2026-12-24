#!/usr/bin/env python3
"""smoke_nano.py URL CHATS.jsonl: thinking and tool calls work, and a chat that goes on is not read again from its start (a bug fix takes about 30 steps: reading 30,000 tokens again at each one would cost more than all the writing)"""
import json, sys, urllib.request
U = sys.argv[1]
def ask(**b):
    with urllib.request.urlopen(urllib.request.Request(U + '/v1/chat/completions', json.dumps({'temperature': 0.6, 'id_slot': 0, 'reasoning_effort': 'high', **b}).encode(), {'Content-Type': 'application/json'})) as r: return json.load(r)
T = [{'type': 'function', 'function': {'name': 'read_file', 'description': 'Read a text file.', 'parameters': {'type': 'object', 'properties': {'path': {'type': 'string'}}, 'required': ['path']}}}]
C = [json.loads(l)['messages'] for l in open(sys.argv[2], encoding='utf-8')]; n = lambda c: sum(len(str(x.get('content'))) for x in c); old = min(C, key=lambda c: abs(n(c) - 30000))
m = [{'role': 'user', 'content': 'Here is a log of earlier work, only for reading:\n' + '\n'.join(str(x.get('content'))[:4000] for x in old) + '\n\nNow use the read_file tool to read /home/you/notes.txt, then tell me what it says.'}]; bad = 0; read = []
for k in range(3):
    j = ask(messages=m, tools=T, max_tokens=3000); c = j['choices'][0]['message']; t = c.get('tool_calls') or []; read.append((j['usage']['prompt_tokens'], (j.get('timings') or {}).get('prompt_n', -1)))
    if k < 2 and not (t and t[0]['function']['name'] == 'read_file' and 'path' in json.loads(t[0]['function']['arguments'] or '{}')): print('tool call BROKEN: ' + str(c)[:300]); sys.exit(1)
    if k == 2: break
    m += [{'role': 'assistant', 'content': c.get('content') or '', 'reasoning_content': c.get('reasoning_content') or '', 'tool_calls': [{'id': f'{k:09d}', 'type': 'function', 'function': t[0]['function']}]}, {'role': 'tool', 'tool_call_id': f'{k:09d}', 'name': 'read_file', 'content': 'The file is locked. Try /home/you/notes2.txt.' if k == 0 else 'Milk, eggs, bread.'}]
again = max(b / max(1, a) for a, b in read[1:]); print(f"tool calls work; thinking {'works' if m[1]['reasoning_content'] else 'MISSING'}; prompt tokens, and how many of them were read anew: " + ', '.join(f'{a} / {b}' for a, b in read))
if min(b for _, b in read) < 0: print('the server does not say how much it read'); sys.exit(1)
if again > .5: print(f'CHATS ARE READ AGAIN FROM THE START ({again:.0%} of the second or third prompt)'); sys.exit(1)
