#!/usr/bin/env python3
"""regrade.py ANSWERS.jsonl DATA_DIR OUT_DIR: grades saved lookup and math answers again with the current checks.py (run with the kit's folder on
PYTHONPATH). Every attempt is kept; OUT_DIR gets answers.jsonl and lessons.jsonl. Prints each verdict that changed, so a person can read them."""
import json, os, re, sys
import checks
a, d, o = sys.argv[1:4]; J = {}; os.makedirs(o, exist_ok=True); rows = [json.loads(l) for l in open(a, encoding='utf-8')]
for n in ('lookup', 'math'):
    for l in open(f'{d}/{n}.jsonl', encoding='utf-8'): j = json.loads(l); J[j['id']] = j
n = 0
for r in rows:
    if r['type'] not in ('lookup', 'math') or r['check']['detail'] in ('ran out of room', 'too many steps'): continue
    j, t = J[r['id']], r['messages'][-1].get('content') or ''
    if r['type'] == 'math': ok, why = checks.math_(j['check'], t)
    elif not r['tool_calls']: continue
    else: ok, why = checks.lookup_(j['check'], t, [x for m in r['messages'] if m['role'] == 'tool' for x in re.findall(r'^\d+\. (.*?) \(Encyclopedia\)', m['content'], re.M)], j['prompt'])
    if ok != r['check']['passed']: n += 1; print('now right' if ok else 'NOW WRONG', r['id'], '|', (checks.boxed(t) if r['type'] == 'math' else checks.final(t)), '| wanted', j['check'].get('answer') or j['check']['answers'][:2], why); r['check'] = {**r['check'], 'passed': ok, 'detail': why, 'regraded': True}
good = {}
for r in rows:
    if r['check']['passed']: good.setdefault(r['id'], r)
for f, v in (('answers', rows), ('lessons', good.values())): open(f'{o}/{f}.jsonl', 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in v))
print(n, 'verdicts changed;', len(good), 'good lessons')
