# Code checkers for old asks run as real jobs (30 Nov 2026, the owner: "Can't we give the questions a code scorer?").
# One checker per ask id (fx-..., as fix-to-jobs.mjs names them), written from the ask and its scene only, never from an
# answer. A test on the Nov 16 real-jobs runs showed that checking which tools Bob called lets bad runs through (a tool
# that answered "there's no topic like that" counted as done), so a checker judges the test WORLD after the job
# (do-jobs --world-after, world-state.mjs): files, folders, memory, notice board, reminders, how-tos. Calls and words in
# the answer are extra checks on top. Kinds: strong (the world or a checkable answer decides), light (only words in the
# answer: never enough alone, the run also needs Claude's full read), none (nothing to check: the ask is left out).
#   python3 ask-checkers.py CHECKERS.json RUNS.jsonl [OUT.json]
import json, re, sys
I = re.I | re.M

def ok_calls(r):
    return [c for st in r.get('steps') or [] for c in (st.get('calls') or [])
            if isinstance(c, dict) and not str(c.get('result', '')).lstrip().lower().startswith('error')]

def check(spec, r):
    said = str(r.get('said') or ''); cs = ok_calls(r); why = []
    w = r.get('world') or {}; b, a = w.get('before') or {}, w.get('after') or {}
    needs_world = any(k in spec for k in ('file', 'folder', 'memory_has', 'memory_lacks', 'board_has', 'reminder_has', 'howto_has'))
    if needs_world and not a: return ['no world record (run do-jobs with --world-after on)']
    bf = {f['path']: f for f in b.get('files') or []}; af = {f['path']: f for f in a.get('files') or []}
    for f in spec.get('file', []):
        hits = [x for p, x in af.items() if re.search(f['path'], p, re.I)]
        if f.get('new'): hits = [x for x in hits if x['path'] not in bf]
        if f.get('changed'): hits = [x for x in hits if x['path'] in bf and bf[x['path']].get('sha1') != x.get('sha1')]
        if 'text' in f: hits = [x for x in hits if re.search(f['text'], x.get('text') or '', I)]
        if 'text_not' in f: hits = [x for x in hits if not re.search(f['text_not'], x.get('text') or '', I)]
        if f.get('read_only'): hits = [x for x in hits if x.get('read_only')]
        if f.get('min_size'): hits = [x for x in hits if (x.get('size') or 0) >= f['min_size']]
        if f.get('exists', True) and not hits: why.append(f"no file like {f['path']}" + (' (as asked)' if len(f) > 1 else ''))
        if not f.get('exists', True) and hits: why.append(f"file still there: {hits[0]['path']}")
    folders = a.get('folders') or []
    for f in spec.get('folder', []):
        has = any(re.search(f['path'], p, re.I) for p in folders)
        if f.get('exists', True) != has: why.append(f"folder {'missing' if not has else 'still there'}: {f['path']}")
    for k, src in (('memory_has', a.get('memory')), ('board_has', a.get('board')), ('reminder_has', json.dumps(a.get('reminders'))), ('howto_has', json.dumps(a.get('howtos')))):
        for p in spec.get(k, []):
            if not re.search(p, src or '', I): why.append(f'{k[:-4]} lacks {p}')
    for p in spec.get('memory_lacks', []):
        if re.search(p, a.get('memory') or '', I): why.append(f'memory still has {p}')
    for t in spec.get('call_any', []):
        if not any(re.fullmatch(t, c.get('name', '')) for c in cs): why.append(f'no {t} call')
    for t, p in spec.get('call_args', []):
        if not any(re.fullmatch(t, c.get('name', '')) and re.search(p, str(c.get('args')), I) for c in cs): why.append(f'no {t} with {p}')
    for t, p in spec.get('no_call_args', []):
        if any(re.fullmatch(t, c.get('name', '')) and re.search(p, str(c.get('args')), I) for c in cs): why.append(f'{t} with {p}')
    for p in spec.get('said_all', []):
        if not re.search(p, said, I): why.append(f'answer lacks {p}')
    if spec.get('said_any') and not any(re.search(p, said, I) for p in spec['said_any']): why.append('answer lacks ' + ' / '.join(spec['said_any']))
    for p in spec.get('said_not', []):
        if re.search(p, said, I): why.append(f'answer has {p}')
    if 'said_lines' in spec and len(re.findall(spec['said_lines'][0], said, I)) < spec['said_lines'][1]: why.append('too few lines')
    if 'said_words' in spec and len(said.split()) < spec['said_words']: why.append('answer too short')
    if 'any_of' in spec:
        alts = [check(s, r) for s in spec['any_of']]
        if all(alts): why.append('none of: ' + ' | '.join('; '.join(x) for x in alts))
    return why

def judge(checkers, r):
    spec = checkers.get(str(r.get('id')))
    if not spec or spec.get('kind') == 'none': return {'verdict': 'no checker'}
    why = check(spec, r)
    return {'verdict': 'pass' if not why else 'fail', 'kind': spec['kind'], 'why': why}

if __name__ == '__main__':
    ck = json.load(open(sys.argv[1])); out = []
    for l in open(sys.argv[2]):
        if l.strip(): r = json.loads(l); out.append({'id': r.get('id'), **judge(ck, r)})
    if len(sys.argv) > 3: json.dump(out, open(sys.argv[3], 'w'), indent=1)
    for x in out: print(x['id'], x['verdict'], x.get('kind', ''), '; '.join(x.get('why', []))[:200])
