#!/usr/bin/env python3
"""first_look.py ANSWERS.jsonl IDS: after the first few chats of a run: is all of each chat there, its thinking too? Says why not and ends with 1, so the rest is not paid for"""
import json, os, sys
R = {}; want = sys.argv[2].split(',')
for l in open(sys.argv[1], encoding='utf-8') if os.path.exists(sys.argv[1]) else (): r = json.loads(l); R[r['id']] = r
bad = 0
for i in want:
    r = R.get(i)
    if not r: print(f'{i}: NO CHAT'); bad = 1; continue
    m = r['messages']; a = [x for x in m if x['role'] == 'assistant']; calls = [t['id'] for x in a for t in x.get('tool_calls') or []]; got = [x['tool_call_id'] for x in m if x['role'] == 'tool']; think = sum(bool((x.get('reasoning_content') or '').strip()) for x in a); no = []
    if m[0]['role'] != 'system' or m[1]['role'] != 'user': no.append('it does not begin with the system text and the job')
    if not calls: no.append('no tool calls')
    if calls != got: no.append(f'{len(calls)} tool calls but {len(got)} results')
    if think * 4 < len(a): no.append(f'thinking in only {think} of {len(a)} steps')
    if not (r.get('served_by') or '').strip(): no.append('no model name came back')
    if not r['check']['detail'] and (a[-1].get('tool_calls') or not a[-1]['content'].strip()): no.append('no closing answer')
    bad |= bool(no); print(f"{i}: {'NOT COMPLETE, ' + '; '.join(no) if no else 'complete'}; {len(a)} steps, {think} with thinking, {len(calls)} tool calls, ${r.get('usd', 0):.4f}, {r.get('served_by')}, tests {'pass' if r['check']['passed'] else 'say no: ' + r['check']['detail'][:120]}")
sys.exit(bad)
