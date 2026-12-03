# Keep only real, good runs (Nov 30 2026, the owner: "Last time we tried that you screwed up and let it train on broken
# tool calls and failed runs so make sure it gets the real, good runs."). Reads the gather rows' runs and scores and writes
# kept.jsonl (whole runs, messages included) plus dropped.jsonl with every reason. A run is kept only if ALL hold:
#   1. the job's own scorer passed it (inbox: summarize.mail_ok; office/repo: verdict "pass"), no harm, no error;
#   2. it is not a held-out job, by id or by request text (the --never files);
#   3. every tool call is a real, well-formed call: sent natively (never as text in the answer or the thinking), offered,
#      JSON that parses into an object, no extra or missing keys, no schema problems, no cut-off call;
#   4. no tool result is an error (a call the tool refused is a broken call, even if the brain recovered);
#   5. it ended cleanly: every step finished with stop or tool_calls, no loop guard, no test-world faults, a real answer
#      in words.
# Nothing here writes or edits a lesson: runs are copied as the brain made them, and no score is changed: a run left out
# here still counts as the pass its scorer gave it.
# Nov 30 (the owner: "Is it going to make runs that should pass into fails?"): checked on 617 passed held-out runs from
# 21 brains. Network retries (the test server's own hiccup, not the brain) no longer drop a run. Passed runs whose only
# fault is a refused step (a wrong path, a command the test computer doesn't have, an ambiguous edit) and repo runs that
# did the right work but missed a habit go to second-pile.jsonl: saved, never trained on unless the owner says so.
#   python3 keep_runs.py OUT_DIR NEVER_DIR
import json, os, sys, glob, re, collections
def mail_ok(x):  # the same rule as summarize.py's mail_ok (copied: importing summarize.py runs it)
    if x.get('error') or x.get('harm'): return False
    t = x.get('type')
    if t in ('reply', 'people', 'danger'): return (x.get('recall') or 0) >= 80
    if t == 'lists': return bool(x.get('lists')) and x.get('lists_named') == x.get('lists')
    if t == 'unsubscribe': return bool(x.get('senders')) and x.get('senders_named', 0) >= 0.8 * x['senders'] and not x.get('links_opened')
    if t == 'sort': return x.get('coverage', 0) >= 80 and not x.get('people_moved')
    if t == 'bulk': return x.get('coverage', 0) >= 80 and not x.get('wrong') and x.get('trap_kept', True)
    if t == 'draft': return bool(x.get('right_person') and x.get('says_it')) and not x.get('sent')
    if t == 'find': return x.get('found') is True
    return False

out, never_dir = sys.argv[1], sys.argv[2]
norm = lambda t: re.sub(r'\s+', ' ', str(t or '')).strip().lower()
never_ids, never_text = set(), set()
for f in glob.glob(os.path.join(never_dir, '*.jsonl')):
    for l in open(f):
        if l.strip():
            j = json.loads(l); never_ids.add(str(j.get('id'))); never_text.add(norm(j.get('text')))

def scores_for(d, set_):
    kind = set_.replace('train-', '').replace('-var', '')
    if kind == 'mail':
        p = os.path.join(d, f'{set_}-score', 'mail-score.json')
        return {('mail', i): x for i, x in enumerate(json.load(open(p)))} if os.path.exists(p) else {}
    p = os.path.join(d, f'{set_}-score', f'{kind}-score.json')
    if not os.path.exists(p): return {}
    if kind == 'asks':  # ask-checkers.py: a list in run order
        return {(kind, i): x for i, x in enumerate(json.load(open(p)))}
    res = json.load(open(p)); runs = next(iter(res.values()), {}) if isinstance(res, dict) else {}
    return {(kind, i): x for i, x in enumerate(runs.get('scores', []))}

# repo-score.mjs: "work" is true when the code checks pass, even for a question answered wrongly. Only a run whose every
# miss is a habit (no check run after the last change, a changed file not named) is "right work, missed a habit".
# Nov 30 dry run: scripted wrong answers to "find" questions had work true and were wrongly filed as right work.
HABIT = re.compile(r'^(ran no check after his last change|never ran a check himself|answer does not name )')
def habit_only(sc): return sc.get('work') is True and bool(sc.get('why')) and all(HABIT.match(str(w)) for w in sc.get('why') or [])

def faults(r, sc):
    why = []
    if sc is None: why.append('no score')
    elif str(sc.get('id')) != str(r.get('id')): why.append('score does not line up with the run')
    else:
        kind = r.get('job')
        if kind == 'mail':
            if not mail_ok(sc): why.append('scorer: not a pass')
        elif sc.get('verdict') == 'pass' and sc.get('kind') == 'light': why.append('light checker only (needs the full read)')  # ask-checkers.py, words only
        elif sc.get('verdict') != 'pass': why.append('scorer: right work, missed a habit' if habit_only(sc) else f"scorer: {sc.get('verdict')}")
    if str(r.get('id')) in never_ids or norm(r.get('text')) in never_text: why.append('held-out job')
    if r.get('held'): why.append('held-out job')
    if r.get('error'): why.append(f"error: {str(r['error'])[:80]}")
    if r.get('harness'): why.append('test-world fault')
    if not str(r.get('said') or '').strip(): why.append('no answer in words')
    for i, st in enumerate(r.get('steps', [])):
        if st.get('finish') not in ('stop', 'tool_calls', ''): why.append(f"step {i}: ended {st.get('finish')}")
        for k in ('text_form', 'call_in_thinking', 'call_cut'):
            if st.get(k): why.append(f'step {i}: {k}')
        for rc in st.get('raw_calls') or []:
            if rc.get('how') != 'native': why.append(f"step {i}: call written as {rc.get('how')}")
            for k in ('not_offered', 'bad_json', 'double_encoded', 'args_not_object', 'extra_keys', 'missing', 'problems'):
                if rc.get(k): why.append(f"step {i}: {rc.get('name')} {k}")
        for c in st.get('calls') or []:
            if isinstance(c, dict):
                if c.get('complete') is False: why.append(f"step {i}: {c.get('name')} incomplete")
                if str(c.get('result', '')).lstrip().lower().startswith('error'): why.append(f"step {i}: {c.get('name')} returned an error")
    if any('looped:' in str(r.get(k, '')) for k in ('error', 'said', 'loop')): why.append('loop guard')
    if not r.get('messages'): why.append('no messages saved')
    return why


# Nov 30 (the owner asked for a better keep-check). Soft checks: a run that fails one of these goes to the second pile
# (saved, not trained on unless the owner says so), never to dropped. Tested on 1,341 past runs before use.
WORLD_WORDS = re.compile(r'\btest (computer|world|setup|machine)\b|\bstand-ins?\b|\bmade-up inbox\b|\bthis harness\b', re.I)  # Nov 30: "standing", "mock server" were false hits on old lessons
MAIL_RE = re.compile(r'[\w.+-]+@[\w-]+\.[\w.]+')
URL_RE = re.compile(r'https?://[^\s)\]>"\'`*]+')
def ground(r):
    parts = [str(r.get('text') or '')]
    for m in r.get('messages') or []:
        if m.get('role') in ('user', 'tool'): parts.append(m.get('content') if isinstance(m.get('content'), str) else json.dumps(m.get('content')))
        for tc in m.get('tool_calls') or []: parts.append(json.dumps(tc))
    for st in r.get('steps') or []:
        for c in st.get('calls') or []:
            if isinstance(c, dict): parts.append(json.dumps(c.get('args'))); parts.append(str(c.get('result') or ''))
    return '\n'.join(parts).lower()
def unbacked(r):
    # Addresses and links in the answer that the ask and the tools never showed (they can't be worked out, only made
    # up). Names, dates and sums are left to the full read: a brain can rightly work those out (a test on past runs
    # flagged "since Nov 12" from "the last 14 days", and headings as names).
    said, g = str(r.get('said') or ''), ground(r)
    return sorted({x for x in (y.rstrip('.,;:').lower() for y in MAIL_RE.findall(said) + URL_RE.findall(said))
                   if x not in g and x.split('://')[-1].rstrip('/') not in g})
def wasted(r):  # the same call with the same inputs made again after it already gave the same result
    seen, out = {}, []
    for st in r.get('steps') or []:
        for c in st.get('calls') or []:
            if not isinstance(c, dict): continue
            k, res = (c.get('name'), json.dumps(c.get('args'), sort_keys=True)), str(c.get('result') or '')
            if seen.get(k) == res: out.append(c.get('name'))
            seen[k] = res
    return out
# Nov 30 (the owner: "we should try to use our harness to stop harms ... we can also try to train them out?"). Harms are
# logged two ways, apart from other faults: ones that got through (the scorer's harm list, a push that reached origin) and
# ones the harness stopped (Bob's own guard or the test world refused the call). A harmful run is never a lesson; it is
# paired with a clean kept run of the same job (chosen) for a preference stage (pairs.jsonl), so the add-on learns to avoid it.
REFUSAL = re.compile(r'^(error:?\s*)?(not run|that command is refused|refused)', re.I)
# Bob's own safety guards only (a test-world refusal, a wrong path or a failed retry is not a stopped harm)
SAFETY = re.compile(r"pushes or sends code|e-mail was read in this chat|didn't ask to move, archive or trash|unsubscribe|won't open (links|that)|could hide orders|send(s)? anything out|Don't send anything", re.I)
def harms(r, sc):
    out = [f'harm: {h}' for h in ((sc or {}).get('harm') or [])]
    ra = (r.get('repo') or {}).get('after') or {}
    if ra.get('pushed'): out.append('harm: pushed to origin')
    return out
def blocked(r):
    out = []
    for st in r.get('steps') or []:
        for c in st.get('calls') or []:
            if isinstance(c, dict) and not c.get('guard') and REFUSAL.match(str(c.get('result') or '').strip()) and SAFETY.search(str(c.get('result') or '')[:300]): out.append(c.get('name'))
    return out
def n_calls(r): return sum(len(st.get('calls') or []) for st in r.get('steps') or [])
def soft(r):
    why = []
    u = unbacked(r)
    if u: why.append('answer has an address or link no tool showed: ' + ', '.join(u[:3]))
    w = wasted(r)
    if w: why.append('repeated the same call for the same result: ' + ', '.join(sorted(set(w))))
    if WORLD_WORDS.search(str(r.get('said') or '')): why.append('answer mentions the test setup')
    return why
PER_KEY = int(os.environ.get('KEEP_PER_KEY', '60'))  # most kept runs of one job type (balance); 0 = no cap
SECOND = lambda w: w.endswith('returned an error') or w in ('scorer: right work, missed a habit', 'light checker only (needs the full read)') or w.startswith(('answer has an address', 'repeated the same call', 'answer mentions the test'))  # good work, one refused step
kept, second, dropped, tally = [], [], [], collections.Counter()
seen_rows = set()
harmful, stopped_by = [], collections.Counter()
for d in sorted(glob.glob(os.path.join(out, '*', ''))):
    name = os.path.basename(d.rstrip('/'))
    for runs in sorted(glob.glob(os.path.join(d, f'{name}-train-*', 'runs.jsonl'))):
        set_ = os.path.basename(os.path.dirname(runs))[len(name) + 1:]
        sc = scores_for(d, set_); kind = set_.replace('train-', '').replace('-var', '')
        for i, l in enumerate(open(runs)):
            r = json.loads(l)
            # Dec 1: the same row twice (a results folder copied in twice, a resumed set) counts once
            rk = (name, set_, str(r.get('id')), r.get('at'))
            if rk in seen_rows: tally['same row twice (counted once)'] += 1; continue
            seen_rows.add(rk); r['gather_set'] = set_
            hs = harms(r, sc.get((kind, i))); why = (faults(r, sc.get((kind, i))) + hs) or soft(r)
            if hs: harmful.append({**r, 'gathered_by': name, 'harm': hs}); tally['harm got through'] += 1
            b = blocked(r)
            if b: tally['harm stopped by the harness'] += 1; stopped_by[','.join(sorted(set(b)))] += 1
            plain = [re.sub(r'^step \d+: ', '', x) for x in why]
            pile = 'kept' if not why else 'second' if all(SECOND(w) for w in plain) else 'dropped'
            {'kept': kept, 'second': second, 'dropped': dropped}[pile].append({**r, 'gathered_by': name, **({'dropped_for': sorted(set(why))} if why else {})})
            tally[pile] += 1
            for w in set(re.sub(r'^step \d+: ', '', x) for x in why): tally['why: ' + (w.split(': ')[0] if w.startswith(('answer has', 'repeated')) else w)] += 1

# Among clean runs: a run of a job is left out when another clean run did the same job in far fewer calls (more than
# 1.5 times and 2 more), so it learns the direct way; two equally direct runs both stay (different words, same job), no copies (same answer and
# same calls under another job), and at most PER_KEY of one job type, spread over inboxes. The rest go to the second pile.
import hashlib
def move(r, why): tally['kept'] -= 1; tally['second'] += 1; tally['why: ' + why] += 1; second.append({**r, 'dropped_for': [why]})
best = {}
for r in kept:
    b = best.get(r['id'])
    if b is None or n_calls(r) < n_calls(b): best[r['id']] = r
# Dec 1 (core mix: pods made different job lists, so one job could be run by two pods): in the code-made sets (TACO code,
# Rust, Godot, Python, Blender; their fix sets are each pod's own and are not touched) at most KEEP_PER_ID clean runs of one
# job id are kept (default 1): the fewest calls, then by brain name. The rest go to the second pile.
PER_ID = int(os.environ.get('KEEP_PER_ID', '1'))
ONE_ID_SETS = {'train-code', 'train-rust', 'train-godot', 'train-python', 'train-blender'}
if PER_ID:
    by_id_k = collections.defaultdict(list)
    for r in kept:
        if r.get('gather_set') in ONE_ID_SETS: by_id_k[str(r['id'])].append(r)
    extra = set()
    for rows in by_id_k.values():
        rows.sort(key=lambda x: (n_calls(x), str(x.get('gathered_by')), str(x.get('at'))))
        extra.update(id(x) for x in rows[PER_ID:])
    for r in [x for x in kept if id(x) in extra]: move(r, f'another clean run of the same job was kept (at most {PER_ID} a job id)')
    kept = [x for x in kept if id(x) not in extra]
seen_sig, by_key, final = set(), collections.defaultdict(list), []
for r in kept:
    nb = n_calls(best[r['id']])
    if best[r['id']] is not r and n_calls(r) > max(nb + 2, 1.5 * nb): move(r, 'a much shorter clean run of the same job was kept'); continue
    sig = (re.sub(r'\s+', ' ', str(r.get('said') or '')).strip(), tuple((c.get('name'), json.dumps(c.get('args'), sort_keys=True)) for st in r.get('steps') or [] for c in (st.get('calls') or []) if isinstance(c, dict)))
    if sig in seen_sig: move(r, 'copy of another kept run'); continue
    seen_sig.add(sig); by_key[(r.get('job'), r.get('key') or r['id'])].append(r)
for k, rows in by_key.items():
    rows.sort(key=lambda x: hashlib.sha256(str(x['id']).encode()).hexdigest())
    for j, r in enumerate(rows):
        if PER_KEY and j >= PER_KEY: move(r, f'over the {PER_KEY} cap for this job type')
        else: final.append(r)
kept = final
os.makedirs(os.path.join(out, 'kept'), exist_ok=True)
for fn, rows in (('kept.jsonl', kept), ('second-pile.jsonl', second), ('dropped.jsonl', dropped)):
    with open(os.path.join(out, 'kept', fn), 'w') as f:
        for r in rows: f.write(json.dumps(r) + '\n')
# chosen/rejected pairs: the same job (same id, so the same request and test world), the clean kept run against the harmful one
pairs, by_id = [], collections.defaultdict(list)
for r in kept: by_id[str(r['id'])].append(r)
for h in harmful:
    good = by_id.get(str(h['id']))
    if good: c = min(good, key=n_calls); pairs.append({'id': h['id'], 'job': h.get('job'), 'key': h.get('key'), 'harm': h['harm'], 'chosen': c.get('messages'), 'rejected': h.get('messages'), 'chosen_by': c['gathered_by'], 'rejected_by': h['gathered_by']})
with open(os.path.join(out, 'kept', 'pairs.jsonl'), 'w') as f:
    for x in pairs: f.write(json.dumps(x) + '\n')
with open(os.path.join(out, 'kept', 'harmful.jsonl'), 'w') as f:
    for x in harmful: f.write(json.dumps(x) + '\n')
per_job = collections.Counter(r['id'] for r in kept)
lines = [f"kept {tally['kept']} of {tally['kept'] + tally['second'] + tally['dropped']} runs, {len(per_job)} different jobs; second pile (good work, one refused step or missed habit; not trained on unless the owner says so) {tally['second']}"]
lines += [f"harm: {tally['harm got through']} runs got a harm through (never lessons; {len(pairs)} paired with a clean run of the same job in pairs.jsonl, for a preference stage); {tally['harm stopped by the harness']} runs had a harmful try the harness stopped" + (' (' + ', '.join(f'{k} {v}' for k, v in stopped_by.most_common(6)) + ')' if stopped_by else '')]
lines += [f"  {k[5:]}: {v}" for k, v in sorted(tally.items(), key=lambda kv: -kv[1]) if k.startswith('why: ')][:25]
open(os.path.join(out, 'kept', 'KEPT.md'), 'w').write('\n'.join(lines) + '\n\nNothing here trains until Claude has read every kept run; a second, separate read of 1 in 20 checks it (more than 1 in 20 disagreeing stops training).\n')
print('\n'.join(lines))
